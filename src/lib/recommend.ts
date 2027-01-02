// 추천 점수 엔진. 머신러닝 대신 설명 가능한 가중합을 쓴다.
//   S = w1·C + w2·A + w3·P + w4·D + w5·W + w6·B   (모두 0~1)
//   C 혼잡도, A 참여자 연령대 소비 비중, P 취향·기분·목적, D 이동 적합도, W 날씨, B 예산
// Next 의존성이 없는 순수 함수라 테스트할 수 있다. 데이터 읽기·API 호출은 recommend-run.ts 가 맡는다.

import { travelFit, travelScore, type Tolerance, type TravelFit } from "./travel.ts";

export type GroupType = "family" | "friends" | "date" | "solo";
export type PartKey = "C" | "A" | "P" | "D" | "W" | "B";
export type Weights = Record<PartKey, number>;

/**
 * 그룹 유형별 기본 가중치(시작값). 실제 계산에는 선택된 조건에 따라 adjustWeights 가 조정한 값을 쓴다.
 * 사용자가 직접 고른 값 가운데 취향 P 와 예산 B 의 비중을 높였다(이동 D 는 그대로). 수집 데이터에서 오는 연령대 소비 A·혼잡도 C·날씨 W 는
 * 모임이 입력한 조건보다 앞서지 않게 낮췄다(2026-12-21. 이전 값: P 0.2~0.3, A 0.2~0.25, B 0.05~0.1). 페르소나 결과는 docs/PERSONAS.md.
 */
export const WEIGHTS: Record<GroupType, Weights> = {
  solo: { C: 0.18, A: 0.18, P: 0.4, D: 0.05, W: 0.07, B: 0.12 },
  date: { C: 0.22, A: 0.16, P: 0.3, D: 0.15, W: 0.07, B: 0.1 },
  friends: { C: 0.13, A: 0.18, P: 0.3, D: 0.2, W: 0.06, B: 0.13 },
  family: { C: 0.21, A: 0.19, P: 0.33, D: 0.1, W: 0.08, B: 0.09 },
};

export const PART_LABEL: Record<PartKey, string> = {
  C: "혼잡도",
  A: "연령대 소비",
  P: "취향·기분",
  D: "이동",
  W: "날씨",
  B: "예산",
};

export interface CommerceCategory {
  cnt?: number;
  lrg?: string;
  mid?: string;
}

export interface PlaceInfo {
  id: number;
  name: string;
  category: string | null;
  tags: string[];
  congest_lvl: string | null;
  /**
   * 요일·시간대 평균 단계 0~3(congestion-profile.ts 의 추정). 있으면 혼잡도 점수는 이것으로 낸다.
   * congest_lvl 은 이 평균에 가장 가까운 서울시 단계 이름이다.
   */
  congest_avg?: number | null;
  /** congest_avg 의 근거가 된 같은 요일 관측 일수. 있으면 설명에 "관측 N일"로 보여 준다. */
  congest_days?: number | null;
  cmrcl_age_rate: Record<string, number> | null;
  cmrcl_by_category: CommerceCategory[] | null;
  pay_cnt: number | null;
  pay_amt_min: number | null;
  pay_amt_max: number | null;
  temp: number | null;
  precipitation: number | null;
  precpt_type: string | null;
  pm10: number | null;
  pm25: number | null;
  air_idx: string | null;
  weather_alerts: unknown[] | null;
  /** 중기예보처럼 거친 예보면 true. 비·눈이어도 야외 장소를 빼지 않고 점수만 낮춘다. */
  weather_soft?: boolean;
  /** 주간 미세먼지 예보처럼 거친 값(낮음/높음)이면 true. 야외 장소를 빼지 않고 점수만 낮춘다. */
  air_soft?: boolean;
  /**
   * 코스 날짜에 이 장소 근처에서 열리는 행사 수(분류별). 목적 점수에만 쓰인다.
   * 없으면(조회하지 않았으면) 상권·분류로만 어림한다. 2026-12-08 시뮬레이션용으로 추가했고 서비스에는 아직 연결하지 않았다.
   */
  events?: Partial<Record<EventKind, number>>;
}

/** 행사 분류: 공연(영화 포함), 전시, 교육·체험. */
export type EventKind = "show" | "culture" | "activity";

export interface Person {
  id: string;
  /** "10"~"60": 소비 비율 키와 같은 10년 단위 연령대 */
  age_band: string;
  likes: string[];
  dislikes: string[];
  mood: string;
  tolerance: Tolerance;
}

/** 후보 장소별·참여자별 이동시간(분). 조회에 실패한 쌍은 null. */
export type TravelMatrix = Record<number, Record<string, number | null>>;

export interface EngineInput {
  groupType: GroupType;
  budgetBand: number;
  /** 이번 코스의 목적(최대 3개). 비어 있으면 '골고루'. 값은 PURPOSE_INTERESTS 의 키다. */
  purposes: string[];
  people: Person[];
  places: PlaceInfo[];
  travel?: TravelMatrix;
  /** 조건 조정 없이 이 가중치를 그대로 쓴다. 조정 효과를 비교하는 분석·테스트용이며 서비스 코드는 넘기지 않는다. */
  weightsOverride?: Weights;
  /** 취향 점수 P 에서 목적이 차지하는 비율. 비중 비교용이며 서비스 코드는 넘기지 않는다(기본 PURPOSE_SHARE). */
  purposeShare?: number;
  /** 혼잡도 설명 앞에 붙일 기준 문구. 예: "토요일 14시~18시", "시각 미정(10~20시) 기준". 없으면 "평소". */
  congestNote?: string;
  /**
   * 날씨(W)를 점수에 쓸지. 기본 true. 오늘이 아니고 시간별 예보에도 들지 않는 일정은 false 로 두고, 현재 날씨로 대신하지 않는다.
   * false 면 날씨 제외(야외 장소 제외 규칙)와 날씨 점수를 모두 쓰지 않는다.
   */
  useWeather?: boolean;
}

export interface Scored {
  place_id: number;
  name: string;
  category: string | null;
  score: number;
  parts: Partial<Record<PartKey, number>>;
  reasons: string[];
  congest_lvl: string | null;
  /** 가장 오래 걸리는 사람의 이동시간(분). 이동 정보가 없으면 null */
  max_minutes: number | null;
}

/** 선택한 조건 때문에 어떤 항목의 비중을 바꿨는지. 개인별 정보는 담지 않고 결과와 함께 모두에게 보인다. */
export interface WeightAdjustment {
  part: PartKey;
  /** 기본 비중에 곱한 값(1보다 크면 높인 것) */
  factor: number;
  reason: string;
}

export interface EngineResult {
  ranked: Scored[];
  weights: Weights;
  adjustments: WeightAdjustment[];
  /** 점수식에 실제로 쓴 항목 */
  used: PartKey[];
  excluded: { weather: number; dislike: number; travel: number };
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const round2 = (v: number) => Math.round(v * 100) / 100;
const mean = (xs: number[]) => (xs.length === 0 ? 0 : xs.reduce((a, b) => a + b, 0) / xs.length);

// ---------------------------------------------------------------- C 혼잡도

const CONGEST_INDEX: Record<string, number> = { 여유: 0, 보통: 1, "약간 붐빔": 2, 붐빔: 3 };

/** 1 − 단계/3. 알 수 없으면 null. */
export function congestionScore(level: string | null): number | null {
  if (level === null || !(level in CONGEST_INDEX)) return null;
  return 1 - CONGEST_INDEX[level] / 3;
}

/** 장소의 혼잡도 점수. 평균 단계(congest_avg)가 있으면 그것을, 없으면 지금 단계를 쓴다. */
export function placeCongestion(place: Pick<PlaceInfo, "congest_lvl" | "congest_avg">): number | null {
  if (place.congest_avg !== undefined && place.congest_avg !== null) return clamp01(1 - place.congest_avg / 3);
  return congestionScore(place.congest_lvl);
}

// ---------------------------------------------------------------- A 연령대 소비

/** 출생연도 → "10"~"60". 소비 비율 데이터가 60대까지라 그 이상은 "60", 10대 미만은 "10"으로 묶는다. */
export function ageBandOf(birthYear: number, nowYear: number): string {
  const age = nowYear - birthYear;
  const band = Math.min(60, Math.max(10, Math.floor(age / 10) * 10));
  return String(band);
}

// ---------------------------------------------------------------- P 취향·기분·목적

function share(cats: CommerceCategory[] | null, match: (c: CommerceCategory) => boolean): number | null {
  if (!cats || cats.length === 0) return null;
  const total = cats.reduce((a, c) => a + (c.cnt ?? 0), 0);
  if (total <= 0) return null;
  return cats.filter(match).reduce((a, c) => a + (c.cnt ?? 0), 0) / total;
}

const has = (v: string | undefined, word: string) => (v ?? "").includes(word);
const UNKNOWN_AFFINITY = 0.3;

/**
 * 취향 항목(INTERESTS)이 이 장소와 얼마나 맞는지 0~1. 장소 분류·수동 태그와 업종별 결제 건수 비중으로 어림한다.
 * 태그가 아직 적어 대부분 결제 비중에서 나오며, 근거가 없으면 낮은 기본값을 쓴다.
 */
export function affinity(interest: string, place: PlaceInfo): number {
  const tagged = (word: string) => place.tags.some((t) => t.includes(word));
  const cats = place.cmrcl_by_category;
  const fromShare = (match: (c: CommerceCategory) => boolean, full: number) => {
    const s = share(cats, match);
    return s === null ? UNKNOWN_AFFINITY : clamp01(s / full);
  };
  switch (interest) {
    case "공원·산책":
      return place.category === "공원" || tagged("공원") ? 1 : 0.2;
    case "전시·미술관":
    case "서점·도서관":
      return place.category === "고궁·문화유산" || tagged("전시") || tagged("문화") ? 0.9 : 0.25;
    case "야경":
      return tagged("야경") ? 1 : 0.3;
    case "카페":
      return fromShare((c) => has(c.mid, "커피"), 0.2);
    case "맛집":
      return fromShare((c) => has(c.lrg, "음식"), 0.5);
    case "쇼핑":
      // 서울시 상권의 '유통'은 대부분 편의점·할인점/슈퍼마켓이고, '패션·뷰티'의 미용서비스도 쇼핑과 다르다.
      // 의복·패션잡화·화장품과 백화점·쇼핑 업종만 본다(2027-01-02 place_commerce_24h 분석).
      return fromShare(
        (c) =>
          (has(c.lrg, "패션") && !has(c.mid, "미용")) ||
          has(c.lrg, "쇼핑") ||
          (has(c.lrg, "유통") && !has(c.mid, "편의점") && !has(c.mid, "할인점") && !has(c.mid, "슈퍼")),
        0.05,
      );
    case "영화·공연":
    case "액티비티":
    case "체험·공방":
      return fromShare((c) => has(c.lrg, "여가") || has(c.lrg, "오락"), 0.12);
    default:
      return UNKNOWN_AFFINITY;
  }
}

/** 오늘의 기분과 장소의 어울림 0~1. */
export function moodScore(mood: string, place: PlaceInfo): number {
  const congest = placeCongestion(place) ?? 0.5;
  switch (mood) {
    case "calm":
      return clamp01(0.6 * congest + 0.4 * (place.category === "공원" || place.category === "고궁·문화유산" ? 1 : 0.3));
    case "lively":
      return clamp01(0.5 * (1 - congest) + 0.5 * (place.category === "발달상권" || place.category === "관광특구" ? 1 : 0.3));
    case "food":
      return affinity("맛집", place);
    default:
      return 0.5; // 새로운 경험: 행사 데이터가 붙기 전까지는 중립
  }
}

/**
 * 모임 목적 → 그 목적에 맞는 장소 성격(취향 목록의 항목). 목적마다 가장 잘 맞는 항목의 어울림을 쓴다.
 * 키는 outings.ts 의 PURPOSES 와 같아야 한다.
 */
export const PURPOSE_INTERESTS: Record<string, readonly string[]> = {
  meal: ["맛집"],
  cafe: ["카페"],
  walk: ["공원·산책"],
  culture: ["전시·미술관", "서점·도서관"],
  show: ["영화·공연"],
  activity: ["액티비티", "체험·공방"],
  shopping: ["쇼핑"],
};

/** 추천 결과 설명에 쓰는 목적 이름. outings.ts 의 PURPOSES 라벨과 같아야 한다. */
export const PURPOSE_LABEL: Record<string, string> = {
  meal: "식사·술",
  cafe: "카페",
  walk: "산책·힐링",
  culture: "전시·문화",
  show: "영화·공연",
  activity: "액티비티·체험",
  shopping: "쇼핑",
};

/**
 * 식사·카페는 어느 지역을 갈지보다 일정 안에서 어느 가게를 고를지에 가깝다(주변 식당·카페 검색이 맡는다).
 * 그래서 지역 점수에는 약하게만 반영한다: 점수 = SLOT_FLOOR + (1 − SLOT_FLOOR) × 어울림.
 */
const SLOT_PURPOSES: readonly string[] = ["meal", "cafe"];
const SLOT_FLOOR = 0.6;

/** 고른 목적이 없을 때('골고루') 쓰는 기준: 먹을 곳과 즐길 곳이 모두 있는 곳이 낫다. */
const GENERAL_INTERESTS = ["맛집", "액티비티", "공원·산책", "전시·미술관"] as const;

/** 취향 점수 P 에서 목적이 차지하는 비율(나머지는 취향 75% · 기분 25%). */
export const PURPOSE_SHARE = 0.35;

/** 목적 하나와 장소의 어울림 0~1(식사·카페 완화 전). */
export function purposeFit(purpose: string, place: PlaceInfo): number {
  const base = Math.max(...(PURPOSE_INTERESTS[purpose] ?? []).map((i) => affinity(i, place)), 0);
  const kind = PURPOSE_EVENT[purpose];
  const n = kind ? place.events?.[kind] : undefined;
  // 그날 열리는 행사가 있으면 그것이 가장 직접적인 근거다. 행사 정보가 없으면 상권·분류 어림만 쓴다.
  if (n === undefined) return base;
  const fromEvents = Math.min(1, n / EVENT_FULL);
  // 공연은 상권 어림(여가·오락 업종)이 공연과 무관하므로 행사만 본다. 전시·체험은 상권·분류 어림도 함께 본다.
  return kind === "show" ? fromEvents : Math.max(base, fromEvents);
}

/** 목적과 장소의 어울림 0~1. 여러 목적을 골랐으면 목적별 점수의 평균이다. */
export function purposeScore(purposes: readonly string[], place: PlaceInfo): number {
  const known = purposes.filter((p) => PURPOSE_INTERESTS[p]);
  if (known.length === 0) return mean(GENERAL_INTERESTS.map((i) => affinity(i, place)));
  return mean(
    known.map((p) => {
      const fit = purposeFit(p, place);
      return SLOT_PURPOSES.includes(p) ? SLOT_FLOOR + (1 - SLOT_FLOOR) * fit : fit;
    }),
  );
}

/** 행사가 근거가 되는 목적. */
export const PURPOSE_EVENT: Partial<Record<string, EventKind>> = { show: "show", culture: "culture", activity: "activity" };
/**
 * 행사 분류(events.category 의 값)를 목적에 쓰는 세 분류로 묶는다. 어디에도 안 맞으면 null(예: 기타, 일반 축제).
 * 공연: 콘서트·클래식·뮤지컬·연극·국악·무용·영화. 전시·문화: 전시/미술, 문화·전통 축제. 체험: 교육/체험, 관광·체육·자연 축제.
 */
export function eventKindOf(category: string | null | undefined): EventKind | null {
  const c = (category ?? "").trim();
  if (!c) return null;
  if (/^(콘서트|클래식|뮤지컬|오페라|연극|국악|무용|영화)/.test(c)) return "show";
  if (c.startsWith("전시")) return "culture";
  if (c.startsWith("교육") || c.startsWith("체험")) return "activity";
  if (c.startsWith("축제-")) return /관광|체육|자연|경관/.test(c) ? "activity" : "culture";
  return null;
}

/**
 * 추천 카드에 보여 줄 행사의 분류. 목적에 맞는 분류만 보여 준다: 전시·문화를 골랐으면 전시 행사, 영화·공연이면 공연,
 * 액티비티·체험이면 체험 행사. 식사·술, 카페, 산책, 쇼핑만 골랐다면 행사가 엉뚱해 보이므로 빈 집합(보이지 않음).
 * 목적을 비웠으면('골고루') 분류를 가리지 않아 null 을 돌려준다.
 */
export function eventKindsFor(purposes: readonly string[]): ReadonlySet<EventKind> | null {
  const known = purposes.filter((p) => PURPOSE_INTERESTS[p]);
  if (known.length === 0) return null;
  const kinds = new Set<EventKind>();
  for (const p of known) {
    const k = PURPOSE_EVENT[p];
    if (k) kinds.add(k);
  }
  return kinds;
}

/** 그날 이 수 이상의 행사가 있으면 목적에 완전히 맞는 곳으로 본다. */
export const EVENT_FULL = 3;

/** 한 사람의 취향 점수: 좋아하는 것이 맞을수록 높고, 피하고 싶은 것이 강하게 맞으면 깎는다. */
function personPreference(p: Person, place: PlaceInfo): number {
  const likes = p.likes.length ? mean(p.likes.map((i) => affinity(i, place))) : 0.5;
  const dislikes = p.dislikes.length ? mean(p.dislikes.map((i) => affinity(i, place))) : 0;
  return clamp01(likes - 0.5 * dislikes);
}

/** 한 명이라도 피하고 싶은 것이 이 장소의 뚜렷한 특징이면 후보에서 뺀다. */
export const DISLIKE_VETO = 0.7;

/**
 * 분류·태그로 정해져 장소의 뚜렷한 특징이 되는 취향 항목. 이 항목만 싫어요로 후보에서 뺀다.
 * 카페·맛집·쇼핑·영화·공연·액티비티·체험은 결제 비중으로 어림하는데, 나누는 기준(0.05~0.5)이 작아 번화가는 대부분 1.0 이 된다.
 * 2026-12-21 '쇼핑 싫어요' 하나가 118곳 중 61곳(홍대·합정·성수 등 번화가)을 후보에서 지워 맛집 모임 추천에서 홍대가 사라졌다.
 * 그런 항목은 후보에서 빼지 않고 취향 점수(personPreference)에서만 깎는다.
 */
export const VETO_INTERESTS: readonly string[] = ["공원·산책", "전시·미술관", "서점·도서관", "야경"];

export function vetoedBy(people: Person[], place: PlaceInfo): Person | null {
  return people.find((p) => p.dislikes.some((i) => VETO_INTERESTS.includes(i) && affinity(i, place) >= DISLIKE_VETO)) ?? null;
}

// ---------------------------------------------------------------- W 날씨

export function isOutdoor(place: PlaceInfo): boolean {
  return place.category === "공원" || place.category === "고궁·문화유산" || place.tags.some((t) => t.includes("야외"));
}

/** 비·눈·기상특보·미세먼지 나쁨이면 야외 장소를 제외한다. 거친 예보(weather_soft·air_soft)는 각 항목의 제외만 건너뛴다. */
export function weatherBlocked(place: PlaceInfo): string | null {
  if (!isOutdoor(place)) return null;
  const type = place.precpt_type;
  if (!place.weather_soft && ((type && type !== "없음") || (place.precipitation ?? 0) > 0)) return "비·눈이 와요";
  if (place.weather_alerts && place.weather_alerts.length > 0) return "기상특보가 있어요";
  if (!place.air_soft && ((place.pm10 ?? 0) > 80 || (place.pm25 ?? 0) > 35 || /나쁨/.test(place.air_idx ?? ""))) return "미세먼지가 나빠요";
  return null;
}

export function weatherScore(place: PlaceInfo): number {
  if (!isOutdoor(place)) return 0.8; // 실내 중심은 날씨 영향이 적다
  if (place.weather_soft && place.precpt_type && place.precpt_type !== "없음") return 0.2;
  const base =
    place.temp === null
      ? 0.7
      : clamp01(1 - (place.temp < 12 ? 12 - place.temp : place.temp > 26 ? place.temp - 26 : 0) / 15);
  if (place.air_soft && place.air_idx === "높음") return Math.min(base, 0.35);
  return base;
}

// ---------------------------------------------------------------- B 예산

/** 예산대별 1인 상한(원). profile.ts 의 BUDGET_BANDS 와 같은 구간이다. */
export const BUDGET_CAP: Record<number, number> = { 1: 20000, 2: 40000, 3: 70000, 4: 100000, 5: 200000 };

/** 이 예산대 이하면 예산이 빠듯하다고 보고 예산 비중을 높인다(4만원 이하). */
export const BUDGET_TIGHT_BAND = 2;
/** 이 예산대 이상이면 예산이 넉넉하다고 보고 예산 비중을 낮춘다(7~10만원 이상). */
export const BUDGET_LOOSE_BAND = 4;

/** 결제 건수가 이보다 적으면 평균 금액을 믿지 않는다(5건짜리 표본이 7천원 장소를 만든 적이 있다). */
export const MIN_PAY_CNT = 20;
/** 상한을 넘은 만큼 감점하는 기울기. 상한의 1/OVER_SLOPE 만큼 넘으면 0점이다. */
const OVER_SLOPE = 3;

/** 결제 1건당 평균 금액(원). 결제 정보가 없거나 표본이 적으면 null. */
export function ticketOf(place: PlaceInfo): number | null {
  const { pay_cnt, pay_amt_min, pay_amt_max } = place;
  if (!pay_cnt || pay_cnt < MIN_PAY_CNT || pay_amt_min === null || pay_amt_max === null) return null;
  return (pay_amt_min + pay_amt_max) / 2 / pay_cnt;
}

export function budgetScore(place: PlaceInfo, band: number): number | null {
  const ticket = ticketOf(place);
  const cap = BUDGET_CAP[band];
  if (ticket === null || !cap) return null;
  return ticket <= cap ? 1 : clamp01(1 - (OVER_SLOPE * (ticket - cap)) / cap);
}

/** 상한을 넘은 비율에 곱하는 총점 감점 기울기와 최대 감점. 약하게 둔다: 알파테스트 P02 의 "초과"는 최신 스냅샷 1건의 노이즈(누적 단가로는 초과 아님)였다(2026-12-08 결제 피처 분석). */
const OVER_PENALTY_SLOPE = 0.2;
const OVER_PENALTY_MAX = 0.1;

/** 예산을 넘는 곳의 총점에서 빼는 값(0~0.1). 넘지 않거나 정보가 없으면 0. */
export function overBudgetPenalty(place: PlaceInfo, band: number): number {
  const ticket = ticketOf(place);
  const cap = BUDGET_CAP[band];
  if (ticket === null || !cap || ticket <= cap) return 0;
  return Math.min(OVER_PENALTY_MAX, ((ticket - cap) / cap) * OVER_PENALTY_SLOPE);
}

// ---------------------------------------------------------------- 조건에 따른 가중치 조정

const sumOf = (w: Weights) => (Object.values(w) as number[]).reduce((a, b) => a + b, 0);

/**
 * 그룹 유형별 기본 가중치에, 이번에 선택된 조건에 따라 항목별 배수를 곱하고 합이 1 이 되게 다시 맞춘다.
 * 조건이 모두 평범하면 기본값 그대로다. 이유 문장은 개인을 가리키지 않는다(결과는 그룹원 모두와 공유 링크로 보인다).
 *   이동 D   이동 허용도가 '적게'나 '보통'인 사람이 있으면 ×2 ('보통'은 거의 모든 일정이라 화면 안내는 하지 않는다)
 *   예산 B   예산대 2 이하(4만원 이하)면 ×2, 5 이상(8~12만원 이상)이면 ×0.5
 *   취향 P   아무도 취향을 고르지 않았으면 ×0.5, 한 명당 평균 4개 이상 골랐으면 ×2
 *   혼잡 C   '한적하게'를 고른 사람이 있으면 ×2, 모두 '활기차게'면 ×0.5
 * 일부러 조정하지 않는 항목: 날씨 W 는 점수 차이가 거의 없어(실내 0.8 고정) 비중을 바꿔도 순위가 안 바뀌고,
 * 연령대 A 는 이미 순위에 가장 큰 영향을 주며 연령대가 다양할수록 어느 쪽이 좋다는 근거가 없다.
 * '모두 이동 상관없음'도 이동 점수가 모두 1 이라 비중이 의미 없어 조정하지 않는다.
 * 2026-12-07 실데이터(121곳)로 시험해 정한 시작값이며 사용자 테스트 뒤에 조정한다.
 */
export function adjustWeights(input: Pick<EngineInput, "groupType" | "budgetBand" | "people">): {
  weights: Weights;
  adjustments: WeightAdjustment[];
} {
  const { groupType, budgetBand, people } = input;
  // reason 이 null 인 조정은 비중만 바꾸고 화면 안내에는 넣지 않는다.
  const factor: Partial<Record<PartKey, { f: number; reason: string | null }>> = {};

  // 허용 시간을 넘긴 곳끼리는 이동 점수 차이가 작아, 기본 비중으로는 가까운 곳이 취향·연령 점수에 밀렸다(2026-12-26 인근 지역 출발 시험).
  if (people.some((p) => p.tolerance === "little")) factor.D = { f: 2, reason: "이동을 적게 하고 싶은 조건이 있어 이동 비중을 높였어요." };
  else if (people.some((p) => p.tolerance === "normal")) factor.D = { f: 2, reason: null };

  if (budgetBand <= BUDGET_TIGHT_BAND) factor.B = { f: 2, reason: "예산 한도가 낮아 예산 비중을 높였어요." };
  else if (budgetBand >= BUDGET_LOOSE_BAND) factor.B = { f: 0.5, reason: "예산이 넉넉해 예산 비중을 낮췄어요." };

  const picked = people.map((p) => p.likes.length + p.dislikes.length);
  if (people.length > 0 && picked.every((n) => n === 0)) factor.P = { f: 0.5, reason: "고른 취향이 없어 취향 비중을 낮췄어요." };
  else if (people.length > 0 && mean(picked) >= 4) factor.P = { f: 2, reason: "취향을 자세히 골라 취향 비중을 높였어요." };

  if (people.some((p) => p.mood === "calm")) factor.C = { f: 2, reason: "한적한 곳을 원하는 조건이 있어 혼잡도 비중을 높였어요." };
  else if (people.length > 0 && people.every((p) => p.mood === "lively")) factor.C = { f: 0.5, reason: "모두 활기찬 곳을 원해 혼잡도 비중을 낮췄어요." };

  const base = WEIGHTS[groupType];
  const scaled = { ...base };
  for (const k of Object.keys(factor) as PartKey[]) scaled[k] = base[k] * (factor[k]?.f ?? 1);
  const total = sumOf(scaled);
  const weights = { ...scaled };
  for (const k of Object.keys(weights) as PartKey[]) weights[k] = Math.round((scaled[k] / total) * 1000) / 1000;

  const adjustments = (Object.keys(factor) as PartKey[]).flatMap((part) => {
    const { f, reason } = factor[part]!;
    return reason === null ? [] : [{ part, factor: f, reason }];
  });
  return { weights, adjustments };
}

// ---------------------------------------------------------------- 점수 계산

type RawParts = { C: number | null; A: number | null; P: number; W: number; B: number | null };

function minMax(values: (number | null)[]): (v: number | null) => number | null {
  const nums = values.filter((v): v is number => v !== null);
  if (nums.length === 0) return () => null;
  const lo = Math.min(...nums);
  const hi = Math.max(...nums);
  return (v) => (v === null ? null : hi === lo ? 0.5 : (v - lo) / (hi - lo));
}

export function scorePlaces(input: EngineInput): EngineResult {
  const { people, groupType, budgetBand, purposes } = input;
  const share = input.purposeShare ?? PURPOSE_SHARE;
  const { weights, adjustments } = input.weightsOverride
    ? { weights: input.weightsOverride, adjustments: [] }
    : adjustWeights({ groupType, budgetBand, people });
  const excluded = { weather: 0, dislike: 0, travel: 0 };

  // 1) 필터: 날씨, 비선호, (이동 정보가 있으면) '적게 움직임' 허용 시간 초과
  const candidates: PlaceInfo[] = [];
  const fits = new Map<number, TravelFit[]>();
  const maxMinutes = new Map<number, number>();
  for (const place of input.places) {
    if (input.useWeather !== false && weatherBlocked(place)) {
      excluded.weather++;
      continue;
    }
    if (vetoedBy(people, place)) {
      excluded.dislike++;
      continue;
    }
    const row = input.travel?.[place.id];
    if (row) {
      // 시간을 아는 사람의 '적게' 제한은 다른 사람의 조회가 실패했어도 적용한다.
      const minutes = people.map((p) => row[p.id]);
      const f = people.map((p, i) => (typeof minutes[i] === "number" ? travelFit(minutes[i] as number, p.tolerance) : null));
      if (f.some((x) => x?.excluded)) {
        excluded.travel++;
        continue;
      }
      if (minutes.every((m): m is number => typeof m === "number")) {
        fits.set(place.id, f as TravelFit[]);
        maxMinutes.set(place.id, Math.max(...(minutes as number[])));
      }
    }
    candidates.push(place);
  }

  // 이동 항목은 모든 후보에 이동 정보가 있을 때만 쓴다. 일부만 있으면 비교가 공정하지 않아 뺀다.
  const useD = candidates.length > 0 && candidates.every((p) => fits.has(p.id));

  // 2) 항목별 원점수
  const raw = new Map<number, RawParts>();
  for (const place of candidates) {
    const ageRates = people.map((p) => place.cmrcl_age_rate?.[p.age_band] ?? null);
    const A = ageRates.every((r) => r !== null) ? mean(ageRates as number[]) : null;
    const prefs = mean(people.map((p) => personPreference(p, place)));
    const moods = mean(people.map((p) => moodScore(p.mood, place)));
    raw.set(place.id, {
      C: placeCongestion(place),
      A,
      P: clamp01((1 - share) * (0.75 * prefs + 0.25 * moods) + share * purposeScore(purposes, place)),
      W: weatherScore(place),
      B: budgetScore(place, budgetBand),
    });
  }
  const normA = minMax(candidates.map((p) => raw.get(p.id)!.A));

  // 3) 가중합. 근거 없는 항목(혼잡도·연령대·예산 정보 없음)은 중립 0.5 로 두고 그렇다고 알린다.
  // 혼잡도는 어느 후보에도 근거(누적 관측)가 없으면 항목째 뺀다. 일부에만 없으면 그 장소만 중립으로 둔다.
  const useC = candidates.some((p) => raw.get(p.id)!.C !== null);
  const useW = input.useWeather !== false;
  const used: PartKey[] = (["C", "A", "P", "W", "B"] as PartKey[])
    .filter((k) => (k !== "C" || useC) && (k !== "W" || useW))
    .concat(useD ? ["D"] : []);
  const wsum = used.reduce((a, k) => a + weights[k], 0);

  const ranked = candidates.map((place): Scored => {
    const r = raw.get(place.id)!;
    const parts: Partial<Record<PartKey, number>> = {
      A: normA(r.A) ?? 0.5,
      P: r.P,
      B: r.B ?? 0.5,
    };
    if (useW) parts.W = r.W;
    if (useC) parts.C = r.C ?? 0.5;
    if (useD) parts.D = travelScore(fits.get(place.id)!);
    const score = Math.max(0, used.reduce((a, k) => a + weights[k] * (parts[k] ?? 0), 0) / wsum - overBudgetPenalty(place, budgetBand));
    for (const k of Object.keys(parts) as PartKey[]) parts[k] = round2(parts[k] as number);
    return {
      place_id: place.id,
      name: place.name,
      category: place.category,
      score: round2(score),
      parts,
      reasons: explain(place, r, parts, weights, used, maxMinutes.get(place.id) ?? null, budgetBand, people.length, purposes, input.congestNote),
      congest_lvl: place.congest_lvl,
      max_minutes: maxMinutes.get(place.id) ?? null,
    };
  });

  ranked.sort((a, b) => b.score - a.score || a.place_id - b.place_id);
  const byId = new Map(candidates.map((p) => [p.id, p]));
  // 점수에 쓰지 않은 항목(혼잡도 관측이 없거나 날씨·이동을 뺀 경우)의 비중 조정은 알리지 않는다. 쓰지도 않은 항목의 비중을 높였다고 말하면 사실이 아니다.
  return { ranked: coverPurposes(ranked, purposes, byId), weights, adjustments: adjustments.filter((a) => used.includes(a.part)), used, excluded };
}

/** 이 이상 맞으면 그 목적에 맞는 곳(대표 장소)으로 본다. */
export const COVER_FIT = 0.6;
/** 대표 장소를 끌어올릴 때 1위와의 점수 차이 한도. 이보다 못한 곳을 억지로 올리지 않는다. */
export const COVER_MAX_GAP = 0.2;
const COVER_SLOTS = 3;

/**
 * 지역을 정하는 목적(식사·카페 제외)을 고른 경우, 상위 3곳 안에 각 목적에 맞는 곳이 하나씩은 들도록 순서를 조정한다.
 * 목적 비중만 올려서는 연령·이동·혼잡 점수에 묻혀 순위가 바뀌지 않았기 때문이다(2026-12-08 페르소나 검증).
 * 이미 충족한 목적은 건드리지 않고, 없으면 점수 차이가 한도 안인 가장 높은 대표 장소를 상위로 올린다.
 */
export function coverPurposes(ranked: Scored[], purposes: readonly string[], places: Map<number, PlaceInfo>): Scored[] {
  const wanted = purposes.filter((p) => PURPOSE_INTERESTS[p] && !SLOT_PURPOSES.includes(p));
  if (wanted.length === 0 || ranked.length <= COVER_SLOTS) return ranked;
  const fits = (r: Scored, p: string) => {
    const place = places.get(r.place_id);
    return place ? purposeFit(p, place) >= COVER_FIT : false;
  };
  const floor = ranked[0].score - COVER_MAX_GAP;
  let top = ranked.slice(0, COVER_SLOTS);
  for (const p of wanted) {
    if (top.some((r) => fits(r, p))) continue;
    const pick = ranked.slice(COVER_SLOTS).find((r) => r.score >= floor && fits(r, p));
    if (!pick) continue;
    // 다른 목적의 유일한 대표는 빼지 않고, 남은 것 중 가장 점수가 낮은 곳을 대체한다.
    const removable = top
      .filter((r) => !wanted.some((q) => q !== p && fits(r, q) && top.filter((o) => fits(o, q)).length === 1))
      .sort((a, b) => a.score - b.score)[0];
    if (!removable) continue;
    top = top.map((r) => (r === removable ? pick : r));
  }
  const inTop = new Set(top.map((r) => r.place_id));
  return [...top.sort((a, b) => b.score - a.score || a.place_id - b.place_id), ...ranked.filter((r) => !inTop.has(r.place_id))];
}

/**
 * 이동시간을 구할 후보 장소: 점수 상위 k곳. API 호출 수를 줄이려는 1차 선별이다.
 * input.travel 에 직선거리로 어림한 시간(estimateMinutes)을 넣으면 너무 먼 곳이 미리 빠지고 이동 점수도 반영돼,
 * 정작 이동 조건 때문에 최종 후보가 3곳보다 적게 남는 일이 줄어든다.
 */
/** '적게'인 사람의 이동시간을 모르는 곳. 제한을 넘는지 확인하지 못한 곳이다. */
export function travelUnchecked(people: readonly Person[], travel: TravelMatrix, placeId: number): boolean {
  return people.some((p) => p.tolerance === "little" && typeof travel[placeId]?.[p.id] !== "number");
}

/**
 * 경로 조회가 일부 실패했을 때: '적게' 조건을 확인한 곳만으로 먼저 점수를 낸다(3곳보다 적어도 그대로 쓴다).
 * 확인한 곳이 하나도 없으면(경로 서비스 장애 등) 전부로 낸다. 그러지 않으면 '적게'가 있는 모임은 결과가 비게 된다.
 */
export function scoreCheckedFirst(input: EngineInput & { travel: TravelMatrix }): EngineResult {
  const checked = input.places.filter((p) => !travelUnchecked(input.people, input.travel, p.id));
  if (checked.length > 0 && checked.length < input.places.length) {
    const result = scorePlaces({ ...input, places: checked });
    if (result.ranked.length > 0) return result;
  }
  return scorePlaces(input);
}

/**
 * 순위 목록에서 k 곳을 고르되, 이미 고른 곳과 영역이 거의 겹치는 곳(overlaps)은 건너뛴다(점수 순서는 유지).
 * 광화문·덕수궁과 광화문광장처럼 한 곳이 다른 곳을 통째로 품은 경우가 대상이다(겹침 목록은 place-overlaps.ts).
 * 건너뛰고 나서 k 곳이 안 되면 건너뛴 곳을 점수 순으로 채워 항상 k 곳(후보가 있으면)을 돌려준다.
 */
export function spreadTop<T extends { place_id: number }>(
  ranked: T[],
  overlaps: (a: number, b: number) => boolean,
  k: number,
): T[] {
  const picked: T[] = [];
  const skipped: T[] = [];
  for (const r of ranked) {
    if (picked.length >= k) break;
    const duplicate = picked.some((q) => overlaps(r.place_id, q.place_id));
    (duplicate ? skipped : picked).push(r);
  }
  for (const r of skipped) {
    if (picked.length >= k) break;
    picked.push(r);
  }
  return picked.sort((a, b) => ranked.indexOf(a) - ranked.indexOf(b));
}

/**
 * 실제 이동시간을 조회할 후보 k곳. 점수 상위로 고르되, nearSlots 만큼은 남겨 가까운 곳(어림 시간의 합이 짧은 순)으로 채운다.
 * 점수만으로 고르면 서울 외곽·인근에서 출발할 때 가까운 곳이 조회 대상에서 빠진다.
 * 가까운 곳도 점수 계산을 통과한 곳(날씨·비선호·'적게' 제외 뒤)에서만 고른다. '상관없음'인 사람의 시간은 보지 않는다.
 */
export function shortlist(input: EngineInput, k: number, nearSlots = 0): PlaceInfo[] {
  const { ranked } = scorePlaces(input);
  const byId = new Map(input.places.map((p) => [p.id, p]));
  const order = ranked.map((r) => r.place_id);
  const carers = input.people.filter((p) => p.tolerance !== "any");
  const total = (id: number): number | null => {
    let sum = 0;
    for (const p of carers) {
      const minutes = input.travel?.[id]?.[p.id];
      if (typeof minutes !== "number") return null;
      sum += minutes;
    }
    return sum;
  };
  const nearest =
    nearSlots > 0 && carers.length > 0
      ? order.flatMap((id) => { const t = total(id); return t === null ? [] : [{ id, t }]; }).sort((a, b) => a.t - b.t)
      : [];
  const picked = new Set(order.slice(0, nearest.length > 0 ? Math.max(0, k - nearSlots) : k));
  for (const id of [...nearest.map((n) => n.id), ...order]) {
    if (picked.size >= k) break;
    picked.add(id);
  }
  return [...picked].map((id) => byId.get(id)!);
}

// ---------------------------------------------------------------- 추천 근거

function explain(
  place: PlaceInfo,
  raw: RawParts,
  parts: Partial<Record<PartKey, number>>,
  weights: Weights,
  used: PartKey[],
  maxMinutes: number | null,
  budgetBand: number,
  headcount: number,
  purposes: readonly string[],
  congestNote?: string,
): string[] {
  const matched = purposes
    .filter((p) => PURPOSE_INTERESTS[p] && !SLOT_PURPOSES.includes(p) && purposeFit(p, place) >= COVER_FIT)
    .map((p) => PURPOSE_LABEL[p]);
  // 서울시 혼잡 단계 중 받침 없이 끝나는 것은 '여유'뿐이다.
  const copula = place.congest_lvl === "여유" ? "예요" : "이에요";
  const lines: Record<PartKey, string | null> = {
    C:
      raw.C === null
        ? null
        : place.congest_days
          ? `${congestNote ?? "평소"} 혼잡도는 ‘${place.congest_lvl}’${copula} (같은 요일 ${place.congest_days}일 관측).`
          : `현재 혼잡도는 ‘${place.congest_lvl}’${copula}.`,
    A: raw.A === null ? null : "참여자 연령대의 소비 비중이 높은 곳이에요.",
    P: matched.length > 0 ? `고른 목적(${matched.join("·")})에 잘 맞는 곳이에요.` : "취향과 오늘의 기분에 잘 맞아요.",
    D: maxMinutes === null ? null : headcount > 1 ? `가장 오래 걸리는 사람도 약 ${maxMinutes}분이에요.` : `이동은 약 ${maxMinutes}분이에요.`,
    // 기온 자료가 없으면 날씨가 괜찮다고 말하지 않는다.
    W: !isOutdoor(place) ? "실내 중심이라 날씨 영향이 적어요." : place.temp === null ? null : "야외 장소인데 날씨가 괜찮아요.",
    // 상한을 조금 넘어도 예산 점수는 높을 수 있다. "안에 있어요"는 실제로 넘지 않을 때(점수 1)만 말한다.
    B: raw.B === 1 ? `결제 1건당 평균 금액이 예산(${BUDGET_CAP[budgetBand].toLocaleString("ko-KR")}원 이하) 안에 있어요.` : null,
  };
  // 점수가 높은(0.6 이상) 항목만, 기여가 큰(가중치 × 점수) 순으로 최대 3개
  return used
    .filter((k) => (parts[k] ?? 0) >= 0.6)
    .map((k) => ({ k, gain: weights[k] * (parts[k] ?? 0) }))
    .sort((a, b) => b.gain - a.gain)
    .map(({ k }) => lines[k])
    .filter((l): l is string => l !== null)
    .slice(0, 3);
}
