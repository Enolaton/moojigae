import assert from "node:assert/strict";
import { test } from "node:test";
import { congestionByPlace, congestNote, eventsNear, resultNotes } from "./recommend-run.ts";
import { hourWindow } from "./time-window.ts";

type Row = { title: string; category: string | null; venue: string | null; is_free: boolean | null; url: string | null; area_cd: string; start_date: string; end_date: string };

/** supabase 쿼리 빌더 흉내: 체인을 그대로 이어 주다가 await 하면 rows 를 돌려준다. */
function fakeDb(rows: Row[] | null, calls: string[] = []) {
  const q: Record<string, unknown> = {
    select: () => q,
    in: (c: string) => (calls.push(`in:${c}`), q),
    eq: (c: string, v: unknown) => (calls.push(`eq:${c}=${String(v)}`), q),
    is: (c: string, v: unknown) => (calls.push(`is:${c}=${String(v)}`), q),
    lte: () => q,
    gte: () => q,
    then: (res: (v: unknown) => void) => res(rows ? { data: rows, error: null } : { data: null, error: { message: "x" } }),
  };
  return { from: () => q } as never;
}

const ev = (title: string, start: string, end: string, area = "POI1"): Row => ({
  title, category: "전시", venue: null, is_free: null, url: null, area_cd: area, start_date: start, end_date: end,
});

test("기간이 짧은 행사를 앞에 두고 장소마다 3개까지만 담는다", async () => {
  const rows = [
    ev("상설전", "2026-01-01", "2026-12-31"),
    ev("하루 공연", "2026-12-07", "2026-12-07"),
    ev("한 달 전시", "2026-12-01", "2026-12-31"),
    ev("주말 축제", "2026-12-06", "2026-12-08"),
    ev("다른 장소", "2026-12-07", "2026-12-07", "POI2"),
  ];
  const out = await eventsNear(fakeDb(rows), "2026-12-07", [
    { place_id: 1, area_cd: "POI1" },
    { place_id: 2, area_cd: "POI2" },
    { place_id: 3, area_cd: null },
  ]);
  assert.deepEqual(out[1].map((e) => e.title), ["하루 공연", "주말 축제", "한 달 전시"]);
  assert.deepEqual(out[2].map((e) => e.title), ["다른 장소"]);
  assert.equal(out[3], undefined);
});

test("고른 분류의 행사만 담고, 분류를 모르는 행사는 가릴 때 뺀다", async () => {
  const row = (title: string, category: string): Row => ({
    title, category, venue: null, is_free: null, url: null, area_cd: "POI1", start_date: "2026-12-07", end_date: "2026-12-07",
  });
  const rows = [row("전시A", "전시/미술"), row("공연A", "콘서트"), row("체험A", "교육/체험"), row("기타A", "기타")];
  const at = [{ place_id: 1, area_cd: "POI1" }];
  const titles = async (kinds: ReadonlySet<"show" | "culture" | "activity"> | null) =>
    (await eventsNear(fakeDb(rows), "2026-12-07", at, kinds))[1]?.map((e) => e.title).sort();
  assert.deepEqual(await titles(new Set(["culture"])), ["전시A"]);
  assert.deepEqual(await titles(new Set(["show", "activity"])), ["공연A", "체험A"]);
  // 가리지 않으면 모든 분류가 후보이고, 장소마다 3개까지만 담는다.
  assert.deepEqual(await titles(null), ["공연A", "기타A", "전시A"]);
  assert.equal(await titles(new Set([])), undefined);
});

test("공개된 행사만, 다른 출처와 겹쳐 가려진 행사는 빼고 조회한다", async () => {
  const calls: string[] = [];
  await eventsNear(fakeDb([], calls), "2026-12-07", [{ place_id: 1, area_cd: "POI1" }]);
  assert.ok(calls.includes("eq:is_published=true"));
  assert.ok(calls.includes("is:duplicate_of=null"));
});

test("조회에 실패해도 빈 결과를 돌려준다", async () => {
  assert.deepEqual(await eventsNear(fakeDb(null), "2026-12-07", [{ place_id: 1, area_cd: "POI1" }]), {});
  assert.deepEqual(await eventsNear(fakeDb([]), "2026-12-07", [{ place_id: 1, area_cd: null }]), {});
});

// ---- 후보 선별용 이동 어림

import { estimateMatrix } from "./recommend-run.ts";
import { estimateMinutes } from "./travel.ts";
import { shortlist, type PlaceInfo, type Person } from "./recommend.ts";

const mk = (id: number): PlaceInfo => ({
  id, name: `p${id}`, category: "발달상권", tags: [], congest_lvl: "여유", cmrcl_age_rate: { "20": 10 }, cmrcl_by_category: null,
  pay_cnt: null, pay_amt_min: null, pay_amt_max: null, temp: null, precipitation: null, precpt_type: null, pm10: null, pm25: null, air_idx: null, weather_alerts: null,
});
const person = (id: string, tolerance: Person["tolerance"]): Person => ({ id, age_band: "20", likes: [], dislikes: [], mood: "new", tolerance });

test("직선거리 어림은 1km 당 1.2분이고 좌표 없는 장소는 뺀다", () => {
  assert.equal(estimateMinutes(10), 12);
  assert.equal(estimateMinutes(0), 0);
  const coords = new Map<number, { lat: number | null; lng: number | null }>([[1, { lat: 37.5, lng: 127 }], [2, { lat: null, lng: null }]]);
  const m = estimateMatrix([mk(1), mk(2)], [person("a", "normal")], new Map([["a", { lat: 37.5, lng: 127 }]]), coords);
  assert.equal(m[1].a, 0);
  assert.equal(m[2], undefined);
});

test("어림한 이동시간을 넣으면 '적게' 허용을 넘는 먼 곳이 후보 선별에서 빠진다", () => {
  // 6~8번은 출발지 바로 옆, 1~5번은 55km 이상 떨어져 있다(어림 66분 > 20분). 점수가 같으면 번호 순이라 어림이 없으면 먼 곳이 뽑힌다.
  const all = [1, 2, 3, 4, 5, 6, 7, 8].map(mk);
  const coords = new Map(all.map((p) => [p.id, { lat: p.id >= 6 ? 37.5 + p.id * 0.001 : 38 + p.id * 0.1, lng: 127 }]));
  const people = [person("a", "little")];
  const input = { groupType: "friends" as const, budgetBand: 3, purposes: [] as string[], people, places: all };
  const est = estimateMatrix(all, people, new Map([["a", { lat: 37.5, lng: 127 }]]), coords);
  assert.deepEqual(shortlist(input, 3).map((p) => p.id).sort(), [1, 2, 3]);
  assert.deepEqual(shortlist({ ...input, travel: est }, 3).map((p) => p.id).sort(), [6, 7, 8]);
});

function rpcDb(result: { data: unknown; error: unknown }, calls: unknown[] = []) {
  return { rpc: (name: string, args: unknown) => (calls.push({ name, args }), Promise.resolve(result)) } as never;
}

test("혼잡도 추정: 일정 날짜의 요일과 시각 구간으로 RPC 를 부르고, 장소별로 추정한다", async () => {
  const calls: unknown[] = [];
  const rows = [
    { place_id: 1, same_dow: [{ d: "2026-12-05", v: "3" }], prior: "1", total_days: 3 },
    { place_id: 2, same_dow: [], prior: "2", total_days: 2 }, // 같은 요일 관측 없음 → 근거 없음
  ];
  const map = await congestionByPlace(rpcDb({ data: rows, error: null }, calls), "2026-12-12", hourWindow(14, 17));
  assert.deepEqual(calls, [{ name: "congestion_days", args: { p_hours: [14, 15, 16], p_dow: 6 } }]); // 12-12 는 토요일
  assert.ok(map.has(1) && !map.has(2));
  assert.equal(map.get(1)?.days, 1);
});

test("혼잡도 추정: RPC 가 실패해도 빈 결과로 이어 간다(추천은 막지 않는다)", async () => {
  const map = await congestionByPlace(rpcDb({ data: null, error: { code: "X" } }), "2026-12-12", hourWindow(null, null));
  assert.equal(map.size, 0);
});

test("혼잡도 기준 문구와 결과 안내", () => {
  assert.equal(congestNote("2026-12-12", 14, 18, hourWindow(14, 18)), "토요일 14시~18시");
  assert.equal(congestNote("2026-12-12", null, null, hourWindow(null, null)), "토요일 시각 미정(10~20시) 기준");
  assert.equal(congestNote("2026-12-12", 14, null, hourWindow(14, null)), "토요일 14~17시");

  const none = resultNotes(["P", "A"], null, null, hourWindow(null, null), "off");
  assert.ok(none.some((n) => n.includes("혼잡도는 아직 데이터를 쌓는 중")));
  assert.ok(none.some((n) => n.includes("날씨와 미세먼지 예보가 없어")));
  const def = resultNotes(["C", "P"], null, null, hourWindow(null, null), "now");
  assert.deepEqual(def, ["만나는 시간이 정해지지 않아 낮 시간대(10~20시) 평소 혼잡도로 계산했어요."]);
  assert.deepEqual(resultNotes(["C"], 14, 18, hourWindow(14, 18), "now"), []);
  assert.ok(resultNotes(["C"], 14, 18, hourWindow(14, 18), "forecast")[0].includes("시간별 예보"));
});

test("결과 안내: 날씨·미세먼지 예보 조합에 맞게 실제 반영 내용을 알린다", () => {
  const w = hourWindow(14, 18);
  const kmaDaily = resultNotes(["C"], 14, 18, w, "kma", false, "daily").join(" ");
  assert.match(kmaDaily, /기상청 단기예보/);
  assert.match(kmaDaily, /대기오염 예보/);
  assert.match(kmaDaily, /기상특보는 오늘 일정에만/);
  assert.doesNotMatch(kmaDaily, /미세먼지와 기상특보는 오늘/);

  const midWeekly = resultNotes(["C"], 14, 18, w, "kma-mid", false, "weekly").join(" ");
  assert.match(midWeekly, /중기·주간예보/);
  assert.match(midWeekly, /점수에만 반영/);

  const airOnlyDaily = resultNotes(["C"], 14, 18, w, "off", false, "daily").join(" ");
  assert.match(airOnlyDaily, /날씨 예보는 없어/);
  assert.match(airOnlyDaily, /미세먼지만 대기오염 예보/);

  const airOnlyWeekly = resultNotes(["C"], 14, 18, w, "off", false, "weekly").join(" ");
  assert.match(airOnlyWeekly, /날씨 예보는 없어/);
  assert.match(airOnlyWeekly, /미세먼지만 주간예보/);
});

test("이동시간이 빠졌으면 누구의 조건인지 말하지 않고 알린다", () => {
  const w = hourWindow(null, null);
  assert.ok(!resultNotes(["C"], null, null, w, "now").join(" ").includes("이동"));
  const note = resultNotes(["C"], null, null, w, "now", true).join(" ");
  assert.match(note, /이동을 넣지 않았어요/);
  assert.doesNotMatch(note, /적게/);
});
