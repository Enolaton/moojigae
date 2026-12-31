// 일정 시각 → 혼잡도·날씨를 볼 시간 구간. Next 의존성이 없는 순수 함수다.
// 시각은 정시(시) 단위: 시작 0~23, 종료 1~24(24 = 자정).

/** 시각을 정하지 않았을 때 보는 낮 시간대(10~20시 = 10, 11, … 19시 칸). */
export const DEFAULT_START_HOUR = 10;
export const DEFAULT_END_HOUR = 20;
/** 시작·종료 중 하나만 정했을 때 보는 길이(시간). */
export const OPEN_SPAN_HOURS = 3;

export type WindowBasis = "range" | "start" | "end" | "default";

export interface HourWindow {
  /** 볼 시(0~23) 칸들. 오름차순, 중복 없음. */
  hours: number[];
  basis: WindowBasis;
}

/** 하루(0~23시) 안으로 잘라 시 칸 목록을 만든다. 시작 포함, 끝 미포함. */
function span(from: number, to: number): number[] {
  const out: number[] = [];
  for (let h = Math.max(0, from); h < Math.min(24, to); h++) out.push(h);
  return out;
}

/**
 * 일정의 시작·종료 시각(null = 미정)으로 혼잡도를 볼 시 칸을 정한다.
 *  - 둘 다 있음: 시작 ~ 종료 구간
 *  - 시작만:     시작부터 3시간
 *  - 종료만:     종료 직전 3시간
 *  - 둘 다 없음: 10~20시 낮 시간대
 */
export function hourWindow(startHour: number | null, endHour: number | null): HourWindow {
  if (startHour !== null && endHour !== null) return { hours: span(startHour, endHour), basis: "range" };
  if (startHour !== null) return { hours: span(startHour, startHour + OPEN_SPAN_HOURS), basis: "start" };
  if (endHour !== null) return { hours: span(endHour - OPEN_SPAN_HOURS, endHour), basis: "end" };
  return { hours: span(DEFAULT_START_HOUR, DEFAULT_END_HOUR), basis: "default" };
}

/** 화면에 보일 구간 설명. 시각을 정하지 않은 경우에는 '시각 미정'임을 분명히 한다. */
export function windowLabel(startHour: number | null, endHour: number | null): string {
  const h = (n: number) => `${n}시`;
  if (startHour !== null && endHour !== null) return `${h(startHour)}~${h(endHour)}`;
  if (startHour !== null) return `${h(startHour)}부터`;
  if (endHour !== null) return `${h(endHour)}까지`;
  return "시각 미정";
}

/**
 * 시각 폼 값 검증. 빈 문자열 = 미정.
 * today: 선택한 날짜가 오늘(한국)인지, nowHour: 지금 한국 시각의 '시'(0~23).
 * 오늘이면 지금 '시'보다 큰 시각만 받는다(DB 함수와 같다).
 */
export function parseHours(
  startText: string,
  endText: string,
  isToday: boolean,
  nowHour: number,
): { ok: true; start: number | null; end: number | null } | { ok: false; errors: { start_hour?: string; end_hour?: string } } {
  const errors: { start_hour?: string; end_hour?: string } = {};
  const num = (t: string) => (/^\d{1,2}$/.test(t) ? Number(t) : Number.NaN);

  const start = startText === "" ? null : num(startText);
  const end = endText === "" ? null : num(endText);

  if (start !== null && !(start >= 0 && start <= 23)) errors.start_hour = "시작 시각이 올바르지 않아요.";
  if (end !== null && !(end >= 1 && end <= 24)) errors.end_hour = "종료 시각이 올바르지 않아요.";

  if (!errors.start_hour && !errors.end_hour) {
    if (start !== null && end !== null && end <= start) errors.end_hour = "종료 시각은 시작 시각보다 늦어야 해요.";
    if (isToday) {
      if (start !== null && start <= nowHour) errors.start_hour = "오늘은 지금 이후 시각만 고를 수 있어요.";
      if (end !== null && end <= nowHour && !errors.end_hour) errors.end_hour = "오늘은 지금 이후 시각만 고를 수 있어요.";
    }
  }

  if (errors.start_hour || errors.end_hour) return { ok: false, errors };
  return { ok: true, start, end };
}

/** 한국 시각의 '시'(0~23). */
export function nowHourKst(now: Date = new Date()): number {
  return new Date(now.getTime() + 9 * 60 * 60 * 1000).getUTCHours();
}

const hourRange = (from: number, to: number): number[] =>
  Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i);

/**
 * 시각 선택 폼의 시작·종료 선택지와 유효한 시작·종료 시각을 계산한다.
 * 오늘이면 지금 '시'(nowHour) 이후만 고를 수 있고, startHour·endHour가 선택지 범위를 벗어나면 ""(미정)로 정리한다.
 */
export function hourSelectOptions(
  isToday: boolean,
  nowHour: number,
  startHour: string,
  endHour: string = "",
): { startHour: string; endHour: string; startOptions: number[]; endOptions: number[] } {
  const firstHour = isToday ? nowHour + 1 : 0;
  const startOptions = hourRange(firstHour, 23);
  const parsedStart = /^\d{1,2}$/.test(startHour) ? Number(startHour) : Number.NaN;
  const validStart = Number.isInteger(parsedStart) && parsedStart >= firstHour && parsedStart <= 23;
  const effectiveStartHour = validStart ? String(parsedStart) : "";
  const endFrom = Math.max(firstHour, validStart ? parsedStart + 1 : 1, 1);
  const endOptions = hourRange(endFrom, 24);
  const parsedEnd = /^\d{1,2}$/.test(endHour) ? Number(endHour) : Number.NaN;
  const validEnd = Number.isInteger(parsedEnd) && parsedEnd >= endFrom && parsedEnd <= 24;
  const effectiveEndHour = validEnd ? String(parsedEnd) : "";
  return { startHour: effectiveStartHour, endHour: effectiveEndHour, startOptions, endOptions };
}
