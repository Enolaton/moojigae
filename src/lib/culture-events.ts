// 문화 항목의 후보에 그날 열리는 행사(events)를 더한다. 카카오 문화시설·서점과 함께 카드로 보여 준다.
// 행사 표는 수집기가 채우고(전시·공연·축제), 읽기는 누구나 할 수 있다(RLS). 서버 전용.

import type { SupabaseClient } from "@supabase/supabase-js";
import { findCandidates } from "./kakao-local.ts";
import { interleaveNearby, WIDE_RADIUS_M, type ItemKind, type Nearby } from "./itinerary.ts";

export interface EventRow {
  title: string;
  category: string | null;
  venue: string | null;
  lat: number | null;
  lng: number | null;
}

/** 행사는 문화시설보다 드물어 처음부터 넓은 반경에서 찾는다. */
export const EVENT_RADIUS_M = WIDE_RADIUS_M;

/** 두 좌표 사이의 직선거리(m). */
export function distanceM(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371000;
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

const SHOWS = ["콘서트", "클래식", "연극", "뮤지컬/오페라", "국악", "무용", "영화"];

/** 행사 분류를 카드의 큰 분류로: 전시·공연·축제만 받고 교육/체험·기타는 뺀다(체험 항목과 겹치거나 무엇인지 알기 어렵다). */
export function eventGroup(category: string | null): string | null {
  if (!category) return null;
  if (category === "전시/미술") return "전시 행사";
  if (category.startsWith("축제")) return "축제";
  if (SHOWS.includes(category)) return "공연 행사";
  return null;
}

/**
 * 행사 행을 후보로 바꾼다: 반경 안의 것만, 가까운 순. 같은 제목·같은 곳은 한 번만.
 * 카드 이름은 행사 제목, 주소 칸에는 장소(venue)를 쓴다. 카드의 링크 칸은 카카오 장소만 받아서 비워 둔다.
 */
export function eventsToNearby(rows: EventRow[], center: { lat: number; lng: number }, radiusM: number, limit: number): Nearby[] {
  const out: { n: Nearby; d: number }[] = [];
  for (const e of rows) {
    const group = eventGroup(e.category);
    const title = e.title?.trim().slice(0, 60);
    // 온라인 전시는 갈 수 있는 곳이 아니다.
    if (!group || !title || title.includes("온라인") || e.lat === null || e.lng === null || !Number.isFinite(e.lat) || !Number.isFinite(e.lng)) continue;
    const d = distanceM(center, { lat: e.lat, lng: e.lng });
    if (d > radiusM) continue;
    out.push({
      d,
      n: {
        name: title,
        address: (e.venue ?? "").trim().slice(0, 100),
        lat: e.lat,
        lng: e.lng,
        url: null,
        kind_label: e.category && group !== "축제" ? `행사 · ${e.category}`.slice(0, 40) : "축제",
        group,
      },
    });
  }
  out.sort((a, b) => a.d - b.d);
  return interleaveNearby([out.map((o) => o.n)]).slice(0, limit);
}

/** YYYY-MM-DD 에 n년을 더한다. */
export function addYears(date: string, n: number): string {
  return `${Number(date.slice(0, 4)) + n}${date.slice(4)}`;
}

/** 그날(date) 열리는 행사 중 center 근처 후보. 조회가 실패하면 빈 목록(행사가 없어도 문화시설 후보는 보여 준다). */
export async function eventCandidates(db: SupabaseClient, center: { lat: number; lng: number }, date: string, limit: number): Promise<Nearby[]> {
  const dLat = EVENT_RADIUS_M / 111000;
  const dLng = EVENT_RADIUS_M / (111000 * Math.cos((center.lat * Math.PI) / 180));
  try {
    const { data, error } = await db
      .from("events")
      .select("title, category, venue, lat, lng")
      .lte("start_date", date)
      .gte("end_date", date)
      .lte("end_date", addYears(date, 2)) // 2099년까지 열리는 전시처럼 사실상 기한 없는 행사는 뺀다
      .gte("lat", center.lat - dLat)
      .lte("lat", center.lat + dLat)
      .gte("lng", center.lng - dLng)
      .lte("lng", center.lng + dLng)
      .limit(400);
    if (error || !data) return [];
    return eventsToNearby(data as EventRow[], center, EVENT_RADIUS_M, limit);
  } catch {
    return [];
  }
}

/** 항목 종류의 후보를 찾는다. 문화는 그날 열리는 행사를 앞에 두고 카카오 문화시설·서점과 번갈아 섞는다. */
export async function findKindCandidates(
  db: SupabaseClient,
  center: { lat: number; lng: number },
  kind: ItemKind,
  date: string,
  limit: number,
): Promise<Nearby[] | null> {
  const places = await findCandidates(center, kind, limit);
  if (kind !== "culture") return places;
  const events = await eventCandidates(db, center, date, limit);
  if (places === null && events.length === 0) return null;
  return interleaveNearby([events, places ?? []]).slice(0, limit);
}
