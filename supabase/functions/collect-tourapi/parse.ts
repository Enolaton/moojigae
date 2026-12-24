// 한국관광공사 TourAPI(국문 관광정보 서비스 KorService2) 행사정보 → events 행으로 변환한다.
// 출처: 한국관광공사. 서비스 화면에 출처를 표기해야 한다.
//
// 응답 구조 (2026-12-07 실제 응답으로 확인)
//   searchFestival2?eventStartDate=YYYYMMDD&lDongRegnCd=11(서울)&numOfRows&pageNo&_type=json
//   { response: { header: { resultCode: "0000" }, body: { items: { item: [ … ] } | "" , totalCount } } }
//   item: contentid, title, addr1, mapx(경도), mapy(위도), eventstartdate, eventenddate, firstimage, tel
//   결과가 없으면 items 가 빈 문자열로 온다. 오류일 때는 resultCode 가 0000 이 아니다.
//
// 이 파일은 Deno(Edge Function)와 Node(테스트) 양쪽에서 쓰므로 런타임 전용 API 를 쓰지 않는다.

import type { EventRow } from "../_shared/events.ts";

export class TourApiError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(`${code}: ${message}`);
    this.name = "TourApiError";
    this.code = code;
  }
}

export type Item = Record<string, unknown>;

export interface Page {
  items: Item[];
  totalCount: number;
}

// 오류 문구에는 인증키가 든 요청 주소가 섞여 올 수 있다. 먼저 자르면 키가 중간에서 끊겨
// 호출부의 가리기와 일치하지 않으므로, 가린 뒤에 자른다.
const errorText = (v: unknown): string =>
  String(v)
    .replace(/(\bservice(?:Key)?=)[^&\s"'<]+/gi, "$1***")
    .slice(0, 120);

/** 응답 JSON 한 페이지를 읽는다. 오류 코드나 형식이 다르면 TourApiError. */
export function parsePage(json: unknown): Page {
  const res = (json as { response?: { header?: { resultCode?: string; resultMsg?: string }; body?: Record<string, unknown> } })?.response;
  const code = res?.header?.resultCode;
  if (code === undefined) throw new TourApiError("FORMAT", "응답 형식이 달라요");
  if (code !== "0000") throw new TourApiError(code, errorText(res?.header?.resultMsg ?? ""));
  const body = res?.body ?? {};
  const items = (body.items as { item?: unknown } | string | undefined);
  const raw = typeof items === "object" && items !== null ? items.item : undefined;
  const list = Array.isArray(raw) ? raw : raw && typeof raw === "object" ? [raw] : [];
  return { items: list as Item[], totalCount: Number(body.totalCount ?? 0) || 0 };
}

const str = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

/** "20261227" → "2026-12-27". 형식이 다르면 null. */
export function isoDate(v: unknown): string | null {
  const m = /^(\d{4})(\d{2})(\d{2})$/.exec(str(v));
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

/** 서울 안팎의 좌표만 받는다. mapx 는 경도, mapy 는 위도. */
export function coordsOf(it: Item): { lat: number; lng: number } | null {
  const lat = Number.parseFloat(str(it.mapy));
  const lng = Number.parseFloat(str(it.mapx));
  return Number.isFinite(lat) && Number.isFinite(lng) && lat >= 37 && lat <= 38 && lng >= 126 && lng <= 128 ? { lat, lng } : null;
}

export const TOUR_VIEW_URL = "https://korean.visitkorea.or.kr/detail/ms_detail.do?cotid=";

/** 한 건 → events 행. 형식이 맞지 않으면 null. */
export function toRow(it: Item): EventRow | null {
  const id = str(it.contentid);
  const title = str(it.title).replace(/\s+/g, " ");
  const start = isoDate(it.eventstartdate);
  const end = isoDate(it.eventenddate);
  if (!id || !title || !start || !end || end < start) return null;
  const c = coordsOf(it);
  const img = str(it.firstimage);
  return {
    source: "tourapi",
    source_id: id,
    title,
    category: "축제",
    venue: str(it.addr1) || null,
    start_date: start,
    end_date: end,
    time_text: null,
    lat: c?.lat ?? null,
    lng: c?.lng ?? null,
    is_free: null,
    price_text: null,
    target_audience: null,
    url: TOUR_VIEW_URL + encodeURIComponent(id),
    image_url: /^https?:\/\//i.test(img) ? img : null,
  };
}
