// KOPIS(공연예술통합전산망) OpenAPI XML 응답 → events 행으로 변환한다.
// 출처: (재)예술경영지원센터 공연예술통합전산망(www.kopis.or.kr). 서비스 화면에 출처를 표기해야 한다.
//
// 응답 구조 (2026-12-07 실제 응답으로 확인)
//   공연 목록   pblprfr?stdate&eddate&cpage&rows(최대 100)&signgucode(서울 11)
//               <dbs><db><mt20id/><prfnm/><prfpdfrom>2027.01.13</prfpdfrom><prfpdto/><fcltynm/><poster/><genrenm/><prfstate/>…
//   공연 상세   pblprfr/{mt20id}  → mt10id(공연장), pcseguidance(가격), dtguidance(공연 시간), prfage(관람 연령)
//   공연장 상세 prfplc/{mt10id}   → la(위도), lo(경도), adres
//   오류일 때는 <db><returncode>06</returncode><errmsg>…</errmsg></db> 만 온다.
//   응답은 단순한 태그 구조라 정규식으로 읽는다(속성이 없고 중첩된 같은 이름 태그를 쓰지 않는 필드만 사용).
//
// 이 파일은 Deno(Edge Function)와 Node(테스트) 양쪽에서 쓰므로 런타임 전용 API 를 쓰지 않는다.

import type { EventRow } from "../_shared/events.ts";

/** KOPIS 가 돌려준 오류 코드나 응답 형식 오류. */
export class KopisError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(`${code}: ${message}`);
    this.name = "KopisError";
    this.code = code;
  }
}

export type Fields = Record<string, string>;

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

function decode(s: string): string {
  return s
    .replace(/<!\[CDATA\[(.*?)\]\]>/gs, "$1")
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
      if (e[0] === "#") {
        const code = e[1].toLowerCase() === "x" ? Number.parseInt(e.slice(2), 16) : Number.parseInt(e.slice(1), 10);
        return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : m;
      }
      return ENTITIES[e.toLowerCase()] ?? m;
    });
}

/** <db>…</db> 한 건에서 값이 있는 단순 태그를 { 태그: 값 } 으로 읽는다. 같은 태그가 반복되면 첫 값을 쓴다. */
function fieldsOf(block: string): Fields {
  const out: Fields = {};
  for (const m of block.matchAll(/<([A-Za-z0-9_]+)>([^<]*)<\/\1>/g)) {
    if (!(m[1] in out)) out[m[1]] = decode(m[2]).trim();
  }
  return out;
}

// 오류 문구에는 인증키가 든 요청 주소가 섞여 올 수 있다. 먼저 자르면 키가 중간에서 끊겨
// 호출부의 가리기와 일치하지 않으므로, 가린 뒤에 자른다.
const errorText = (v: unknown): string =>
  String(v)
    .replace(/(\bservice(?:Key)?=)[^&\s"'<]+/gi, "$1***")
    .slice(0, 120);

/** 응답 전체에서 <db> 블록을 모두 읽는다. 오류 응답이면 KopisError. */
export function parseDbs(xml: string): Fields[] {
  const blocks = [...xml.matchAll(/<db>([\s\S]*?)<\/db>/g)].map((m) => fieldsOf(m[1]));
  const err = blocks.find((b) => b.returncode !== undefined);
  if (err) throw new KopisError(err.returncode, errorText(err.errmsg ?? ""));
  if (blocks.length === 0 && !/<dbs\s*\/?>/.test(xml)) throw new KopisError("FORMAT", "응답 형식이 달라요");
  return blocks;
}

/** KOPIS 장르 → 서울시 문화행사의 분류 이름(서로 같은 이름으로 보이도록). */
const CATEGORY: Record<string, string> = {
  "대중음악": "콘서트",
  "서양음악(클래식)": "클래식",
  "한국음악(국악)": "국악",
  "무용(서양/한국무용)": "무용",
  "뮤지컬": "뮤지컬/오페라",
  "연극": "연극",
};

export const categoryOf = (genre: string | undefined): string => CATEGORY[genre ?? ""] ?? "기타";

/** "2027.01.13" → "2027-01-13". 형식이 다르면 null. */
export function isoDate(v: string | undefined): string | null {
  const m = /^(\d{4})\.(\d{2})\.(\d{2})$/.exec(v ?? "");
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

export interface Detail {
  venueId: string | null;
  price_text: string | null;
  time_text: string | null;
  target_audience: string | null;
  is_free: boolean | null;
}

/** 공연 상세 응답(<db> 한 건). */
export function detailOf(f: Fields): Detail {
  const price = f.pcseguidance?.trim() || null;
  return {
    venueId: f.mt10id || null,
    price_text: price,
    time_text: f.dtguidance?.trim() || null,
    target_audience: f.prfage?.trim() || null,
    // "전석무료" 처럼 무료라고 밝힌 경우만 true, 금액이 적혀 있으면 false, 그 밖은 모른다.
    is_free: price === null ? null : /무료/.test(price) && !/\d[\d,]*\s*원/.test(price) ? true : /\d[\d,]*\s*원/.test(price) ? false : null,
  };
}

/** 공연장 상세 응답(<db> 한 건)의 좌표. 서울 안팎이 아니면 null. */
export function venueCoords(f: Fields): { lat: number; lng: number } | null {
  const lat = Number.parseFloat(f.la ?? "");
  const lng = Number.parseFloat(f.lo ?? "");
  return Number.isFinite(lat) && Number.isFinite(lng) && lat >= 37 && lat <= 38 && lng >= 126 && lng <= 128 ? { lat, lng } : null;
}

export const KOPIS_VIEW_URL = "https://kopis.or.kr/por/db/pblprfr/pblprfrView.do?menuId=MNU_00020&mt20Id=";

/** 목록 한 건 → events 행(좌표·가격·시간은 상세에서 채운다). 형식이 맞지 않으면 null. */
export function toBaseRow(f: Fields): EventRow | null {
  const id = f.mt20id;
  const title = f.prfnm?.replace(/\s+/g, " ").trim();
  const start = isoDate(f.prfpdfrom);
  const end = isoDate(f.prfpdto);
  if (!id || !title || !start || !end || end < start) return null;
  return {
    source: "kopis",
    source_id: id,
    title,
    category: categoryOf(f.genrenm),
    venue: f.fcltynm || null,
    start_date: start,
    end_date: end,
    time_text: null,
    lat: null,
    lng: null,
    is_free: null,
    price_text: null,
    target_audience: null,
    url: KOPIS_VIEW_URL + encodeURIComponent(id),
    image_url: /^https?:\/\//i.test(f.poster ?? "") ? f.poster : null,
  };
}
