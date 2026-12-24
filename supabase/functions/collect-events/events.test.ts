import assert from "node:assert/strict";
import { test } from "node:test";
import { collectEvents, distanceM, nearestArea, type CollectEventsDeps, type SavedEvent } from "./collector.ts";
import { EventApiError, parseEventPage, toEventRow, type RawEvent } from "./parse.ts";

const raw = (over: RawEvent = {}): RawEvent => ({
  CODENAME: "전시/미술",
  TITLE: " 겨울  전시 ",
  PLACE: "성수 갤러리",
  USE_TRGT: "누구나",
  USE_FEE: "무료",
  ORG_LINK: "https://example.org/a",
  MAIN_IMG: "https://culture.seoul.go.kr/img/1.jpg",
  STRTDATE: "2026-12-01 00:00:00.0",
  END_DATE: "2026-12-31 00:00:00.0",
  LOT: "127.0557",
  LAT: "37.5446",
  IS_FREE: "무료",
  HMPG_ADDR: "https://culture.seoul.go.kr/culture/culture/cultureEvent/view.do?cultcode=156277&menuNo=200013",
  PRO_TIME: "10:00~18:00",
  ...over,
});

test("행사 1건을 events 행으로 바꾼다", () => {
  const r = toEventRow(raw());
  assert.ok(r);
  assert.equal(r.source, "seoul_culture");
  assert.equal(r.source_id, "156277");
  assert.equal(r.title, "겨울 전시");
  assert.equal(r.start_date, "2026-12-01");
  assert.equal(r.end_date, "2026-12-31");
  assert.equal(r.lat, 37.5446);
  assert.equal(r.lng, 127.0557);
  assert.equal(r.is_free, true);
  assert.equal(r.url, raw().HMPG_ADDR);
});

test("유료·미표기를 구분하고 홈페이지가 없으면 원본 링크를 쓴다", () => {
  assert.equal(toEventRow(raw({ IS_FREE: "유료" }))?.is_free, false);
  assert.equal(toEventRow(raw({ IS_FREE: "" }))?.is_free, null);
  assert.equal(toEventRow(raw({ HMPG_ADDR: "" }))?.url, "https://example.org/a");
  assert.equal(toEventRow(raw({ HMPG_ADDR: "javascript:alert(1)", ORG_LINK: "" }))?.url, null);
});

test("행사 번호가 없으면 제목·시작일·장소로 식별한다", () => {
  assert.equal(toEventRow(raw({ HMPG_ADDR: "" }))?.source_id, "겨울 전시|2026-12-01|성수 갤러리");
});

test("서울 밖 좌표는 버리고 나머지 정보는 살린다", () => {
  const r = toEventRow(raw({ LAT: "0", LOT: "0" }));
  assert.equal(r?.lat, null);
  assert.equal(r?.lng, null);
});

test("제목이 없거나 날짜가 틀린 행은 건너뛴다", () => {
  assert.equal(toEventRow(raw({ TITLE: " " })), null);
  assert.equal(toEventRow(raw({ STRTDATE: "" })), null);
  assert.equal(toEventRow(raw({ STRTDATE: "2027-01-02 00:00:00.0", END_DATE: "2027-01-01 00:00:00.0" })), null);
});

test("응답 오류 코드는 EventApiError", () => {
  assert.throws(() => parseEventPage({ RESULT: { CODE: "INFO-100", MESSAGE: "인증키가 유효하지 않습니다" } }), EventApiError);
  assert.throws(() => parseEventPage({ culturalEventInfo: { RESULT: { CODE: "INFO-200" } } }), EventApiError);
  const ok = parseEventPage({ culturalEventInfo: { list_total_count: 2, RESULT: { CODE: "INFO-000" }, row: [raw(), raw()] } });
  assert.equal(ok.total, 2);
  assert.equal(ok.rows.length, 2);
});

test("오류 문구는 인증키를 가린 뒤에 자른다", () => {
  const key = "0123456789abcdef".repeat(2);
  // 주소가 120자 경계에 걸쳐 키가 중간에서 끊기는 위치
  const MESSAGE = `${"x".repeat(78)}http://openapi.seoul.go.kr:8088/${key}/json/culturalEventInfo/1/1000/`;
  for (const body of [{ RESULT: { CODE: "ERROR-500", MESSAGE } }, { culturalEventInfo: { RESULT: { CODE: "ERROR-500", MESSAGE } } }]) {
    assert.throws(
      () => parseEventPage(body),
      (e: Error) => !e.message.includes(key.slice(0, 4)) && e.message.includes("8088/***"),
    );
  }
});

test("거리 계산과 가장 가까운 장소 연결", () => {
  assert.ok(Math.abs(distanceM(37.5, 127.0, 37.5, 127.0)) < 1e-6);
  assert.ok(Math.abs(distanceM(37.5, 127.0, 37.51, 127.0) - 1112) < 5);
  const places = [
    { area_cd: "A", lat: 37.5446, lng: 127.0557 },
    { area_cd: "B", lat: 37.56, lng: 127.07 },
  ];
  assert.equal(nearestArea({ lat: 37.5447, lng: 127.0558 }, places, 1500), "A");
  assert.equal(nearestArea({ lat: 37.6, lng: 127.2 }, places, 1500), null);
  assert.equal(nearestArea({ lat: null, lng: null }, places, 1500), null);
});

function makeDeps(pages: Record<number, RawEvent[]>, total: number, failStarts: number[] = []) {
  const saved: SavedEvent[][] = [];
  const calls: number[] = [];
  const deps: CollectEventsDeps = {
    fetchPage: async (start) => {
      calls.push(start);
      if (failStarts.includes(start)) throw new Error("HTTP 500");
      return { total, rows: pages[start] ?? [] };
    },
    loadPlaces: async () => [{ area_cd: "POI1", lat: 37.5446, lng: 127.0557 }],
    saveRows: async (rows) => void saved.push(rows),
    today: () => "2026-12-07",
    now: () => new Date("2026-12-06T18:30:00Z"),
  };
  return { deps, saved, calls };
}

test("끝난 행사와 잘못된 행을 빼고 저장하며 가까운 장소에 연결한다", async () => {
  const { deps, saved } = makeDeps(
    {
      1: [
        raw(),
        raw({ HMPG_ADDR: "?cultcode=2", END_DATE: "2026-12-06 00:00:00.0" }), // 어제 끝남
        raw({ HMPG_ADDR: "?cultcode=3", TITLE: "" }), // 잘못된 행
        raw({ HMPG_ADDR: "?cultcode=4", LAT: "37.7", LOT: "127.3" }), // 멀리 있음
      ],
    },
    4,
  );
  const r = await collectEvents(deps, { pageSize: 1000 });
  assert.equal(r.fetched, 4);
  assert.equal(r.ended, 1);
  assert.equal(r.invalid, 1);
  assert.equal(r.saved, 2);
  assert.equal(r.linked, 1);
  assert.deepEqual(saved[0].map((e) => [e.source_id, e.area_cd]), [["156277", "POI1"], ["4", null]]);
  assert.ok(saved[0].every((e) => e.last_seen_at === "2026-12-06T18:30:00.000Z"));
});

test("여러 페이지를 받고 같은 행사가 겹치면 하나만 저장한다", async () => {
  const { deps, saved, calls } = makeDeps(
    { 1: [raw({ HMPG_ADDR: "?cultcode=1" })], 3: [raw({ HMPG_ADDR: "?cultcode=1" }), raw({ HMPG_ADDR: "?cultcode=9" })], 5: [] },
    5,
  );
  const r = await collectEvents(deps, { pageSize: 2 });
  assert.deepEqual([...calls].sort(), [1, 3, 5]);
  assert.equal(r.saved, 2);
  assert.equal(saved[0].length, 2);
});

test("일부 페이지가 실패해도 받은 만큼 저장하고 실패를 알린다", async () => {
  const { deps, saved } = makeDeps({ 1: [raw({ HMPG_ADDR: "?cultcode=1" })] }, 4, [3]);
  const r = await collectEvents(deps, { pageSize: 2 });
  assert.equal(r.saved, 1);
  assert.equal(saved.length, 1);
  assert.deepEqual(r.failedPages.map((f) => f.start), [3]);
});

test("첫 페이지를 못 받으면 저장하지 않는다", async () => {
  const { deps, saved } = makeDeps({}, 0, [1]);
  const r = await collectEvents(deps);
  assert.equal(r.saved, 0);
  assert.equal(saved.length, 0);
  assert.equal(r.failedPages.length, 1);
});
