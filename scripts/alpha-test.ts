// 알파테스트: 고정 페르소나 10명(src/lib/personas.ts)으로 추천 엔진을 돌리고 기준에 맞는지 본다.
// 실행: node --no-warnings --experimental-strip-types scripts/alpha-test.ts <데이터폴더> [날짜] [--no-events] [--no-weather] [--hourly | --raw]
//   --no-weather 는 날씨 점수와 야외 제외를 모두 끈다(예보에 들지 않는 날짜와 같은 조건).
//   데이터폴더에는 rows.json(장소 118곳, docs/PERSONAS.md 의 쿼리로 만든다)이 있어야 한다.
//   행사 신호: 폴더에 ev_<날짜>.json(그날 장소별 행사 수)이 있으면 기본으로 쓴다(서비스 목표와 같은 조건). --no-events 로 끈다.
//   혼잡도(셋 중 하나):
//     --hourly  hourly.json(장소·날짜·시간별 단계, congestion_hourly 조회 결과)으로 최근 가중+관측 수 추정(congestion-profile.ts). 설계 방향이다.
//     (기본)    cong.json 이 있으면 페르소나의 when(요일·시간대)에 맞는 평균 단계
//     --raw     스냅샷 수집 시각의 값. 수집 시각에 따라 달라져 믿기 어렵다(비교용).
// 이동시간은 직선거리 어림(6 + 2.0 × km 분)이다. 실제 경로 API 결과가 아니다.

import { existsSync, readFileSync } from "node:fs";
import { estimateCongestion, type HourlyObs } from "../src/lib/congestion-profile.ts";
import { PERSONAS, type Persona } from "../src/lib/personas.ts";
import {
  affinity,
  BUDGET_CAP,
  COVER_FIT,
  PURPOSE_INTERESTS,
  purposeFit,
  scorePlaces,
  ticketOf,
  type EventKind,
  type PlaceInfo,
} from "../src/lib/recommend.ts";

const dir = process.argv[2];
if (!dir) {
  console.error("사용법: alpha-test.ts <데이터폴더> [날짜] [--events]");
  process.exit(2);
}
const date = process.argv.slice(3).find((a) => /^\d{4}-\d{2}-\d{2}$/.test(a)) ?? "2026-12-12";
const useEvents = !process.argv.includes("--no-events") && existsSync(`${dir}/ev_${date}.json`);

// 운영 DB 조회 결과(JSON)라 열 타입을 일일이 적지 않는다.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;
const rows: Row[] = JSON.parse(readFileSync(`${dir}/rows.json`, "utf8"));
const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));

const evByPlace = new Map<number, Record<EventKind, number>>();
if (useEvents) {
  const kind = (c: string): EventKind | null =>
    ["콘서트", "클래식", "연극", "뮤지컬/오페라", "국악", "무용", "영화"].includes(c) ? "show" : c === "전시/미술" ? "culture" : c === "교육/체험" ? "activity" : null;
  const ev: { place_id: number; category: string; n: number }[] = JSON.parse(readFileSync(`${dir}/ev_${date}.json`, "utf8")).rows;
  for (const e of ev) {
    const k = kind(e.category);
    if (!k) continue;
    const cur = evByPlace.get(e.place_id) ?? { show: 0, culture: 0, activity: 0 };
    cur[k] += Number(e.n);
    evByPlace.set(e.place_id, cur);
  }
}

// --congestion: cong.json(장소별·요일유형별·시간대별 평균 혼잡 단계)이 있으면 페르소나의 when 에 맞는 값으로 혼잡도를 바꾼다.
// 없으면 스냅샷 수집 시각의 혼잡도를 그대로 쓰는데, 새벽에 받은 값이면 거의 모든 곳이 '여유'다.
type Cong = { place_id: number; daytype: string; part: string; avg_lvl: string };
const raw = process.argv.includes("--raw");
const hourly = process.argv.includes("--hourly");
const cong: Cong[] = !raw && !hourly && existsSync(`${dir}/cong.json`)
  ? JSON.parse(readFileSync(`${dir}/cong.json`, "utf8").replace(/^[^{]*/, "")).rows
  : [];
// --hourly: hourly.json(장소·날짜·시간별 단계 평균)으로 congestion-profile 의 추정(최근 가중 + 관측 수 끌어당김)을 쓴다.
const hourlyBy = new Map<number, HourlyObs[]>();
if (hourly) {
  const hr: { place_id: number; d: string; hr: number; idx: string }[] = JSON.parse(readFileSync(`${dir}/hourly.json`, "utf8").replace(/^[^{]*/, "")).rows;
  for (const h of hr) hourlyBy.set(h.place_id, [...(hourlyBy.get(h.place_id) ?? []), { day: h.d, hour: h.hr, idx: Number(h.idx) }]);
}
const WHEN = { weekend: [0, 6], weekday: [1, 2, 3, 4, 5] } as const;
const HOURS = { day: [14, 15, 16], evening: [18, 19, 20] } as const;
const LEVELS = ["여유", "보통", "약간 붐빔", "붐빔"];
const levelAt = (placeId: number, p: Persona): string | null => {
  const c = cong.find((x) => x.place_id === placeId && x.daytype === p.when.day && x.part === p.when.time);
  return c ? LEVELS[Math.min(3, Math.floor(Number(c.avg_lvl) + 0.5))] : null;
};

const places: PlaceInfo[] = rows.map((r) => ({
  id: r.id, name: r.area_nm, category: r.category, tags: r.tags ?? [], congest_lvl: r.congest_lvl,
  cmrcl_age_rate: r.cmrcl_age_rate, cmrcl_by_category: r.cmrcl_by_category, pay_cnt: r.pay_cnt,
  pay_amt_min: num(r.pay_amt_min), pay_amt_max: num(r.pay_amt_max), temp: num(r.temp), precipitation: num(r.precipitation),
  precpt_type: r.precpt_type, pm10: num(r.pm10), pm25: num(r.pm25), air_idx: r.air_idx, weather_alerts: r.weather_alerts,
  ...(useEvents ? { events: evByPlace.get(r.id) ?? { show: 0, culture: 0, activity: 0 } } : {}),
}));
const byId = new Map(places.map((p) => [p.id, p]));
const geo = new Map<string, { lat: number; lng: number }>(rows.map((r) => [r.area_nm, { lat: Number(r.lat), lng: Number(r.lng) }]));
const geoById = new Map<number, { lat: number; lng: number }>(rows.map((r) => [r.id, { lat: Number(r.lat), lng: Number(r.lng) }]));
const minutes = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) =>
  Math.round(6 + 2.0 * Math.hypot((a.lng - b.lng) * 88.8, (a.lat - b.lat) * 111));

/** 혼잡도를 시나리오에 맞게 바꾼다: --hourly 면 시간별 추정, 기본은 요일·시간대 평균(cong.json), 없으면 그대로. */
function withCongestion(x: PlaceInfo, p: Persona): PlaceInfo {
  if (hourly) {
    const r = estimateCongestion(hourlyBy.get(x.id) ?? [], { dows: [...WHEN[p.when.day]], hours: [...HOURS[p.when.time]], asOf: "2026-12-08" });
    return r ? { ...x, congest_lvl: r.level, congest_avg: r.avg } : { ...x, congest_lvl: null };
  }
  if (cong.length) return { ...x, congest_lvl: levelAt(x.id, p) ?? x.congest_lvl };
  return x;
}

function run(p: Persona, exclude: Set<number> = new Set(), purposes = p.purposes) {
  const travel: Record<number, Record<string, number | null>> = {};
  for (const pl of places) {
    travel[pl.id] = {};
    for (const mem of p.members) {
      const from = geo.get(mem.start);
      if (!from) throw new Error(`출발지를 찾을 수 없음: ${mem.start}`);
      travel[pl.id][mem.id] = minutes(from, geoById.get(pl.id)!);
    }
  }
  return scorePlaces({
    groupType: p.groupType, budgetBand: p.budget, purposes, people: p.members.map((x) => ({ id: x.id, age_band: x.age_band, likes: x.likes, dislikes: x.dislikes, mood: x.mood, tolerance: x.tolerance })),
    places: places.filter((x) => !exclude.has(x.id)).map((x) => withCongestion(x, p)), travel,
    useWeather: !process.argv.includes("--no-weather"),
  });
}

const SLOT = ["meal", "cafe"];
const LABEL: Record<string, string> = { meal: "식사·술", cafe: "카페", walk: "산책·힐링", culture: "전시·문화", show: "영화·공연", activity: "액티비티·체험", shopping: "쇼핑" };
const BUDGET_LABEL = ["", "2만원 이하", "2~4만원", "4~7만원", "7~10만원", "10만원 이상"];

/** 이 장소가 목적에 맞는지(엔진의 purposeFit 과 같은 기준). 식사·카페는 상권 비중 기준. */
const fitsPurpose = (q: string, pl: PlaceInfo) =>
  SLOT.includes(q) ? affinity(PURPOSE_INTERESTS[q][0], pl) >= (q === "meal" ? 0.8 : 0.7) : purposeFit(q, pl) >= COVER_FIT;

interface Check { name: string; ok: boolean; note: string }

function evaluate(p: Persona) {
  const res = run(p);
  const top = res.ranked.slice(0, 3);
  const checks: Check[] = [];

  checks.push({ name: "후보 3곳", ok: top.length === 3, note: `${top.length}곳` });

  const covered = p.purposes.filter((q) => top.some((t) => fitsPurpose(q, byId.get(t.place_id)!)));
  const region = p.purposes.filter((q) => !SLOT.includes(q));
  const regionCovered = region.filter((q) => covered.includes(q));
  checks.push({
    name: "지역 목적 충족",
    ok: regionCovered.length === region.length,
    note: p.purposes.length === 0 ? "목적 없음" : `${covered.map((q) => LABEL[q]).join(",") || "없음"} (${covered.length}/${p.purposes.length})`,
  });

  const cap = BUDGET_CAP[p.budget];
  const tickets = top.map((t) => ticketOf(byId.get(t.place_id)!));
  const over = tickets.filter((k) => k !== null && k > cap).length;
  const unknown = tickets.filter((k) => k === null).length;
  checks.push({ name: "예산 안", ok: over <= 1, note: `초과 ${over}곳${unknown ? ` · 정보없음 ${unknown}곳` : ""} (${BUDGET_LABEL[p.budget]})` });

  // 한도는 사람마다 따로 본다: 적게 20분 · 보통 45분 · 상관없어요는 제한 없음.
  const LIMIT: Record<string, number> = { little: 20, normal: 45 };
  const farList: string[] = [];
  for (const t of top) {
    const to = geoById.get(t.place_id)!;
    for (const m of p.members) {
      const lim = LIMIT[m.tolerance];
      const min = minutes(geo.get(m.start)!, to);
      if (lim !== undefined && min > lim) farList.push(`${t.name}(${m.id} ${min}분>${lim}분)`);
    }
  }
  const far = Math.max(...top.map((t) => t.max_minutes ?? 0));
  checks.push({ name: "이동 한도", ok: farList.length === 0, note: farList.length ? farList.join(", ") : `가장 먼 사람 최대 ${far}분 (사람별 한도 안)` });

  const disliked = p.members.flatMap((x) => x.dislikes);
  const bad = top.filter((t) => disliked.some((d) => affinity(d, byId.get(t.place_id)!) >= 0.7));
  checks.push({ name: "비선호 회피", ok: bad.length === 0, note: bad.length ? bad.map((b) => b.name).join(",") : "없음" });

  if (p.members.some((x) => x.mood === "calm")) {
    const crowded = top.filter((t) => t.congest_lvl === "붐빔" || t.congest_lvl === "약간 붐빔").length;
    checks.push({ name: "한적함", ok: crowded === 0, note: crowded ? `붐빔 이상 ${crowded}곳` : "붐빔·약간 붐빔 없음" });
  }

  const again = run(p, new Set(top.map((t) => t.place_id))).ranked.slice(0, 3);
  checks.push({ name: "다시 추천", ok: again.length === 3, note: again.map((t) => t.name).join(", ") });

  // 목적을 골랐을 때와 비웠을 때의 차이(목적이 결과에 영향을 주는지)
  const blank = run(p, new Set(), []).ranked.slice(0, 3).map((t) => t.place_id);
  const changed = top.filter((t) => !blank.includes(t.place_id)).length;
  return { res, top, checks, again, changed };
}

let failed = 0;
let totalChecks = 0;
const seen = new Map<string, number>();
console.log(`# 알파테스트 · ${date}${useEvents ? " · 행사 신호 포함" : ""} · 혼잡도 ${hourly ? "최근 가중+관측 수(시간별)" : raw ? "수집 시각 값(원본)" : cong.length ? "요일·시간대 평균(미래)" : "수집 시각 값(주의)"} · 장소 ${places.length}곳
`);
for (const p of PERSONAS) {
  const { res, top, checks, changed } = evaluate(p);
  console.log(`## ${p.key} ${p.title}`);
  console.log(`${p.groupType} · ${p.members.length}명 · 예산 ${BUDGET_LABEL[p.budget]} · 목적 ${p.purposes.map((q) => LABEL[q]).join("+") || "골고루"}`);
  console.log(`가중치 조정: ${res.adjustments.map((a) => `${a.part}×${a.factor}`).join(" ") || "없음"}`);
  for (const t of top) {
    const pl = byId.get(t.place_id)!;
    const k = ticketOf(pl);
    seen.set(t.name, (seen.get(t.name) ?? 0) + 1);
    console.log(`  - ${t.name} ${Math.round(t.score * 100)}점 · 혼잡 ${t.congest_lvl ?? "-"} · 이동 최대 ${t.max_minutes}분 · 결제평균 ${k === null ? "정보없음" : `${(k / 10000).toFixed(1)}만`}`);
  }
  for (const c of checks) {
    totalChecks++;
    if (!c.ok) failed++;
    console.log(`  ${c.ok ? "통과" : "실패"} ${c.name}: ${c.note}`);
  }
  console.log(`  (참고) 목적을 비웠을 때와 다른 곳 ${changed}/3\n`);
}
const repeated = [...seen.entries()].filter(([, n]) => n > 1).map(([name, n]) => `${name}×${n}`);
console.log(`## 요약\n점검 ${totalChecks}개 중 실패 ${failed}개 · 서로 다른 추천 장소 ${seen.size}곳/30자리 · 2번 이상: ${repeated.join(", ") || "없음"}`);
process.exitCode = failed > 0 ? 1 : 0;
