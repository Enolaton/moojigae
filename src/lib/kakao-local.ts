// 카카오 로컬 검색 호출(서버 전용). 키는 서버 환경 변수 KAKAO_REST_API_KEY 에만 둔다.
// 출발 지역(지하철역)을 찾는 데만 쓴다. 검색어는 외부에 보내지만 사용자 식별 정보는 보내지 않는다.

import {
  acceptsNearby,
  interleaveNearby,
  KIND_SEARCH,
  MANUAL_RADIUS_M,
  MIN_CANDIDATES,
  parseNearby,
  SEARCH_RADIUS_M,
  WIDE_RADIUS_M,
  type ItemKind,
  type Nearby,
  type NearbySearch,
} from "./itinerary.ts";
import { parseStations, type Region } from "./regions.ts";

const URL = "https://dapi.kakao.com/v2/local/search/keyword.json";
const TIMEOUT_MS = 5000;
/** 카카오 장소 분류 코드: 지하철역 */
const SUBWAY = "SW8";

/** 지하철역을 이름으로 찾는다. 호출에 실패하면 null. */
export async function searchStations(query: string): Promise<Region[] | null> {
  const key = process.env.KAKAO_REST_API_KEY?.trim();
  if (!key) {
    console.error("KAKAO_REST_API_KEY 가 설정돼 있지 않아요.");
    return null;
  }
  try {
    const res = await fetch(`${URL}?size=10&category_group_code=${SUBWAY}&query=${encodeURIComponent(query)}`, {
      headers: { Authorization: `KakaoAK ${key}` },
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) {
      console.error(`kakao local failed: HTTP ${res.status}`);
      return null;
    }
    return parseStations(await res.json());
  } catch (e) {
    console.error("kakao local failed:", e instanceof Error ? e.name : "error");
    return null;
  }
}

const CATEGORY_URL = "https://dapi.kakao.com/v2/local/search/category.json";
const KEYWORD_URL = "https://dapi.kakao.com/v2/local/search/keyword.json";

/** 보여 줄 후보 수와, 걸러낸 뒤에도 모자랄 때 더 받아 올 최대 쪽 수(한 쪽 15곳, 카카오 한도 45곳) */
const SHOW = 10;
const MAX_PAGES = 3;

/** 카카오 정렬: 가까운 순(기본)과 관련도순. */
type KakaoSort = "distance" | "accuracy";

async function fetchCategoryPage(
  key: string,
  center: { lat: number; lng: number },
  search: NearbySearch,
  page: number,
  radius: number,
  sort: KakaoSort,
): Promise<{ items: Nearby[]; end: boolean } | null> {
  const place = `x=${center.lng}&y=${center.lat}&radius=${radius}&sort=${sort}&size=15&page=${page}`;
  const url =
    typeof search === "string"
      ? `${CATEGORY_URL}?category_group_code=${search}&${place}`
      : `${KEYWORD_URL}?query=${encodeURIComponent(search.keyword)}&${place}`;
  const res = await fetch(url, {
    headers: { Authorization: `KakaoAK ${key}` },
    cache: "no-store",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) {
    console.error(`kakao category failed: HTTP ${res.status}`);
    return null;
  }
  const body = await res.json();
  return { items: parseNearby(body), end: (body as { meta?: { is_end?: boolean } } | null)?.meta?.is_end !== false };
}

/**
 * 가까운 순으로 후보를 찾는다. 첫 쪽을 받아 보고, 끝이 아니고 모자랄 때만 나머지 쪽을 한꺼번에 받는다
 * (쪽마다 차례로 받으면 왕복이 쪽 수만큼 늘어난다). 결과 순서는 쪽 순서 그대로라 같은 입력이면 같은 결과다.
 * 첫 쪽이 실패하면 null, 뒤쪽이 실패하면 거기까지 받은 것만 돌려준다.
 */
export async function searchNearby(
  center: { lat: number; lng: number },
  search: NearbySearch,
  accept: (n: Nearby) => boolean = () => true,
  limit: number = SHOW,
  radius: number = SEARCH_RADIUS_M,
  sort: KakaoSort = "distance",
): Promise<Nearby[] | null> {
  const key = process.env.KAKAO_REST_API_KEY?.trim();
  if (!key) {
    console.error("KAKAO_REST_API_KEY 가 설정돼 있지 않아요.");
    return null;
  }
  const found: Nearby[] = [];
  const seen = new Set<string>();
  const add = (items: Nearby[]) => {
    for (const n of items) {
      const id = `${n.name}|${n.lat}|${n.lng}`;
      if (seen.has(id) || !accept(n)) continue;
      seen.add(id);
      found.push(n);
    }
  };
  try {
    const first = await fetchCategoryPage(key, center, search, 1, radius, sort);
    if (!first) return null;
    add(first.items);
    if (!first.end && found.length < limit) {
      const pages = Array.from({ length: MAX_PAGES - 1 }, (_, i) => i + 2);
      const rest = await Promise.all(pages.map((p) => fetchCategoryPage(key, center, search, p, radius, sort).catch(() => null)));
      for (const r of rest) {
        if (!r) break;
        add(r.items);
        if (r.end) break;
      }
    }
    return found.slice(0, limit);
  } catch (e) {
    console.error("kakao category failed:", e instanceof Error ? e.name : "error");
    return found.length > 0 ? found.slice(0, limit) : null;
  }
}

/** 한 반경에서 종류의 후보를 찾는다. 검색 방법이 여러 개면(쇼핑) 각각 찾아 번갈아 섞는다. 전부 실패하면 null. */
async function searchKind(center: { lat: number; lng: number }, kind: ItemKind, limit: number, radius: number, sort: KakaoSort = "distance"): Promise<Nearby[] | null> {
  const searches = KIND_SEARCH[kind];
  if (!searches) return null;
  const accept = (n: Nearby) => acceptsNearby(kind, n);
  const list = Array.isArray(searches) ? searches : [searches];
  const results = await Promise.all(list.map((s) => searchNearby(center, s, accept, limit, radius, sort)));
  const ok = results.filter((r): r is Nearby[] => r !== null);
  if (ok.length === 0) return null;
  return (ok.length === 1 ? ok[0] : interleaveNearby(ok)).slice(0, limit);
}

/** 이름으로 직접 찾는다(관련도순, 분류를 거르지 않는다). 호출이 실패하면 null. */
export function searchByName(center: { lat: number; lng: number }, query: string): Promise<Nearby[] | null> {
  return searchNearby(center, { keyword: query }, () => true, SHOW, MANUAL_RADIUS_M, "accuracy");
}

/**
 * 종류에 맞는 후보를 찾는다. 반경 SEARCH_RADIUS_M 안에서 MIN_CANDIDATES 곳이 안 되면 WIDE_RADIUS_M 로 한 번 더 찾고,
 * 더 많이 찾은 쪽을 쓴다(넓힌 쪽이 실패하면 처음 결과를 그대로 쓴다). 찾을 수 없는 종류이거나 호출이 실패하면 null.
 */
export async function findCandidates(center: { lat: number; lng: number }, kind: ItemKind, limit: number): Promise<Nearby[] | null> {
  const near = await searchKind(center, kind, limit, SEARCH_RADIUS_M);
  if (near === null || near.length >= MIN_CANDIDATES) return near;
  const wide = await searchKind(center, kind, limit, WIDE_RADIUS_M);
  const best = wide !== null && wide.length > near.length ? wide : near;
  if (best.length >= MIN_CANDIDATES) return best;
  // 카카오는 가까운 순으로 45곳까지만 준다. 그 안이 걸러낼 곳(이름에 "공원"이 든 가게·시설 등)으로 차면 반경을 넓혀도
  // 같은 45곳이라, 관련도순으로 한 번 더 찾아 새로 나온 곳을 가까운 순으로 덧붙인다(2026-12-25 잠실 공원 0곳).
  const relevant = await searchKind(center, kind, limit, WIDE_RADIUS_M, "accuracy");
  if (relevant === null) return best;
  const id = (n: Nearby) => `${n.name}|${n.lat}|${n.lng}`;
  const seen = new Set(best.map(id));
  const far = (n: Nearby) => (n.lat - center.lat) ** 2 + ((n.lng - center.lng) * Math.cos((center.lat * Math.PI) / 180)) ** 2;
  return [...best, ...relevant.filter((n) => !seen.has(id(n))).sort((a, b) => far(a) - far(b))].slice(0, limit);
}
