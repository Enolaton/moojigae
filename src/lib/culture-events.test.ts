import assert from "node:assert/strict";
import { test } from "node:test";
import { addYears, distanceM, eventCandidates, eventGroup, eventsToNearby, findKindCandidates, type EventRow } from "./culture-events.ts";

const hongdae = { lat: 37.5563, lng: 126.9236 };
const ev = (title: string, category: string | null, dLat = 0.001, venue: string | null = "홍대 소극장"): EventRow => ({
  title,
  category,
  venue,
  lat: hongdae.lat + dLat,
  lng: hongdae.lng,
});

test("distanceM: 위도 0.01도는 약 1.1km", () => {
  const d = distanceM(hongdae, { lat: hongdae.lat + 0.01, lng: hongdae.lng });
  assert.ok(d > 1050 && d < 1150, String(d));
});

test("eventGroup: 전시·공연·축제만 받고 교육/체험·기타는 뺀다", () => {
  assert.equal(eventGroup("전시/미술"), "전시 행사");
  assert.equal(eventGroup("연극"), "공연 행사");
  assert.equal(eventGroup("뮤지컬/오페라"), "공연 행사");
  assert.equal(eventGroup("축제-문화/예술"), "축제");
  assert.equal(eventGroup("교육/체험"), null);
  assert.equal(eventGroup("기타"), null);
  assert.equal(eventGroup(null), null);
});

test("eventsToNearby: 반경 안만, 가까운 순으로, 주소 칸에 장소를 쓴다", () => {
  const rows = [ev("먼 전시", "전시/미술", 0.03), ev("가까운 연극", "연극", 0.002), ev("체험 교실", "교육/체험", 0.001), ev("중간 전시", "전시/미술", 0.008), ev("[재단] 온라인 전시", "전시/미술")];
  const out = eventsToNearby(rows, hongdae, 2000, 10);
  assert.deepEqual(out.map((n) => n.name), ["가까운 연극", "중간 전시"]);
  assert.equal(out[0].address, "홍대 소극장");
  assert.equal(out[0].group, "공연 행사");
  assert.equal(out[0].kind_label, "행사 · 연극");
  assert.equal(out[0].url, null);
});

test("eventsToNearby: 좌표나 제목이 없으면 건너뛰고 개수를 자른다", () => {
  const rows: EventRow[] = [{ title: "", category: "연극", venue: null, lat: 37.55, lng: 126.92 }, { title: "좌표 없음", category: "연극", venue: null, lat: null, lng: null }, ev("가", "연극"), ev("나", "연극", 0.002)];
  assert.equal(eventsToNearby(rows, hongdae, 2000, 10).length, 2);
  assert.equal(eventsToNearby(rows, hongdae, 2000, 1).length, 1);
});

/** 조회 체인을 흉내 내는 가짜 DB. 마지막 limit 에서 결과를 돌려준다. */
function fakeDb(result: { data: EventRow[] | null; error: unknown } | "throw") {
  const chain: Record<string, unknown> = {};
  for (const m of ["select", "lte", "gte"]) chain[m] = () => chain;
  chain.limit = () => (result === "throw" ? Promise.reject(new Error("x")) : Promise.resolve(result));
  return { from: () => chain } as unknown as Parameters<typeof eventCandidates>[0];
}

test("eventCandidates: 조회 실패나 예외는 빈 목록", async () => {
  assert.deepEqual(await eventCandidates(fakeDb({ data: null, error: { message: "x" } }), hongdae, "2026-12-20", 10), []);
  assert.deepEqual(await eventCandidates(fakeDb("throw"), hongdae, "2026-12-20", 10), []);
  assert.equal((await eventCandidates(fakeDb({ data: [ev("연극", "연극")], error: null }), hongdae, "2026-12-20", 10)).length, 1);
});

test("findKindCandidates: 문화가 아니면 행사를 조회하지 않는다", async () => {
  const realKey = process.env.KAKAO_REST_API_KEY;
  const realFetch = globalThis.fetch;
  delete process.env.KAKAO_REST_API_KEY; // 카카오 호출 불가 → null
  try {
    let called = false;
    const db = { from: () => { called = true; return {}; } } as unknown as Parameters<typeof eventCandidates>[0];
    assert.equal(await findKindCandidates(db, hongdae, "restaurant", "2026-12-20", 10), null);
    assert.equal(called, false);
    // 문화: 카카오가 안 돼도 행사가 있으면 행사만으로 후보를 낸다. 둘 다 없으면 null.
    const out = await findKindCandidates(fakeDb({ data: [ev("연극", "연극")], error: null }), hongdae, "culture", "2026-12-20", 10);
    assert.deepEqual(out?.map((n) => n.name), ["연극"]);
    assert.equal(await findKindCandidates(fakeDb({ data: [], error: null }), hongdae, "culture", "2026-12-20", 10), null);
  } finally {
    globalThis.fetch = realFetch;
    if (realKey === undefined) delete process.env.KAKAO_REST_API_KEY;
    else process.env.KAKAO_REST_API_KEY = realKey;
  }
});

test("addYears: 날짜에 년을 더한다", () => {
  assert.equal(addYears("2026-12-20", 2), "2028-12-20");
});
