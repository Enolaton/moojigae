// 이동시간과 이동 허용도. Next 의존성이 없는 순수 함수라 테스트할 수 있다.
// 경로 API 호출은 kakao-routes.ts 가 맡고, 여기서는 응답 해석과 점수 계산만 한다.

/** 이동 허용도. DB 의 request_inputs.travel_tolerance 허용 값과 같아야 한다. */
export const TOLERANCES = [
  { value: "little", label: "적게 움직여요", maxMinutes: 20 },
  { value: "normal", label: "보통이에요", maxMinutes: 45 },
  { value: "any", label: "상관없어요", maxMinutes: null },
] as const;

export type Tolerance = (typeof TOLERANCES)[number]["value"];

export function toleranceLabel(value: string | null): string {
  return TOLERANCES.find((t) => t.value === value)?.label ?? "-";
}

export function parseTolerance(value: unknown): Tolerance | null {
  return TOLERANCES.find((t) => t.value === value)?.value ?? null;
}

export interface TravelFit {
  /** '적게 움직임'인 사람의 허용 시간을 넘어 후보에서 빼야 하는가 */
  excluded: boolean;
  /** 허용 시간을 넘긴 비율(0 이상). 허용 안이면 0 */
  excess: number;
  /** 허용 시간 안에서 얼마나 가까운가 0.2~1. 허용 시간에 가까울수록 낮다. '상관없음'은 항상 1 */
  closeness: number;
}

/** 한 사람의 이동시간(분)이 허용도에 맞는지. '상관없음'은 아무리 멀어도 감점이 없다. */
export function travelFit(minutes: number, tolerance: Tolerance): TravelFit {
  const max = TOLERANCES.find((t) => t.value === tolerance)?.maxMinutes ?? null;
  if (max === null) return { excluded: false, excess: 0, closeness: 1 };
  const closeness = Math.round((1 - 0.8 * Math.min(1, minutes / max)) * 1000) / 1000;
  if (minutes <= max) return { excluded: false, excess: 0, closeness };
  return { excluded: tolerance === "little", excess: (minutes - max) / max, closeness };
}

/**
 * 이동 적합도 D(0~1). 참여자별 (가까움 × (1 − 초과 비율, 최대 1))의 평균.
 * 허용 시간 안에서도 가까울수록 높아서, 이동 비중을 올리면 가까운 곳이 실제로 앞선다.
 * '상관없음'인 사람은 아무리 멀어도 감점이 없다. 후보를 뺄지는 따로 보고(excluded), 여기서는 점수만 낸다.
 */
export function travelScore(fits: readonly TravelFit[]): number {
  if (fits.length === 0) return 1;
  const sum = fits.reduce((acc, f) => acc + f.closeness * (1 - Math.min(1, f.excess)), 0);
  return sum / fits.length;
}

/**
 * 직선거리(km)로 어림한 이동시간(분)의 하한. 1km 당 1.2분은 어떤 대중교통·도보보다 빨라서 실제 시간보다 길게 나오지 않는다.
 * 카카오 경로를 부르기 전에 후보를 고를 때만 쓴다(너무 먼 곳을 일찍 거르고, 이동 점수를 어림해 순위에 반영).
 * 실제 시간이 아니므로 결과에 보여주거나 저장하지 않는다.
 */
export const ESTIMATE_MIN_PER_KM = 1.2;

export function estimateMinutes(km: number): number {
  return Math.round(km * ESTIMATE_MIN_PER_KM);
}

/** 두 점 사이 직선거리(km). 이동시간 계산에는 쓰지 않고, 도보 조회가 필요한 거리인지 가르거나 후보를 고를 때 어림하는 데 쓴다. */
export function haversineKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
}

/** 이 거리 이하면 도보도 조회해 더 빠른 쪽을 쓴다(도보가 대중교통보다 빠른 짧은 구간). */
export const WALK_CHECK_KM = 3;

export interface RouteTime {
  minutes: number;
  mode: "transit" | "walk";
}

/** 카카오 대중교통 응답에서 가장 빠른 경로의 시간(분). 경로가 없으면 null. */
export function parseTransitMinutes(body: unknown): number | null {
  const b = body as { status?: string; routes?: { properties?: { totalTime?: unknown } }[] } | null;
  if (!b || b.status !== "OK" || !Array.isArray(b.routes)) return null;
  const times = b.routes
    .map((r) => r.properties?.totalTime)
    .filter((t): t is number => typeof t === "number" && Number.isFinite(t) && t > 0);
  if (times.length === 0) return null;
  return Math.ceil(Math.min(...times) / 60);
}

/** 카카오 도보 응답의 시간(분). 경로가 없으면 null. */
export function parseWalkMinutes(body: unknown): number | null {
  const b = body as { status?: string; route?: { properties?: { totalTime?: unknown } } } | null;
  const t = b?.route?.properties?.totalTime;
  if (!b || b.status !== "OK" || typeof t !== "number" || !Number.isFinite(t) || t <= 0) return null;
  return Math.ceil(t / 60);
}

/** 대중교통과 도보 결과 중 더 빠른 쪽. 둘 다 없으면 null. */
export function pickFastest(transit: number | null, walk: number | null): RouteTime | null {
  if (transit !== null && (walk === null || transit <= walk)) return { minutes: transit, mode: "transit" };
  if (walk !== null) return { minutes: walk, mode: "walk" };
  return null;
}
