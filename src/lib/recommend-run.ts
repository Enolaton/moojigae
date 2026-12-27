// 추천 실행(서버 전용): 참여자 조건과 최신 스냅샷을 읽어 점수를 계산하고 recommendations 에 저장한다.
// 다른 사람의 출발지는 RLS 로 숨겨져 있어 service role 이 필요하다. 호출한 쪽이 요청의 참여자임을 먼저 확인해야 한다.
// 점수 계산은 recommend.ts(순수 함수), 이동시간 조회는 kakao-routes.ts.

import { dowOf, estimateFromDays } from "./congestion-profile.ts";
import { travelTime } from "./kakao-routes.ts";
import {
  ageBandOf,
  shortlist,
  scoreCheckedFirst,
  eventKindOf,
  eventKindsFor,
  type EventKind,
  type EngineInput,
  type GroupType,
  spreadTop,
  type PlaceInfo,
  type Person,
  type Scored,
  type TravelMatrix,
} from "./recommend.ts";
import { todayKst } from "./outings.ts";
import { isOverlapping } from "./place-overlaps.ts";
import { afterRun } from "./recommend-state.ts";
import { airForecast, type AirSource } from "./air-forecast.ts";
import { forecastWeather } from "./forecast.ts";
import { kmaWeather, type KmaWeather } from "./kma.ts";
import { hourWindow, windowLabel, type HourWindow } from "./time-window.ts";
import { estimateMinutes, haversineKm, parseTolerance } from "./travel.ts";
import { createAdminClient } from "./supabase/admin.ts";

/** 이동시간을 조회할 후보 수. 조회 수 = 후보 수 × 서로 다른 출발지 수라 카카오 일일 한도를 아끼려 작게 둔다. */
export const SHORTLIST_SIZE = 8;
/** 그중 가까운 곳으로 채우는 자리 */
export const NEAR_SLOTS = 3;
export const TOP_N = 3;
const CONCURRENCY = 4;
/** 추천 계산을 시도하는 최대 횟수(일시적인 실패를 한 번 더 받아 준다). */
const MAX_ATTEMPTS = 2;

/** groups.type → 가중치 유형. 'couple' 은 데이트. */
export function groupTypeOf(type: string): GroupType {
  return type === "couple" ? "date" : type === "family" || type === "solo" ? type : "friends";
}

/** empty: 다시 골랐더니 맞는 곳이 없어 이전 추천을 그대로 둔 경우. */
export type RunResult = { ok: true; recommendationId: string } | { ok: false; reason: "config" | "state" | "failed" | "empty" };

const startKey = (lat: number, lng: number) => `${lat.toFixed(3)},${lng.toFixed(3)}`;

/** 최대 CONCURRENCY 개씩 병렬로 실행한다. */
async function pool<T, R>(items: T[], fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]);
      }
    }),
  );
  return out;
}

/**
 * 요청의 추천을 계산해 저장한다.
 * - 처음: status 가 collecting 이고 모두 입력했을 때만. 'recommended' 로 먼저 바꿔 두 번 실행을 막는다.
 * - force: 이미 추천된 요청을 다시 계산해 새 추천을 추가한다(최신 것이 쓰인다).
 * - 맞는 곳이 없거나 실패했을 때의 상태는 afterRun(recommend-state.ts)이 정한다.
 */
export async function runRecommendation(requestId: string, opts: { force?: boolean } = {}): Promise<RunResult> {
  const db = createAdminClient();
  if (!db) {
    console.error("SUPABASE_SERVICE_ROLE_KEY 가 설정돼 있지 않아요.");
    return { ok: false, reason: "config" };
  }

  const { data: request } = await db
    .from("outing_requests")
    .select("id, group_id, budget_band, purposes, status, target_date, start_hour, end_hour")
    .eq("id", requestId)
    .maybeSingle();
  if (!request) return { ok: false, reason: "state" };

  const { data: parts } = await db.from("request_participants").select("user_id, submitted_at").eq("request_id", requestId);
  const participants = parts ?? [];
  if (participants.length === 0 || participants.some((p) => !p.submitted_at)) return { ok: false, reason: "state" };

  // 중복 실행 방지: collecting → recommended 를 한 번에 가져간 쪽만 계산한다.
  let claimed = false;
  if (opts.force) {
    if (request.status !== "recommended") return { ok: false, reason: "state" };
  } else {
    if (request.status !== "collecting") return { ok: false, reason: "state" };
    const { data } = await db
      .from("outing_requests")
      .update({ status: "recommended" })
      .eq("id", requestId)
      .eq("status", "collecting")
      .select("id");
    if (!data || data.length === 0) return { ok: false, reason: "state" };
    claimed = true;
  }

  // 일시적인 오류(데이터베이스·외부 서비스의 순간 실패)로 처음 시도가 실패할 수 있어 한 번 더 시도한다.
  // 두 번 모두 실패하면 원래 상태로 되돌리고, 어느 단계에서 왜 실패했는지 로그에 남긴다(2026-12-12 원인 미확인 실패 대비).
  let lastError = "error";
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      const exclude = opts.force ? await previouslyRecommended(db, requestId) : new Set<number>();
      const saved = await compute(db, request, participants.map((p) => p.user_id), exclude);
      if (!saved) return { ok: false, reason: "empty" };
      if (saved.step === "reopen") await reopen(db, requestId);
      return { ok: true, recommendationId: saved.id };
    } catch (e) {
      lastError = e instanceof Error ? e.message : "error";
      console.error(`runRecommendation failed (시도 ${attempt}/${MAX_ATTEMPTS}):`, lastError);
    }
  }
  // 다시 추천(force)이 실패한 경우도, 보여 줄 추천이 없으면 '입력 중'으로 되돌려 멈춰 있지 않게 한다.
  const had = await latestHasPlaces(db, requestId);
  if (had === null ? claimed : afterRun("failed", had) === "reopen") await reopen(db, requestId);
  return { ok: false, reason: "failed" };
}

type Db = NonNullable<ReturnType<typeof createAdminClient>>;

/** 가장 최근 추천에 장소가 있는지. 읽지 못하면 null. */
async function latestHasPlaces(db: Db, requestId: string): Promise<boolean | null> {
  const { data, error } = await db
    .from("recommendations")
    .select("result")
    .eq("request_id", requestId)
    .order("created_at", { ascending: false })
    .limit(1);
  if (error || !data) return null;
  const places = (data[0]?.result as { places?: unknown[] } | undefined)?.places;
  return Array.isArray(places) && places.length > 0;
}

/** '추천 완료'를 '입력 중'으로 되돌린다. 확정된 일정은 건드리지 않는다. */
async function reopen(db: Db, requestId: string): Promise<void> {
  const { error } = await db.from("outing_requests").update({ status: "collecting" }).eq("id", requestId).eq("status", "recommended");
  if (error) console.error("추천 상태를 되돌리지 못했어요:", error.code);
}

/** 이 요청에서 지금까지 추천한 장소들. 다시 추천할 때 같은 곳이 또 나오지 않게 뺀다. */
async function previouslyRecommended(db: Db, requestId: string): Promise<Set<number>> {
  const { data } = await db.from("recommendations").select("result").eq("request_id", requestId);
  const ids = new Set<number>();
  for (const row of data ?? []) {
    const places = (row.result as { places?: { place_id?: unknown }[] } | null)?.places ?? [];
    for (const p of places) if (typeof p.place_id === "number") ids.add(p.place_id);
  }
  return ids;
}

/**
 * 모든 후보 × 참여자의 이동시간을 직선거리로 어림한 표(estimateMinutes). 좌표가 없는 장소는 뺀다.
 * 실제 경로 조회 전에 후보를 고르는 용도이고, 결과에 저장하지 않는다.
 */
export function estimateMatrix(
  candidates: PlaceInfo[],
  people: Person[],
  startOf: Map<string, { lat: number; lng: number }>,
  coords: Map<number, { lat: number | null; lng: number | null }>,
): TravelMatrix {
  const out: TravelMatrix = {};
  for (const place of candidates) {
    const c = coords.get(place.id);
    if (!c || c.lat === null || c.lng === null) continue;
    out[place.id] = {};
    for (const p of people) {
      const s = startOf.get(p.id);
      out[place.id][p.id] = s ? estimateMinutes(haversineKm(s, { lat: c.lat, lng: c.lng })) : null;
    }
  }
  return out;
}

export interface EventBrief {
  title: string;
  category: string | null;
  venue: string | null;
  is_free: boolean | null;
  url: string | null;
}

export const EVENTS_PER_PLACE = 3;

/**
 * 장소별로 target_date 에 열리는 행사를 최대 EVENTS_PER_PLACE 개 찾는다. 키는 place_id.
 * service role 은 RLS 를 건너뛰므로 공개된(is_published) 행사만, 다른 출처와 겹쳐 가려진(duplicate_of) 행사는 뺀다.
 * 기간이 짧은 행사를 앞에 둔다(상설·장기 전시보다 그날 열리는 행사가 더 의미 있다).
 */
export async function eventsNear(
  db: Db,
  date: string,
  targets: { place_id: number; area_cd: string | null }[],
  /** 보여 줄 행사 분류. 비우면(null) 분류를 가리지 않는다. 분류를 모르는 행사(기타)는 가릴 때 뺀다. */
  kinds: ReadonlySet<EventKind> | null = null,
): Promise<Record<number, EventBrief[]>> {
  const areas = targets.flatMap((t) => (t.area_cd ? [t.area_cd] : []));
  if (areas.length === 0) return {};
  const { data, error } = await db
    .from("events")
    .select("title, category, venue, is_free, url, area_cd, start_date, end_date")
    .in("area_cd", areas)
    .eq("is_published", true)
    .is("duplicate_of", null)
    .lte("start_date", date)
    .gte("end_date", date);
  if (error || !data) return {}; // 행사 조회 실패가 추천 자체를 막지 않게 한다
  const out: Record<number, EventBrief[]> = {};
  for (const t of targets) {
    const rows = data
      .filter((e) => e.area_cd === t.area_cd)
      .filter((e) => {
        if (kinds === null) return true;
        const k = eventKindOf(e.category);
        return k !== null && kinds.has(k);
      })
      .map((e) => ({ e, span: Date.parse(e.end_date) - Date.parse(e.start_date) }))
      .sort((a, b) => a.span - b.span || a.e.title.localeCompare(b.e.title, "ko"))
      .slice(0, EVENTS_PER_PLACE)
      .map(({ e }) => ({ title: e.title, category: e.category, venue: e.venue, is_free: e.is_free, url: e.url }));
    if (rows.length > 0) out[t.place_id] = rows;
  }
  return out;
}

const DOW_LABEL = ["일", "월", "화", "수", "목", "금", "토"];

/** 혼잡도 설명 앞에 붙일 기준. 예: "토요일 14시~18시", "토요일 시각 미정(10~20시) 기준". */
export function congestNote(date: string, startHour: number | null, endHour: number | null, w: HourWindow): string {
  const dow = `${DOW_LABEL[dowOf(date)]}요일`;
  if (w.basis === "default") return `${dow} 시각 미정(10~20시) 기준`;
  const first = w.hours[0];
  const last = w.hours[w.hours.length - 1] + 1;
  return w.basis === "range" ? `${dow} ${windowLabel(startHour, endHour)}` : `${dow} ${first}~${last}시`;
}

/** 날씨 점수의 근거: 지금 관측값(오늘), 시간별 예보(24시간 안), 없음. */
export type WeatherSource = "now" | "forecast" | "kma" | "kma-mid" | "off";

/** 결과 화면에 한 줄로 알릴 사항: 시각 미정 기준, 혼잡도·날씨·미세먼지 반영 근거. */
export function resultNotes(
  used: string[],
  startHour: number | null,
  endHour: number | null,
  w: HourWindow,
  weather: WeatherSource,
  /** 이동시간 조회가 일부 실패해 이동 항목을 못 썼다. */
  travelMissing = false,
  air: AirSource = "off",
): string[] {
  const notes: string[] = [];
  // 누구의 조건인지 드러나지 않게 쓴다(그룹원과 공유 링크에서 모두 보인다).
  if (travelMissing) notes.push("일부 장소의 이동시간을 확인하지 못해 이번 점수에는 이동을 넣지 않았어요. 생각보다 먼 곳이 있을 수 있어요.");
  if (!used.includes("C")) notes.push("혼잡도는 아직 데이터를 쌓는 중이라 이번 점수에는 반영하지 못했어요.");
  else if (w.basis === "default") notes.push("만나는 시간이 정해지지 않아 낮 시간대(10~20시) 평소 혼잡도로 계산했어요.");
  else if (w.basis !== "range") notes.push(`만나는 시간이 일부만 정해져 ${w.hours[0]}~${w.hours[w.hours.length - 1] + 1}시 평소 혼잡도로 계산했어요.`);

  if (weather === "forecast") {
    if (air === "daily") notes.push("날씨는 시간별 예보, 미세먼지는 대기오염 예보로 반영했어요. 기상특보는 오늘 일정에만 반영해요.");
    else if (air === "weekly") notes.push("날씨는 시간별 예보, 미세먼지는 주간예보를 참고해 점수에만 반영했어요. 기상특보는 오늘 일정에만 반영해요.");
    else notes.push("날씨는 시간별 예보로 반영했어요. 미세먼지와 기상특보는 오늘 일정에만 반영해요.");
  } else if (weather === "kma") {
    if (air === "daily") notes.push("날씨는 기상청 단기예보, 미세먼지는 대기오염 예보로 반영했어요. 기상특보는 오늘 일정에만 반영해요.");
    else if (air === "weekly") notes.push("날씨는 기상청 단기예보, 미세먼지는 주간예보를 참고해 점수에만 반영했어요. 기상특보는 오늘 일정에만 반영해요.");
    else notes.push("날씨는 기상청 단기예보로 반영했어요. 미세먼지와 기상특보는 오늘 일정에만 반영해요.");
  } else if (weather === "kma-mid") {
    if (air === "daily") notes.push("날씨는 기상청 중기예보를 참고해 점수에만 반영했고, 미세먼지는 대기오염 예보로 반영했어요. 기상특보는 오늘 일정에만 반영하고, 예보는 바뀔 수 있어요.");
    else if (air === "weekly") notes.push("날씨와 미세먼지는 중기·주간예보를 참고해 점수에만 반영했어요. 기상특보는 오늘 일정에만 반영하고, 예보는 바뀔 수 있어요.");
    else notes.push("날씨는 기상청 중기예보를 참고해 점수에만 반영했어요. 미세먼지와 기상특보는 반영하지 않았고, 예보는 바뀔 수 있어요.");
  } else if (weather === "off") {
    if (air === "daily") notes.push("날씨 예보는 없어 반영하지 않았고, 미세먼지만 대기오염 예보로 반영했어요. 기상특보는 오늘 일정에만 반영해요.");
    else if (air === "weekly") notes.push("날씨 예보는 없어 반영하지 않았고, 미세먼지만 주간예보를 참고해 점수에만 반영했어요. 기상특보는 오늘 일정에만 반영해요.");
    else notes.push("날씨와 미세먼지 예보가 없어 이번 점수에는 반영하지 않았어요.");
  }
  return notes;
}

/**
 * 장소별 혼잡도 추정. 누적 기록(congestion_hourly)에서 일정 날짜와 같은 요일, 시각 구간의 평소 혼잡도를 낸다.
 * 근거가 없는 장소는 맵에 없다(점수에서 중립 또는 항목 제외).
 */
export async function congestionByPlace(
  db: Db,
  date: string,
  w: HourWindow,
): Promise<Map<number, NonNullable<ReturnType<typeof estimateFromDays>>>> {
  const out = new Map<number, NonNullable<ReturnType<typeof estimateFromDays>>>();
  const { data, error } = await db.rpc("congestion_days", { p_hours: w.hours, p_dow: dowOf(date) });
  if (error || !data) {
    console.error("congestion_days failed:", error?.code ?? "no data");
    return out; // 혼잡도를 못 읽어도 추천은 한다(혼잡도 항목만 빠진다)
  }
  const asOf = todayKst();
  for (const row of data as { place_id: number; same_dow: { d: string; v: number }[]; prior: number | string | null }[]) {
    const est = estimateFromDays(
      row.same_dow.map((x) => ({ day: x.d, v: Number(x.v) })),
      row.prior === null ? null : Number(row.prior),
      asOf,
    );
    if (est) out.set(row.place_id, est);
  }
  return out;
}

async function compute(
  db: Db,
  request: {
    id: string;
    group_id: string;
    budget_band: number;
    purposes: string[];
    target_date: string;
    start_hour: number | null;
    end_hour: number | null;
  },
  userIds: string[],
  exclude: Set<number>,
): Promise<{ id: string; step: "keep" | "reopen" } | null> {
  const [{ data: group }, { data: inputs }, { data: profiles }, { data: members }, { data: places }, { data: snaps }, commerce] =
    await Promise.all([
      db.from("groups").select("type").eq("id", request.group_id).single(),
      db.from("request_inputs").select("user_id, start_lat, start_lng, mood, travel_tolerance").eq("request_id", request.id),
      db.from("profiles").select("id, birth_year, likes, dislikes").in("id", userIds),
      db.from("group_members").select("user_id, likes, dislikes").eq("group_id", request.group_id).in("user_id", userIds),
      db.from("places").select("id, area_cd, area_nm, category, lat, lng, tags"),
      db.from("latest_snapshots").select(
        "place_id, cmrcl_age_rate, cmrcl_by_category, pay_cnt, pay_amt_min, pay_amt_max, temp, precipitation, precpt_type, pm10, pm25, air_idx, weather_alerts, fcst24",
      ),
      // 상권·결제는 10분치로는 표본이 작아 최근 24시간 합산을 쓴다.
      db.from("place_commerce_24h").select("place_id, cmrcl_age_rate, cmrcl_by_category, pay_cnt, pay_amt_min, pay_amt_max"),
    ]);
  if (!group || !inputs || !profiles || !places || !snaps) {
    const failed = [
      ["groups", group],
      ["request_inputs", inputs],
      ["profiles", profiles],
      ["places", places],
      ["latest_snapshots", snaps],
    ].flatMap(([name, value]) => (value ? [] : [name as string]));
    throw new Error(`데이터를 읽지 못했어요: ${failed.join(", ")}`);
  }

  const year = new Date().getFullYear();
  const profileOf = new Map(profiles.map((p) => [p.id, p]));
  const memberOf = new Map((members ?? []).map((m) => [m.user_id, m]));
  const starts = new Map<string, { lat: number; lng: number }>();
  const people: Person[] = [];
  const startOfPerson = new Map<string, string>();

  for (const input of inputs) {
    const profile = profileOf.get(input.user_id);
    const tolerance = parseTolerance(input.travel_tolerance);
    if (!profile || !tolerance || input.start_lat === null || input.start_lng === null) continue;
    const member = memberOf.get(input.user_id);
    people.push({
      id: input.user_id,
      age_band: ageBandOf(profile.birth_year, year),
      // 그룹에서 따로 정하지 않았으면(null) 저장된 내 성향을 쓴다.
      likes: member?.likes ?? profile.likes ?? [],
      dislikes: member?.dislikes ?? profile.dislikes ?? [],
      mood: input.mood,
      tolerance,
    });
    const key = startKey(Number(input.start_lat), Number(input.start_lng));
    starts.set(key, { lat: Number(input.start_lat), lng: Number(input.start_lng) });
    startOfPerson.set(input.user_id, key);
  }
  if (people.length !== userIds.length) throw new Error(`입력이 빠진 참여자가 있어요(${people.length}/${userIds.length}명)`);

  const snapOf = new Map(snaps.map((s) => [s.place_id, s]));
  // 합산을 읽지 못해도 추천은 최신 값으로 계속한다(마이그레이션 적용 전 배포 포함).
  if (commerce.error) console.error("place_commerce_24h 조회 실패, 최신 상권 값을 씁니다:", commerce.error.message);
  const commerceOf = new Map((commerce.data ?? []).map((c) => [c.place_id, c]));

  // 혼잡도: 일정 날짜의 요일·시각 구간에 맞춰 누적 기록(congestion_hourly)에서 추정한다. 현재 값으로 대신하지 않는다.
  const window = hourWindow(request.start_hour, request.end_hour);
  const congestion = await congestionByPlace(db, request.target_date, window);
  // 날씨: 오늘 일정은 지금 관측값을 쓴다. 다른 날짜는 일정 시각 전체가 시간별 예보(24시간)에 들어올 때만 예보를 쓰고,
  // 그 밖에는 점수·제외 규칙에서 뺀다(지금 날씨로 대신하지 않는다).
  const today = request.target_date === todayKst();
  const forecasts = new Map(
    today ? [] : snaps.flatMap((s) => {
      const f = forecastWeather(s.fcst24, request.target_date, window.hours);
      return f ? [[s.place_id, f] as const] : [];
    }),
  );
  // 일부 장소만 예보가 있으면 비교가 고르지 않아, 절반 이상일 때만 쓴다.
  let weather: WeatherSource = today ? "now" : forecasts.size > 0 && forecasts.size * 2 >= snaps.length ? "forecast" : "off";
  // 24시간 예보보다 먼 날짜는 기상청 예보를 쓰고, 오늘이 아닌 일정은 서울 미세먼지 예보(에어코리아)도 함께 조회한다.
  // 인증키가 없으면 둘 다 빈 값이라 반영하지 않는다.
  const located = places.flatMap((p) => (p.lat === null || p.lng === null ? [] : [{ id: p.id, lat: Number(p.lat), lng: Number(p.lng) }]));
  const [kma, airRes] = await Promise.all([
    weather === "off" ? kmaWeather(located, request.target_date, window.hours) : Promise.resolve(new Map<number, KmaWeather>()),
    today ? Promise.resolve(null) : airForecast(request.target_date),
  ]);
  if (weather === "off" && kma.size > 0 && kma.size * 2 >= located.length) {
    weather = [...kma.values()][0]!.soft ? "kma-mid" : "kma";
  }
  const air: AirSource = airRes?.source ?? "off";

  const coords = new Map(places.map((p) => [p.id, p]));
  const placeInfos: PlaceInfo[] = places.flatMap((p) => {
    const s = snapOf.get(p.id);
    if (!s || p.lat === null || p.lng === null) return []; // 실시간 데이터가 없는 장소는 추천하지 않는다
    const cg = congestion.get(p.id) ?? null;
    const cm = commerceOf.get(p.id) ?? s;
    const far = weather === "kma" || weather === "kma-mid" ? kma.get(p.id) : undefined;
    const fc = weather === "forecast" ? forecasts.get(p.id) : far;
    return [
      {
        id: p.id,
        name: p.area_nm,
        category: p.category,
        tags: p.tags ?? [],
        congest_lvl: cg?.level ?? null,
        congest_avg: cg?.avg ?? null,
        congest_days: cg?.days ?? null,
        cmrcl_age_rate: cm.cmrcl_age_rate,
        cmrcl_by_category: cm.cmrcl_by_category,
        pay_cnt: cm.pay_cnt,
        pay_amt_min: cm.pay_amt_min === null ? null : Number(cm.pay_amt_min),
        pay_amt_max: cm.pay_amt_max === null ? null : Number(cm.pay_amt_max),
        temp: today ? (s.temp === null ? null : Number(s.temp)) : (fc?.temp ?? null),
        precipitation: today && s.precipitation !== null ? Number(s.precipitation) : null,
        precpt_type: today ? s.precpt_type : (fc?.precpt_type ?? null),
        pm10: today && s.pm10 !== null ? Number(s.pm10) : null,
        pm25: today && s.pm25 !== null ? Number(s.pm25) : null,
        air_idx: today ? s.air_idx : (airRes?.grade ?? null),
        weather_alerts: today ? s.weather_alerts : null,
        ...(far?.soft ? { weather_soft: true } : {}),
        ...(airRes?.soft ? { air_soft: true } : {}),
      },
    ];
  });

  const base: EngineInput = {
    groupType: groupTypeOf(group.type),
    budgetBand: request.budget_band,
    purposes: request.purposes ?? [],
    people,
    places: placeInfos,
    congestNote: congestNote(request.target_date, request.start_hour, request.end_hour, window),
    useWeather: weather !== "off" || air !== "off",
  };

  const startCoords = new Map(people.map((p) => [p.id, starts.get(startOfPerson.get(p.id)!)!]));
  const rank = async (candidates: PlaceInfo[]) => {
    // 1차: 직선거리로 어림한 이동시간을 넣고 점수 상위 후보만 골라 실제 이동시간을 조회한다(출발지가 같은 사람은 한 번만).
    // 어림값 없이 고르면 이동 조건에 걸려 최종 후보가 3곳보다 적게 남는 일이 잦다.
    const estimate = estimateMatrix(candidates, people, startCoords, coords);
    const picked = shortlist({ ...base, places: candidates, travel: estimate }, SHORTLIST_SIZE, NEAR_SLOTS);
    const pairs = [...starts.entries()].flatMap(([key, from]) => picked.map((place) => ({ key, from, place })));
    const minutes = await pool(pairs, async ({ from, place }) => {
      const c = coords.get(place.id)!;
      const r = await travelTime(from, { lat: c.lat as number, lng: c.lng as number });
      return r?.minutes ?? null;
    });
    const byStart = new Map<string, Map<number, number | null>>();
    pairs.forEach((pair, i) => {
      if (!byStart.has(pair.key)) byStart.set(pair.key, new Map());
      byStart.get(pair.key)!.set(pair.place.id, minutes[i]);
    });
    const travel: TravelMatrix = {};
    for (const place of picked) {
      travel[place.id] = {};
      for (const p of people) travel[place.id][p.id] = byStart.get(startOfPerson.get(p.id)!)?.get(place.id) ?? null;
    }
    // 2차: 후보에 실제 이동 항목까지 넣어 최종 순위를 낸다. 조회에 실패한 곳은 '적게' 조건을 확인한 곳보다 뒤로 미룬다.
    return scoreCheckedFirst({ ...base, places: picked, travel });
  };

  // 다시 추천이면 이전에 추천한 곳은 빼고 고른다. 빼고 나서 3곳이 안 되면 제외 없이 다시 고른다.
  let result = await rank(exclude.size > 0 ? placeInfos.filter((p) => !exclude.has(p.id)) : placeInfos);
  if (exclude.size > 0 && result.ranked.length < TOP_N) result = await rank(placeInfos);
  // 영역이 거의 겹치는 두 곳(광화문·덕수궁과 광화문광장 등)이 함께 나오지 않게 한다(모자라면 점수 순으로 채운다).
  const top: Scored[] = spreadTop(result.ranked, (a, b) => isOverlapping(coords.get(a)?.area_cd, coords.get(b)?.area_cd), TOP_N);

  // 추천된 곳 근처에서 그날 열리는 행사(점수에는 반영하지 않고 보여주기만 한다).
  // 고른 목적에 맞는 분류만 붙인다(식사·카페·산책만 골랐으면 붙이지 않는다).
  const eventKinds = eventKindsFor(base.purposes);
  const events =
    eventKinds !== null && eventKinds.size === 0
      ? {}
      : await eventsNear(
          db,
          request.target_date,
          top.map((t) => ({ place_id: t.place_id, area_cd: coords.get(t.place_id)?.area_cd ?? null })),
          eventKinds,
        );

  // 맞는 곳이 없는데 보여 주던 추천이 있으면 저장하지 않는다(그 추천과 투표를 지킨다).
  const step = afterRun(top.length > 0 ? "places" : "empty", top.length > 0 ? false : (await latestHasPlaces(db, request.id)) !== false);
  if (step === "discard") return null;

  // recommendations 는 그룹원 모두가 읽는다. 사람별 이동시간·출발지는 넣지 않고, 가장 오래 걸리는 사람의 시간만 남긴다.
  const { data: saved, error } = await db
    .from("recommendations")
    .insert({
      request_id: request.id,
      input: {
        group_type: base.groupType,
        budget_band: base.budgetBand,
        purposes: base.purposes,
        participants: people.length,
        candidates: placeInfos.length,
      },
      result: {
        places: top,
        events,
        meta: {
          weights: result.weights,
          adjustments: result.adjustments,
          used: result.used,
          excluded: result.excluded,
          travel_used: result.used.includes("D"),
          notes: resultNotes(
            result.used,
            request.start_hour,
            request.end_hour,
            window,
            weather,
            top.length > 0 && !result.used.includes("D"),
            air,
          ),
        },
      },
    })
    .select("id")
    .single();
  if (error || !saved) throw new Error(`추천을 저장하지 못했어요: ${error?.code ?? "no row"}`);
  return { id: saved.id as string, step: step === "reopen" ? "reopen" : "keep" };
}
