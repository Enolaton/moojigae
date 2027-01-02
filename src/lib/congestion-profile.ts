// 요일·시간대 혼잡도 추정. 장소 하나의 (날짜, 시간)별 혼잡 단계 기록에서 선택한 요일·시각 구간의 평소 혼잡도를 낸다.
// 단계는 서울시 4단계(여유 0, 보통 1, 약간 붐빔 2, 붐빔 3)를 그대로 쓰고, 새 기준을 만들지 않는다.
// 설계: docs/CONGESTION_MODEL.md

export const CONGEST_LEVELS = ["여유", "보통", "약간 붐빔", "붐빔"] as const;

/** 한 장소의 한 시간 기록. day 는 한국 시간 날짜(YYYY-MM-DD), idx 는 그 시간의 단계 번호 평균(0~3). */
export interface HourlyObs {
  day: string;
  hour: number;
  idx: number;
}

/** 오래된 날의 비중이 절반이 되는 날 수. 2027-01-02 4주치(29일) 백테스트 결과 28일→14일로 조정. */
export const HALF_LIFE_DAYS = 14;
/** 관측이 적을 때 같은 시간대의 전체 평균 쪽으로 끌어당기는 세기(관측 하루의 비중과 같은 단위). 2027-01-02 백테스트 결과 1→0.35로 조정. */
export const SHRINK_DAYS = 0.35;

export interface CongestionEstimate {
  /** 단계 번호 평균(0~3). 점수에는 이 값을 쓴다. */
  avg: number;
  /** avg 에 가장 가까운 서울시 단계 이름. */
  level: string;
  /** 근거가 된 서로 다른 날의 수. 설명에 "관측 N일"로 보여 준다. */
  days: number;
}

const msPerDay = 86_400_000;
const ageDays = (day: string, asOf: string) => Math.max(0, Math.round((Date.parse(asOf) - Date.parse(day)) / msPerDay));
/** 한국 날짜 문자열의 요일(0=일 … 6=토). 날짜만 있으면 시간대와 무관하게 UTC 로 읽어도 같다. */
export const dowOf = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay();

const levelOf = (avg: number) => CONGEST_LEVELS[Math.min(3, Math.max(0, Math.round(avg)))];

/**
 * 선택한 요일들·시각 구간의 평소 혼잡도.
 * - 같은 요일의 서로 다른 날마다 구간 평균을 한 값으로 만들고(같은 날 두 번 센 것을 막는다),
 * - 최근 날에 더 큰 비중(반감기 HALF_LIFE_DAYS)을 주며,
 * - 관측이 적으면 같은 시각 구간의 모든 요일 평균(prior) 쪽으로 끌어당긴다(SHRINK_DAYS).
 * 해당 요일 관측이 하나도 없으면 null 이다(점수에서 빼야 한다. 현재 값으로 대신하지 않는다).
 */
export function estimateCongestion(
  obs: HourlyObs[],
  target: { dows: number[]; hours: number[]; asOf: string },
): CongestionEstimate | null {
  const hours = new Set(target.hours);
  const inWindow = obs.filter((o) => hours.has(o.hour));
  const byDay = new Map<string, number[]>();
  for (const o of inWindow) byDay.set(o.day, [...(byDay.get(o.day) ?? []), o.idx]);
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const dayValues = [...byDay.entries()].map(([day, xs]) => ({ day, v: mean(xs) }));

  const same = dayValues.filter((d) => target.dows.includes(dowOf(d.day)));
  return estimateFromDays(same, dayValues.length === 0 ? null : mean(dayValues.map((d) => d.v)), target.asOf);
}

/**
 * 하루에 한 값으로 줄여 둔 기록(DB 함수 congestion_days 의 결과)에서 추정한다.
 * same: 선택한 요일의 날별 값(v = 시각 구간 평균 단계 0~3), prior: 모든 요일의 날 평균(없으면 null).
 */
export function estimateFromDays(
  same: { day: string; v: number }[],
  prior: number | null,
  asOf: string,
): CongestionEstimate | null {
  if (same.length === 0 || prior === null) return null;
  let w = 0;
  let sum = 0;
  for (const d of same) {
    const wt = 0.5 ** (ageDays(d.day, asOf) / HALF_LIFE_DAYS);
    w += wt;
    sum += wt * d.v;
  }
  const avg = (sum + SHRINK_DAYS * prior) / (w + SHRINK_DAYS);
  return { avg, level: levelOf(avg), days: same.length };
}
