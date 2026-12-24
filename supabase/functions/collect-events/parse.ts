// 서울시 문화행사 정보(culturalEventInfo) JSON 응답 → events 행으로 변환한다.
// 출처: 서울 열린데이터광장 「서울시 문화행사 정보」(서울문화포털, 공공누리 제1유형: 출처 표시).
//
// 응답 구조 (2026-12-07 실제 응답으로 확인)
//   { culturalEventInfo: { list_total_count, RESULT: { CODE: "INFO-000" }, row: [...] } }
//   오류·데이터 없음일 때는 { RESULT: { CODE, MESSAGE } } 만 온다.
//   LOT 이 경도, LAT 이 위도다. 날짜는 "2027-02-12 00:00:00.0" 형식이다.
//
// 이 파일은 Deno(Edge Function)와 Node(테스트) 양쪽에서 쓰므로 런타임 전용 API 를 쓰지 않는다.

import type { EventRow } from "../_shared/events.ts";

/** 서울시 API 가 돌려준 오류 코드(INFO-200, ERROR-500 등)나 응답 형식 오류. */
export type { EventRow };

export class EventApiError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(`${code}: ${message}`);
    this.name = "EventApiError";
    this.code = code;
  }
}

export interface RawEvent {
  CODENAME?: string;
  TITLE?: string;
  PLACE?: string;
  USE_TRGT?: string;
  USE_FEE?: string;
  ORG_LINK?: string;
  MAIN_IMG?: string;
  STRTDATE?: string;
  END_DATE?: string;
  LOT?: string;
  LAT?: string;
  IS_FREE?: string;
  HMPG_ADDR?: string;
  PRO_TIME?: string;
  [key: string]: unknown;
}


export interface EventPage {
  total: number;
  rows: RawEvent[];
}

// 서울시 API 의 오류 문구에는 인증키가 든 요청 주소가 섞여 올 수 있다.
// 먼저 자르면 키가 중간에서 끊겨 호출부의 가리기와 일치하지 않으므로, 가린 뒤에 자른다.
const errorText = (v: unknown): string =>
  String(v)
    .replace(/(openapi\.seoul\.go\.kr(?::\d+)?\/)[^/\s"'<]+/gi, "$1***")
    .slice(0, 120);

export function parseEventPage(body: unknown): EventPage {
  const root = (body ?? {}) as Record<string, unknown>;
  const info = root.culturalEventInfo as Record<string, unknown> | undefined;
  if (!info) {
    const r = (root.RESULT ?? {}) as Record<string, unknown>;
    throw new EventApiError(String(r.CODE ?? "FORMAT"), errorText(r.MESSAGE ?? "응답 형식이 달라요"));
  }
  const result = (info.RESULT ?? {}) as Record<string, unknown>;
  if (result.CODE !== "INFO-000") {
    throw new EventApiError(String(result.CODE ?? "FORMAT"), errorText(result.MESSAGE ?? ""));
  }
  const rows = Array.isArray(info.row) ? (info.row as RawEvent[]) : [];
  return { total: Number(info.list_total_count) || 0, rows };
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}/;

const clean = (v: unknown): string | null => {
  if (typeof v !== "string") return null;
  const t = v.replace(/\s+/g, " ").trim();
  return t === "" ? null : t;
};

/** 서울 안팎의 좌표만 받는다. 0 이나 뒤바뀐 값은 버린다. */
function coord(v: unknown, min: number, max: number): number | null {
  const n = typeof v === "string" ? Number.parseFloat(v) : NaN;
  return Number.isFinite(n) && n >= min && n <= max ? n : null;
}

/** 원본 행사 번호(cultcode). 홈페이지 주소에 들어 있고, 없으면 제목·시작일·장소로 대신한다. */
function sourceIdOf(raw: RawEvent, title: string, start: string): string {
  const m = /[?&]cultcode=(\d+)/.exec(String(raw.HMPG_ADDR ?? ""));
  return m ? m[1] : `${title}|${start}|${clean(raw.PLACE) ?? ""}`;
}

/** 형식이 맞지 않는 행(제목 없음, 날짜 오류, 종료일이 시작일보다 앞)은 null. */
export function toEventRow(raw: RawEvent): EventRow | null {
  const title = clean(raw.TITLE);
  const start = String(raw.STRTDATE ?? "").slice(0, 10);
  const end = String(raw.END_DATE ?? "").slice(0, 10);
  if (!title || !DATE_RE.test(start) || !DATE_RE.test(end) || end < start) return null;

  const free = clean(raw.IS_FREE);
  return {
    source: "seoul_culture",
    source_id: sourceIdOf(raw, title, start),
    title,
    category: clean(raw.CODENAME),
    venue: clean(raw.PLACE),
    start_date: start,
    end_date: end,
    time_text: clean(raw.PRO_TIME),
    // 좌표는 서울 안팎(위도 37~38, 경도 126~128)만 믿는다.
    lat: coord(raw.LAT, 37, 38),
    lng: coord(raw.LOT, 126, 128),
    is_free: free === "무료" ? true : free === "유료" ? false : null,
    price_text: clean(raw.USE_FEE),
    target_audience: clean(raw.USE_TRGT),
    url: httpUrl(raw.HMPG_ADDR) ?? httpUrl(raw.ORG_LINK),
    image_url: httpUrl(raw.MAIN_IMG),
  };
}

function httpUrl(v: unknown): string | null {
  const t = clean(v);
  return t && /^https?:\/\//i.test(t) ? t : null;
}
