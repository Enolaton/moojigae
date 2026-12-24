import assert from "node:assert/strict";
import { test } from "node:test";
import { collectTourApi, type CollectTourDeps, type SavedEvent } from "./collector.ts";
import { coordsOf, isoDate, parsePage, TourApiError, toRow, type Item } from "./parse.ts";

const item = (id: string, over: Item = {}): Item => ({
  contentid: id, title: `행사 ${id}`, addr1: "서울특별시 종로구 세종대로", mapx: "126.9768", mapy: "37.5716",
  eventstartdate: "20261211", eventenddate: "20270110", firstimage: "https://tong.visitkorea.or.kr/a.jpg", ...over,
});
const wrap = (items: Item[], total = items.length) => ({ response: { header: { resultCode: "0000", resultMsg: "OK" }, body: { items: { item: items }, totalCount: total } } });

test("응답 페이지를 읽는다(여러 건, 한 건, 빈 결과)", () => {
  assert.equal(parsePage(wrap([item("1"), item("2")])).items.length, 2);
  assert.equal(parsePage({ response: { header: { resultCode: "0000" }, body: { items: { item: item("1") }, totalCount: 1 } } }).items.length, 1);
  const empty = parsePage({ response: { header: { resultCode: "0000" }, body: { items: "", totalCount: 0 } } });
  assert.deepEqual(empty, { items: [], totalCount: 0 });
});

test("오류 코드와 이상한 응답은 TourApiError", () => {
  assert.throws(() => parsePage({ response: { header: { resultCode: "0030", resultMsg: "SERVICE KEY IS NOT REGISTERED" } } }), TourApiError);
  assert.throws(() => parsePage({ nope: 1 }), TourApiError);
});

test("한 건을 events 행으로 바꾼다(mapx=경도, mapy=위도)", () => {
  const row = toRow(item("42"));
  assert.ok(row);
  assert.equal(row.source, "tourapi");
  assert.equal(row.source_id, "42");
  assert.equal(row.lat, 37.5716);
  assert.equal(row.lng, 126.9768);
  assert.equal(row.start_date, "2026-12-11");
  assert.match(row.url ?? "", /cotid=42$/);
  assert.equal(toRow(item("1", { firstimage: "" }))?.image_url, null);
});

test("잘못된 행과 서울 밖 좌표를 걸러낸다", () => {
  assert.equal(toRow(item("1", { title: "" })), null);
  assert.equal(toRow(item("1", { eventstartdate: "2026-12-11" })), null);
  assert.equal(toRow(item("1", { eventstartdate: "20270201", eventenddate: "20270101" })), null);
  assert.equal(coordsOf(item("1", { mapx: "0", mapy: "0" })), null);
  assert.equal(toRow(item("1", { mapx: "", mapy: "" }))?.lat, null);
  assert.equal(isoDate("20261227"), "2026-12-27");
});

function makeDeps(pages: ReturnType<typeof wrap>[], opts: { fail?: boolean } = {}) {
  const saved: SavedEvent[][] = [];
  const deps: CollectTourDeps = {
    fetchPage: async (_f, page) => {
      if (opts.fail) throw new Error("HTTP 500");
      const p = pages[page - 1] ?? wrap([], pages[0]?.response.body.totalCount);
      return parsePage(p);
    },
    loadPlaces: async () => [{ area_cd: "POI1", lat: 37.5716, lng: 126.9768 }],
    saveRows: async (rows) => void saved.push(rows),
    today: () => "2026-12-07",
    now: () => new Date("2026-12-06T18:30:00Z"),
  };
  return { deps, saved };
}

test("끝나지 않은 행사만 저장하고 가까운 장소에 연결한다", async () => {
  const { deps, saved } = makeDeps([
    wrap([item("A"), item("OLD", { eventstartdate: "20260101", eventenddate: "20261206" }), item("BAD", { title: "" })]),
  ]);
  const r = await collectTourApi(deps);
  assert.equal(r.fetched, 3);
  assert.equal(r.ended, 1);
  assert.equal(r.invalid, 1);
  assert.equal(r.saved, 1);
  assert.equal(r.linked, 1);
  assert.equal(saved[0][0].area_cd, "POI1");
  assert.equal(saved[0][0].last_seen_at, "2026-12-06T18:30:00.000Z");
});

test("페이지가 꽉 차면 다음 페이지를 이어 받고 같은 id 는 하나로 합친다", async () => {
  const p1 = Array.from({ length: 100 }, (_, i) => item(`P${i}`));
  const { deps } = makeDeps([wrap(p1, 102), wrap([item("P0"), item("Z")], 102)]);
  const r = await collectTourApi(deps);
  assert.equal(r.fetched, 102);
  assert.equal(r.saved, 101);
});

test("받지 못하면 저장하지 않고 실패를 알린다", async () => {
  const { deps, saved } = makeDeps([], { fail: true });
  const r = await collectTourApi(deps);
  assert.equal(r.saved, 0);
  assert.equal(saved.length, 0);
  assert.equal(r.failedPages.length, 1);
});

test("오류 문구는 인증키를 가린 뒤에 자른다", () => {
  const key = "0123456789abcdef".repeat(2);
  // 주소가 120자 경계에 걸쳐 키가 중간에서 끊기는 위치
  const message = `${"x".repeat(70)}http://example.invalid/api?serviceKey=${key}&page=1`;
  assert.throws(
    () => parsePage({ response: { header: { resultCode: "30", resultMsg: message } } }),
    (e: Error) => !e.message.includes(key.slice(0, 4)) && e.message.includes("serviceKey=***"),
  );
});
