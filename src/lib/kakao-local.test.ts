import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { findCandidates, searchNearby } from "./kakao-local.ts";

type Doc = { place_name: string; x: string; y: string; category_name: string; address_name: string; place_url: string };
const doc = (n: number): Doc => ({
  place_name: `가게${n}`,
  x: "126.94",
  y: "37.55",
  category_name: "음식점 > 한식",
  address_name: "서울",
  place_url: `http://place.map.kakao.com/${n}`,
});

const realFetch = globalThis.fetch;
const realKey = process.env.KAKAO_REST_API_KEY;
let pages: number[] = [];

/** 쪽마다 15개씩 주고, endAt 쪽에서 끝났다고 알린다. failPage 쪽은 오류를 낸다. */
function mockKakao(endAt: number, failPage = 0) {
  globalThis.fetch = (async (input: string | URL | Request) => {
    const page = Number(new URL(String(input)).searchParams.get("page"));
    pages.push(page);
    if (page === failPage) return new Response("{}", { status: 500 });
    const documents = Array.from({ length: 15 }, (_, i) => doc((page - 1) * 15 + i + 1));
    return new Response(JSON.stringify({ documents, meta: { is_end: page >= endAt } }), { status: 200 });
  }) as typeof fetch;
}

describe("searchNearby", () => {
  beforeEach(() => {
    process.env.KAKAO_REST_API_KEY = "test-key";
    pages = [];
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
    if (realKey === undefined) delete process.env.KAKAO_REST_API_KEY;
    else process.env.KAKAO_REST_API_KEY = realKey;
  });

  test("첫 쪽이 끝이면 더 부르지 않는다", async () => {
    mockKakao(1);
    const r = await searchNearby({ lat: 37.55, lng: 126.94 }, "FD6", () => true, 30);
    assert.deepEqual(pages, [1]);
    assert.equal(r?.length, 15);
  });

  test("첫 쪽만으로 충분하면 나머지를 부르지 않는다", async () => {
    mockKakao(3);
    const r = await searchNearby({ lat: 37.55, lng: 126.94 }, "FD6", () => true, 10);
    assert.deepEqual(pages, [1]);
    assert.equal(r?.length, 10);
  });

  test("모자라면 2·3쪽을 함께 받고, 결과는 쪽 순서 그대로다", async () => {
    mockKakao(3);
    const r = await searchNearby({ lat: 37.55, lng: 126.94 }, "FD6", () => true, 40);
    assert.deepEqual(pages.slice().sort(), [1, 2, 3]);
    assert.equal(pages[0], 1);
    assert.equal(r?.length, 40);
    assert.deepEqual(r?.slice(0, 3).map((n) => n.name), ["가게1", "가게2", "가게3"]);
    assert.equal(r?.[15].name, "가게16");
    assert.equal(r?.[30].name, "가게31");
  });

  test("2쪽이 끝이면 3쪽 결과는 쓰지 않는다", async () => {
    mockKakao(2);
    const r = await searchNearby({ lat: 37.55, lng: 126.94 }, "FD6", () => true, 45);
    assert.equal(r?.length, 30);
  });

  test("뒤쪽이 실패하면 거기까지 받은 것만 돌려준다", async () => {
    mockKakao(3, 3);
    const r = await searchNearby({ lat: 37.55, lng: 126.94 }, "FD6", () => true, 45);
    assert.equal(r?.length, 30);
  });

  test("첫 쪽이 실패하면 null 이다", async () => {
    mockKakao(3, 1);
    assert.equal(await searchNearby({ lat: 37.55, lng: 126.94 }, "FD6", () => true, 30), null);
  });

  test("거르는 조건을 통과한 것만 모으고 같은 가게는 한 번만 담는다", async () => {
    mockKakao(1);
    const r = await searchNearby({ lat: 37.55, lng: 126.94 }, "FD6", (n) => n.name !== "가게2");
    assert.equal(r?.some((n) => n.name === "가게2"), false);
    assert.equal(new Set(r?.map((n) => n.name)).size, r?.length);
  });
});

describe("searchNearby 키워드·반경", () => {
  const seen: string[] = [];
  beforeEach(() => {
    process.env.KAKAO_REST_API_KEY = "test-key";
    seen.length = 0;
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
    if (realKey === undefined) delete process.env.KAKAO_REST_API_KEY;
    else process.env.KAKAO_REST_API_KEY = realKey;
  });

  /** 요청마다 반경별로 받을 개수를 정해 준다. 공원 키워드 응답은 분류 이름에 공원이 들어 있다. */
  function mockByRadius(countByRadius: Record<string, number>) {
    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = new URL(String(input));
      seen.push(url.pathname + "?" + url.searchParams.get("radius") + "&" + (url.searchParams.get("query") ?? ""));
      const n = countByRadius[url.searchParams.get("radius") ?? ""] ?? 0;
      const documents = Array.from({ length: n }, (_, i) => ({
        place_name: `공원${i}`,
        x: "126.94",
        y: "37.55",
        category_name: "여행 > 공원 > 도시근린공원",
        address_name: "서울",
        place_url: `http://place.map.kakao.com/${i}`,
      }));
      return new Response(JSON.stringify({ documents, meta: { is_end: true } }), { status: 200 });
    }) as typeof fetch;
  }

  test("공원은 키워드 검색으로 찾는다", async () => {
    mockByRadius({ "1000": 5 });
    const r = await findCandidates({ lat: 37.55, lng: 126.94 }, "park", 30);
    assert.equal(r?.length, 5);
    assert.ok(seen[0].startsWith("/v2/local/search/keyword.json?1000&"), seen[0]);
    assert.ok(seen[0].endsWith("&공원"), seen[0]);
  });

  test("식당은 분류 코드로 찾는다", async () => {
    mockByRadius({ "1000": 5 });
    await findCandidates({ lat: 37.55, lng: 126.94 }, "restaurant", 30);
    assert.ok(seen[0].startsWith("/v2/local/search/category.json?1000&"), seen[0]);
  });

  test("후보가 3곳 미만이면 반경을 넓혀 한 번 더 찾고 더 많은 쪽을 쓴다", async () => {
    mockByRadius({ "1000": 1, "2000": 6 });
    const r = await findCandidates({ lat: 37.55, lng: 126.94 }, "park", 30);
    assert.equal(r?.length, 6);
    assert.equal(seen.length, 2);
    assert.ok(seen[1].includes("?2000&"), seen[1]);
  });

  test("넓혀도 더 없으면 처음 결과를 쓴다", async () => {
    mockByRadius({ "1000": 2, "2000": 2 });
    const r = await findCandidates({ lat: 37.55, lng: 126.94 }, "park", 30);
    assert.equal(r?.length, 2);
  });

  test("가까운 순으로 3곳이 안 되면 관련도순으로 더 찾아 덧붙인다", async () => {
    const sorts: string[] = [];
    globalThis.fetch = (async (input: string | URL | Request) => {
      const sort = new URL(String(input)).searchParams.get("sort") ?? "";
      sorts.push(sort);
      const names = sort === "accuracy" ? [["먼공원", "37.56"], ["가까운공원", "37.551"], ["공원0", "37.55"]] : [["공원0", "37.55"]];
      const documents = names.map(([place_name, y]) => ({ place_name, x: "126.94", y, category_name: "여행 > 공원 > 도시근린공원", address_name: "서울" }));
      return new Response(JSON.stringify({ documents, meta: { is_end: true } }), { status: 200 });
    }) as typeof fetch;
    const r = await findCandidates({ lat: 37.55, lng: 126.94 }, "park", 30);
    assert.deepEqual(sorts, ["distance", "distance", "accuracy"]);
    assert.deepEqual(r?.map((n) => n.name), ["공원0", "가까운공원", "먼공원"]);
  });

  test("처음에 3곳 이상이면 넓히지 않는다", async () => {
    mockByRadius({ "1000": 3, "2000": 9 });
    const r = await findCandidates({ lat: 37.55, lng: 126.94 }, "park", 30);
    assert.equal(r?.length, 3);
    assert.equal(seen.length, 1);
  });

  test("쇼핑은 키워드 두 개로 찾아 번갈아 섞는다", async () => {
    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = new URL(String(input));
      const q = url.searchParams.get("query") ?? "";
      seen.push(q);
      const documents = Array.from({ length: 3 }, (_, i) => ({
        place_name: `${q}${i}`, x: "126.94", y: "37.55", category_name: "가정,생활 > 생활용품점", address_name: "서울",
      }));
      return new Response(JSON.stringify({ documents, meta: { is_end: true } }), { status: 200 });
    }) as typeof fetch;
    const r = await findCandidates({ lat: 37.55, lng: 126.94 }, "shopping", 30);
    assert.deepEqual(seen.sort(), ["소품샵", "쇼핑"]);
    assert.deepEqual(r?.map((n) => n.name), ["쇼핑0", "소품샵0", "쇼핑1", "소품샵1", "쇼핑2", "소품샵2"]);
  });

  test("찾는 방법이 없는 종류는 null", async () => {
    mockByRadius({});
    assert.equal(await findCandidates({ lat: 37.55, lng: 126.94 }, "place", 30), null);
  });
});
