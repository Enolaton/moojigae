// 일정 만들기: 주변 식당·카페 검색 결과 해석과 확정할 일정의 검증. 순수 함수라 테스트할 수 있다.
// 카카오 호출은 kakao-local.ts.

import { roundPoint } from "./regions.ts";

/** 일정 항목 종류. 첫 항목은 place(추천 장소), 나머지는 가게·시설 종류다(docs/ITEMS_DESIGN.md §2). DB 의 outing_items.kind 와 같아야 한다. */
export type ItemKind = "place" | "restaurant" | "cafe" | "park" | "shopping" | "culture" | "drink" | "activity";
export const ITEM_KINDS: readonly ItemKind[] = ["place", "restaurant", "cafe", "park", "shopping", "culture", "drink", "activity"];
export const KIND_LABELS: Record<ItemKind, string> = {
  place: "갈 곳",
  restaurant: "식당",
  cafe: "카페",
  park: "공원",
  shopping: "쇼핑",
  culture: "문화",
  drink: "술",
  activity: "체험",
};
/** 지금 화면에서 직접 담을 수 있는 종류(카카오 음식점·카페·공원·쇼핑·체험·문화 검색). 문화는 수집한 행사도 함께 쓴다(culture-events.ts). */
export const ADDABLE_KINDS: readonly ItemKind[] = ["restaurant", "cafe", "drink", "park", "shopping", "activity", "culture"];
/** 일정 목적(outings.ts PURPOSES) → 그 목적에 맞는 항목 종류(docs/ITEMS_DESIGN.md §2). */
const PURPOSE_KINDS: Record<string, readonly ItemKind[]> = {
  meal: ["restaurant", "drink"],
  cafe: ["cafe"],
  walk: ["park"],
  culture: ["culture"],
  show: ["culture"],
  activity: ["activity"],
  shopping: ["shopping"],
};

/** "일정 추가하기"의 종류 순서: 일정 목적에 맞는 종류를 앞에, 나머지는 원래 순서대로. */
export function kindsForPurposes(purposes: readonly string[] | null): ItemKind[] {
  const wanted = new Set((purposes ?? []).flatMap((p) => PURPOSE_KINDS[p] ?? []));
  return [...ADDABLE_KINDS.filter((k) => wanted.has(k)), ...ADDABLE_KINDS.filter((k) => !wanted.has(k))];
}

/**
 * 담을 수 있는 종류별로 카카오에서 찾는 방법. 식당과 술은 둘 다 음식점(FD6)에서, 카페는 CE7 에서 찾고,
 * 공원·쇼핑은 카카오에 분류 코드가 없어 키워드("공원", "쇼핑", "소품샵")로 찾은 뒤 분류 이름으로 거른다(acceptsNearby).
 */
export const KIND_SEARCH: Partial<Record<ItemKind, NearbySearch | NearbySearch[]>> = {
  restaurant: "FD6",
  cafe: "CE7",
  // 술은 FD6 에서 술집만 거르면 번화가(강남은 45곳 중 1곳)에서 후보가 모자라 키워드("술집", "포차")를 함께 찾아 섞는다.
  drink: ["FD6", { keyword: "술집" }, { keyword: "포차" }],
  park: { keyword: "공원" },
  // "쇼핑" 만으로는 옷가게가 대부분이라 "소품샵"(생활용품·문구·잡화)을 함께 찾아 번갈아 섞는다(interleave).
  shopping: [{ keyword: "쇼핑" }, { keyword: "소품샵" }],
  // 체험은 종류가 흩어져 있어 키워드별로 찾아 번갈아 섞는다(공방·보드게임·방탈출·포토부스).
  // 문화는 문화시설(CT1: 공연장·전시관·미술관·박물관)과 서점을 번갈아 섞고, 그날 열리는 행사(events)는 culture-events.ts 가 더한다.
  culture: ["CT1", { keyword: "서점" }],
  activity: [{ keyword: "공방" }, { keyword: "보드게임" }, { keyword: "방탈출" }, { keyword: "포토부스" }],
};
/** 두 목록 이상을 한 곳씩 번갈아 섞는다. 같은 가게(이름·좌표)는 한 번만. 각 목록 안의 순서(가까운 순)는 지킨다. */
export function interleaveNearby(lists: Nearby[][]): Nearby[] {
  const out: Nearby[] = [];
  const seen = new Set<string>();
  for (let i = 0; lists.some((l) => i < l.length); i++) {
    for (const l of lists) {
      const n = l[i];
      if (!n) continue;
      const id = `${n.name}|${n.lat}|${n.lng}`;
      if (seen.has(id)) continue;
      seen.add(id);
      out.push(n);
    }
  }
  return out;
}

/**
 * 목록의 순서를 지키되, 같은 큰 분류(group)가 max 곳을 넘으면 넘는 것은 지우지 않고 맨 뒤로 보낸다.
 * 쇼핑처럼 한 분류(옷가게)가 후보를 휩쓰는 종류에서 처음 카드가 다양하게 나오게 한다. 길이는 그대로라 카드 수는 줄지 않는다.
 */
export function deferOverflow(list: Nearby[], max: number): Nearby[] {
  const count = new Map<string, number>();
  const keep: Nearby[] = [];
  const tail: Nearby[] = [];
  for (const n of list) {
    const used = count.get(n.group) ?? 0;
    if (n.group && used >= max) tail.push(n);
    else keep.push(n);
    count.set(n.group, used + 1);
  }
  return [...keep, ...tail];
}

/** 여러 검색(술집·포차, 공방·보드게임…, 문화시설·서점·행사)을 번갈아 섞는 종류는 거리 순서가 아니라서 "가까운 순"이라 하지 않는다. */
export const MIXED_REASON = "가까운 곳 위주로 섞어서 골랐어요";
const MIXED_KINDS: readonly ItemKind[] = ["drink", "activity", "culture"];

/** 카드에 붙이는 기본 이유: 후보를 섞어 만든 종류는 섞었다고, 하나의 검색(식당·카페·공원)은 가까운 순이라고 한다. */
export function nearReasonFor(kind: ItemKind, baseName: string): string {
  return MIXED_KINDS.includes(kind) ? MIXED_REASON : `${baseName}에서 가까운 순이에요`;
}

/** 쇼핑 첫 카드 묶음에서 가까운 순이 아닐 수 있는 카드에 붙이는 이유(item_cards.reason 은 60자 이하). */
export const SHOPPING_REASON = "한 종류에 몰리지 않게 섞어서 골랐어요";

/**
 * 항목을 처음 열 때의 카드 묶음. 쇼핑은 옷가게 같은 한 분류가 몰리지 않게 분류당 SHOPPING_GROUP_CAP 곳을 넘는 것을 뒤로 미루고
 * 이유 문구도 거기에 맞춘다. 그 밖의 종류는 pickDeck 그대로다. 다시 선택(pickNextDeck)은 반응 학습이 순서를 정하므로 여기를 거치지 않는다.
 */
export function firstDeck(kind: ItemKind, found: Nearby[], baseName: string): DeckCard[] {
  if (kind === "shopping") return pickDeck(deferOverflow(found, SHOPPING_GROUP_CAP), baseName, DECK_SIZE, SHOPPING_REASON);
  return pickDeck(found, baseName, DECK_SIZE, nearReasonFor(kind, baseName));
}

/** 쇼핑 카드는 한 분류(옷가게 등)가 이만큼을 넘으면 뒤로 미룬다. */
export const SHOPPING_GROUP_CAP = 3;

/** 후보를 찾는 첫 반경(m). 후보가 MIN_CANDIDATES 곳 미만이면 WIDE_RADIUS_M 로 한 번 더 찾는다. */
export const SEARCH_RADIUS_M = 1000;
export const WIDE_RADIUS_M = 2000;
export const MIN_CANDIDATES = 3;
export const MAX_ITEMS = 12;

/** 카카오 장소 분류 코드: 음식점, 카페, 문화시설 */
export type NearbyCategory = "FD6" | "CE7" | "CT1";
export const NEARBY_CATEGORIES: readonly NearbyCategory[] = ["FD6", "CE7", "CT1"];
/** 후보를 찾는 방법: 카카오 분류 코드, 또는 키워드. */
export type NearbySearch = NearbyCategory | { keyword: string };

export interface Nearby {
  name: string;
  address: string;
  lat: number;
  lng: number;
  url: string | null;
  /** 화면에 보여 줄 분류. 예: "한식 · 곰탕", "일식 · 참치회", "분식" */
  kind_label: string;
  /** 카카오 분류의 2단계(큰 분류). 예: "한식", "술집", "카페", "공원". 없으면 빈 문자열 */
  group: string;
  /** 카카오가 준 분류 이름 전체. 예: "여행 > 공원 > 도시근린공원". 공원처럼 분류 코드가 없는 종류를 거를 때 쓴다. */
  categoryName?: string;
}

const KAKAO_PLACE_URL = /^https:\/\/place\.map\.kakao\.com\//;

/** 3단계 분류가 음식 종류를 나눠 주는 큰 분류. 나머지(분식·치킨·패스트푸드 등)의 3단계는 가게 이름(브랜드)이 들어와 보여 주지 않는다. */
const DETAIL_GROUPS = ["한식", "일식", "양식", "중식", "패션"];

/** 카카오 분류 문자열("음식점 > 한식 > 곰탕")을 큰 분류와 화면용 문구로 나눈다. */
/**
 * 식당 카드의 학습 단위(docs/ITEMS_DESIGN.md §4): 한식·일식·양식·중식은 3단계로 나눠 "한식 고기"처럼 쓰고,
 * 곳 수가 적은 퓨전요리·샐러드·도시락·뷔페는 "기타"로 묶는다. 그 밖은 2단계 그대로다.
 * 큰 분류는 단위의 첫 낱말이라 `topGroup` 으로 되돌릴 수 있다.
 */
const LEARNING_UNITS: Record<string, [RegExp, string][]> = {
  한식: [[/육류|고기/, "고기"], [/해물|생선/, "해물·생선"], [/국수|냉면/, "국수·냉면"], [/국밥|설렁탕|곰탕|해장국|감자탕|찌개|탕/, "국밥·탕·찌개"]],
  일식: [[/돈까스|우동/, "돈까스·우동"], [/초밥|롤|참치|회/, "초밥·롤·회"], [/라면|라멘/, "라멘"]],
  양식: [[/이탈리/, "이탈리안"], [/피자/, "피자"], [/햄버거/, "햄버거"], [/멕시/, "멕시칸"]],
  중식: [[/양꼬치/, "양꼬치"], [/중국요리/, "중국요리"]],
};
const SMALL_GROUPS = ["퓨전요리", "샐러드", "도시락", "뷔페"];

export function learningUnit(top: string, detail: string): string {
  if (SMALL_GROUPS.includes(top)) return "기타";
  const rules = LEARNING_UNITS[top];
  if (!rules) return top;
  return `${top} ${rules.find(([re]) => re.test(detail))?.[1] ?? "기타"}`;
}

/** 학습 단위의 큰 분류: "한식 고기" → "한식". */
export const topGroup = (group: string) => group.split(" ")[0]!;

export function parseCategory(categoryName: unknown): { group: string; label: string } {
  const parts = typeof categoryName === "string" ? categoryName.split(">").map((p) => p.trim()).filter(Boolean) : [];
  // 공원은 "여행 > 공원 > 도시근린공원"처럼 오지만 "여행 > 관광,명소 > 공원 > …"로 올 수도 있어 위치와 상관없이 찾는다.
  const parkAt = parts.indexOf("공원");
  if (parkAt >= 1) return { group: "공원", label: parts[parkAt + 1] ? `공원 · ${parts[parkAt + 1]}` : "공원" };
  const top = parts[1] ?? "";
  const detail = parts[2] ?? "";
  const label = top && detail && DETAIL_GROUPS.includes(top) ? `${top} · ${detail}` : top;
  // 문화: 문화시설은 3단계(공연장·전시관·미술관·박물관)를, 서점은 종류(독립서점·중고서점 등)와 상관없이 "서점"을 큰 분류로 쓴다.
  if (top === "문화시설" && detail) return { group: detail, label: detail };
  if (top === "도서" && detail === "서점") return { group: "서점", label: parts[3] ? `서점 · ${parts[3]}` : "서점" };
  // 상가는 가게 하나가 아니라 여러 가게가 모인 곳이라 카드에서 알 수 있게 풀어 쓴다(group 은 그대로 둔다).
  if (top === "상가,아케이드") return { group: top, label: "상가 · 여러 가게가 모인 곳" };
  // 체험: 여가시설(보드카페·방탈출카페)·미술,공예(도자기·가죽공예 등)는 2단계가 너무 넓어 3단계를 큰 분류로 쓰고, 사진은 즉석사진(포토부스)만 따로 묶는다.
  if (top === "여가시설" && detail) return { group: detail, label: detail };
  if (top === "미술,공예") return { group: detail || top, label: detail || "공방·공예" };
  if (top === "사진" && parts[3] === "즉석사진") return { group: "즉석사진", label: "포토부스" };
  // 패션은 의류판매·패션잡화점이 전혀 다른 가게라 3단계를 큰 분류로 쓴다(처음 3장을 서로 다른 분류로 섞고 반응을 배우는 단위).
  if (parts[0] === "음식점") return { group: learningUnit(top, detail), label };
  return { group: top === "패션" && detail ? detail : top, label };
}

/** 식당 항목에서 빼는 큰 분류: 술집은 "술"로, 간식은 "카페"로 가고 나머지는 식사가 아니다(docs/ITEMS_DESIGN.md §4). */
const NOT_RESTAURANT = ["술집", "간식", "카페", "구내식당", "식품판매", "기사식당"];

/** 종류에 맞는 후보인지: 식당은 식사가 아닌 분류를 빼고, 술은 술집만, 카페는 카페·간식(베이커리·디저트)만 받는다. */
export function acceptsKind(kind: ItemKind, group: string): boolean {
  if (kind === "restaurant") return group !== "" && !NOT_RESTAURANT.includes(group);
  if (kind === "drink") return group === "술집";
  return group === "카페" || group === "간식";
}

const NOT_PARK_NAME = /주차장|화장실|매표소|관리사무소|입구|체육관|도서관|어린이집|음수대|시설물/;

/**
 * 카카오 분류가 "여행 > 공원"뿐이고 세부 분류(도시근린공원 등)가 없는 곳은 공원이 아닌 가게도 섞여 있다.
 * 2026-12-21 명동 근처에서 "하나플레이파크"·"녹녹타임워크 명동"·"윈 리조트마카오"가 모두 "여행 > 공원"으로 내려왔다(카카오 쪽 분류).
 * 그런 곳은 이름에 공원다운 말이 있을 때만 받는다. 세부 분류가 있으면("공원 · 도시근린공원") 이름과 상관없이 받는다("서울광장").
 */
const PARK_LIKE_NAME = /공원|광장|숲|쉼터|정원|마당|공터|기억의터|둘레길|산책|수목원|식물원|생태|습지|놀이터|녹지|호수|한강|천변|근린/;

/** 체험으로 받는 큰 분류(parseCategory 가 정한 group). 화랑·골동품·액자·화방(미술,공예의 다른 3단계)과 만화방·사진관은 받지 않는다. */
const ACTIVITY_GROUPS = ["보드카페", "방탈출카페", "도자기", "목공예", "가죽공예", "수예,자수", "전통공예", "미술,공예", "즉석사진"];
const NOT_ACTIVITY_NAME = /갤러리|화랑|미술관|박물관|전시관|액자|표구|골동|주차장|관리|본사/;

/** 문화로 받는 큰 분류(parseCategory 가 정한 group). 영화관은 지역 편차가 커서 MVP 에서 뺀다. 문화원(대사관 공보문화원 등)·기념관·아쿠아리움도 뺀다. */
const CULTURE_GROUPS = ["공연장,연극극장", "전시관", "미술관", "박물관", "서점"];
const NOT_CULTURE_NAME = /주차장|관리|팝업스토어|사무소|본사/;

/**
 * 쇼핑으로 받는 카카오 큰 분류("가정,생활 > …"의 2단계). 인터넷쇼핑몰·통신판매(온라인 업체), 식품판매·전자제품·가구 등
 * 둘러볼 곳이 아닌 분류는 받지 않는다. "쇼핑" 키워드 검색은 이런 업체와 주차장·안내데스크까지 섞어 주기 때문이다.
 */
const SHOPPING_GROUPS = ["의류판매", "패션잡화점", "패션", "생활용품점", "문구,사무용품", "취미", "복합쇼핑몰", "백화점", "상설할인매장", "상가,아케이드"];
const NOT_SHOP_NAME = /주차장|안내데스크|관리|본사|고객센터|물류|택배|사무소|출입구|인테리어/;
/** 백화점·몰 안의 입점 매장("나이키키즈 롯데백화점노원점")은 같은 건물이 후보를 채우므로 뺀다. 백화점 자체는 받는다. */
const TENANT_NAME = /(백화점|아울렛|지하쇼핑센터|지하상가)\s*\S*점$/;

/**
 * 후보가 이 종류에 맞는지: 공원은 분류 이름의 한 단계가 정확히 "공원"이어야 한다("공원시설물"처럼 이름에 공원이 들어간 분류는
 * 음수대·벤치 같은 시설이라 받지 않는다). 시설 이름(주차장·화장실 등)도 뺀다. 나머지는 큰 분류로 거른다.
 */
export function acceptsNearby(kind: ItemKind, n: Nearby): boolean {
  if (kind === "park") return n.group === "공원" && !NOT_PARK_NAME.test(n.name) && (n.kind_label !== "공원" || PARK_LIKE_NAME.test(n.name));
  if (kind === "culture") return CULTURE_GROUPS.includes(n.group) && !(n.categoryName ?? "").includes("종교서점") && !NOT_CULTURE_NAME.test(n.name);
  if (kind === "activity") return ACTIVITY_GROUPS.includes(n.group) && !NOT_ACTIVITY_NAME.test(n.name);
  if (kind === "shopping") return (n.categoryName ?? "").startsWith("가정,생활") && SHOPPING_GROUPS.includes(n.group) && !NOT_SHOP_NAME.test(n.name) && !(n.group !== "백화점" && TENANT_NAME.test(n.name));
  return acceptsKind(kind, n.group);
}

/** 카카오 키워드/카테고리 검색 응답을 후보로 바꾼다. 좌표가 이상하거나 이름이 없으면 건너뛴다. 카카오가 가까운 순으로 주므로 순서는 그대로 둔다. */
export function parseNearby(body: unknown, limit = 15): Nearby[] {
  const docs = (body as { documents?: unknown } | null)?.documents;
  if (!Array.isArray(docs)) return [];
  const out: Nearby[] = [];
  for (const d of docs as Record<string, unknown>[]) {
    const name = typeof d.place_name === "string" ? d.place_name.trim().slice(0, 60) : "";
    const p = roundPoint(Number(d.y), Number(d.x));
    if (!name || !p) continue;
    const road = typeof d.road_address_name === "string" ? d.road_address_name : "";
    const addr = typeof d.address_name === "string" ? d.address_name : "";
    // 카카오 검색 응답은 http:// 로 주므로 https 로 바꿔 받는다(링크는 https 만 허용한다).
    const raw = typeof d.place_url === "string" ? d.place_url.replace(/^http:\/\//, "https://") : "";
    const url = KAKAO_PLACE_URL.test(raw) ? raw : null;
    const { group, label } = parseCategory(d.category_name);
    const categoryName = typeof d.category_name === "string" ? d.category_name.slice(0, 100) : "";
    out.push({ name, address: (road || addr).slice(0, 100), ...p, url, kind_label: label, group, categoryName });
  }
  return out.slice(0, limit);
}

/** 한 번에 보여 주는 카드 수(docs/ITEMS_DESIGN.md §7: 10장 묶음). */
export const DECK_SIZE = 10;
/** 처음에 서로 다른 분류로 보여 주는 카드 수(취향 탐색). */
export const EXPLORE_COUNT = 3;
/** 카드에 대한 반응. 좋아요만 표다. */
export const REACTIONS = ["like", "dislike", "hold"] as const;
export type Reaction = (typeof REACTIONS)[number];

/** 카드 묶음에 넣는 카드(DB 의 item_cards 와 같은 모양). */
export interface DeckCard {
  name: string;
  address: string | null;
  lat: number;
  lng: number;
  url: string | null;
  label: string | null;
  grp: string | null;
  reason: string;
}

/**
 * 가까운 순 후보에서 카드 묶음을 만든다. 처음 EXPLORE_COUNT 장은 서로 다른 큰 분류로 골라 취향을 탐색하고,
 * 나머지는 가까운 순으로 채운다. 카드마다 보여 주는 이유 한 줄을 붙인다. 거리는 보여 주지 않는다(결정 2026-12-10).
 */
export function pickDeck(nearby: Nearby[], baseName: string, size = DECK_SIZE, nearReason = `${baseName}에서 가까운 순이에요`): DeckCard[] {
  const card = (n: Nearby, reason: string): DeckCard => ({
    name: n.name,
    address: n.address || null,
    lat: n.lat,
    lng: n.lng,
    url: n.url,
    label: n.kind_label || null,
    grp: n.group || null,
    reason,
  });
  const explore: Nearby[] = [];
  const seenGroups = new Set<string>();
  for (const n of nearby) {
    if (explore.length >= EXPLORE_COUNT) break;
    // 처음 몇 장은 큰 분류가 서로 달라야 한다(같은 한식의 고기·해물이 아니라 한식·일식·분식).
    if (!n.group || seenGroups.has(topGroup(n.group))) continue;
    seenGroups.add(topGroup(n.group));
    explore.push(n);
  }
  const used = new Set(explore);
  const near = nearby.filter((n) => !used.has(n));
  return [
    ...explore.map((n) => card(n, "여러 종류를 보여 드리려고 골랐어요")),
    ...near.map((n) => card(n, nearReason)),
  ].slice(0, size);
}

/** 후보가 부족할 때 만든 사람이 이름으로 찾아 넣는 검색 반경(m)과 검색어 길이 상한. */
export const MANUAL_RADIUS_M = 5000;
export const MANUAL_QUERY_MAX = 30;

/** 검색 결과를 서버에서 다시 맞춰 보는 열쇠. 화면이 보낸 좌표는 믿지 않고, 같은 검색을 다시 해 이 값이 같은 곳을 쓴다. */
export const placeKey = (n: { name: string; lat: number; lng: number }) => `${n.name}|${n.lat}|${n.lng}`;

/** 만든 사람이 직접 고른 곳의 카드. */
export const manualCard = (n: Nearby): DeckCard => ({
  name: n.name,
  address: n.address || null,
  lat: n.lat,
  lng: n.lng,
  url: n.url,
  label: n.kind_label || null,
  grp: n.group || null,
  reason: "직접 고른 곳이에요",
});

/** 최소 기준: 좋아요가 투표자의 절반 이상이어야 기준을 넘긴다(1명 1표, 4명 2표, 8명 4표). */
export const likesNeeded = (voters: number) => Math.ceil(voters / 2);

/**
 * react_card 의 오류를 화면용 문구로 바꾼다. P0001·P0002 는 DB 가 사용자용 문구로 던진 것이라 그대로 보여 주고,
 * 그 밖의 오류는 내부 내용을 숨긴다. 28000 은 로그인이 풀린 경우다.
 */
export function reactErrorMessage(error: { code?: string; message?: string }): string {
  if (error.code === "28000") return "로그인이 풀렸어요. 다시 로그인해 주세요.";
  if ((error.code === "P0001" || error.code === "P0002") && error.message) return error.message;
  return "저장하지 못했어요. 잠시 후 다시 시도해 주세요.";
}

// ---------------------------------------------------------------------------
// 4단계: 마감과 다시 선택(docs/ITEMS_DESIGN.md §7 "제한 시간·마감 규칙")
// ---------------------------------------------------------------------------

/** 마감으로 고를 수 있는 가장 긴 시간(시간). */
export const MAX_DEADLINE_HOURS = 24;
/** 일정 시작까지 이 시간보다 적게 남으면 마감을 두지 않고 만든 사람이 바로 정한다(당일 일정 대비). */
export const MIN_HOURS_FOR_DEADLINE = 3;
/** 한 항목에 이어 받을 수 있는 카드의 합계(DB 의 item_cards.ord 한도와 같아야 한다). */
export const MAX_CARDS_PER_ITEM = 40;

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

/**
 * 만든 사람이 고를 수 있는 마감 시간의 상한(시간). 0 이면 마감을 두지 않는다.
 * - 마감은 일정 시작 1시간 전보다 늦을 수 없다. 상한 = 시작(없으면 그 날 0시, 서울 시각)까지 남은 시간(내림) − 1시간, 24시간을 넘지 않는다.
 * - 오늘 일정인데 시작 시각이 없으면 시작을 알 수 없어 상한을 두지 않는다(24시간).
 * - 시작까지 3시간 미만이면 마감을 두지 않고 만든 사람이 바로 정한다.
 */
export function deadlineLimit(targetDate: string, startHour: number | null, now: Date = new Date()): number {
  const today = new Date(now.getTime() + KST_OFFSET_MS).toISOString().slice(0, 10);
  const hour = startHour ?? 0;
  const startMs = Date.parse(`${targetDate}T${String(hour).padStart(2, "0")}:00:00+09:00`);
  if (!Number.isFinite(startMs)) return 0;
  const hoursLeft = (startMs - now.getTime()) / 3_600_000;
  if (targetDate <= today && startHour === null) return MAX_DEADLINE_HOURS;
  if (hoursLeft < MIN_HOURS_FOR_DEADLINE) return 0;
  return Math.min(MAX_DEADLINE_HOURS, Math.floor(hoursLeft) - 1);
}

/** 마감 고르기에 보여 줄 "일정까지 N시간". 시작 시각이 없으면 일정 날짜 0시까지다. 이미 지났으면 null. */
export function untilStartLabel(targetDate: string, startHour: number | null, now: Date = new Date()): string | null {
  const startMs = Date.parse(`${targetDate}T${String(startHour ?? 0).padStart(2, "0")}:00:00+09:00`);
  const hours = Math.floor((startMs - now.getTime()) / 3_600_000);
  if (!Number.isFinite(hours) || hours < 1) return null;
  return `${startHour === null ? "일정 날짜" : "일정"}까지 ${hours}시간`;
}

/**
 * 폼에서 받은 마감 시간(시간)을 확인한다. 상한이 0 이면 마감 없음(null)이다.
 * 올바른 정수가 1~상한이 아니면 오류 문구를 돌려준다.
 */
export function parseDeadlineHours(raw: FormDataEntryValue | null, max: number): { ok: true; hours: number | null } | { ok: false; error: string } {
  if (max <= 0) return { ok: true, hours: null };
  const text = typeof raw === "string" ? raw.trim() : "";
  if (!/^\d{1,2}$/.test(text)) return { ok: false, error: "투표 마감 시간을 골라 주세요." };
  const hours = Number(text);
  if (hours < 1 || hours > max) return { ok: false, error: `투표 마감은 1~${max}시간 중에서 골라 주세요.` };
  return { ok: true, hours };
}

/** 마감까지 남은 시간을 사람이 읽는 문구로 바꾼다. 예: "5시간 12분", "40분", "1분 미만". 지났으면 null. */
export function remainingLabel(ms: number): string | null {
  if (!(ms > 0)) return null;
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return "1분 미만";
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m}분`;
  return m === 0 ? `${h}시간` : `${h}시간 ${m}분`;
}

/** DB 의 item_group_scores 가 돌려주는 분류별 반응 합계. */
export interface GroupTally {
  grp: string;
  likes: number;
  dislikes: number;
  holds: number;
}

/** 안 본 분류에 주는 점수(탐색). 분류 반응 점수는 -1~1 이라 한 번이라도 좋아요가 많은 분류가 더 앞선다. */
export const EXPLORE_BONUS = 0.3;
/** 가까운 순에서 한 칸 멀어질 때마다 빼는 점수. */
export const DISTANCE_STEP = 0.02;

/** 분류 반응 점수 = (좋아요 − 싫어요) / 반응 수. 반응이 없으면 0. 보류도 반응 수에는 들어간다(싫지도 좋지도 않다는 뜻). */
export function groupScore(t: GroupTally | undefined): number {
  if (!t) return 0;
  const total = t.likes + t.dislikes + t.holds;
  return total === 0 ? 0 : (t.likes - t.dislikes) / total;
}

const cardKey = (c: { name: string; lat: number; lng: number }) => `${c.name}|${c.lat.toFixed(3)}|${c.lng.toFixed(3)}`;

/**
 * 후보에서 이미 코스에 확정된 곳을 뺀다(같은 이름이어도 좌표가 다르면 다른 가게다). 식당을 두 번 담거나 술 항목이
 * 식당과 같은 카카오 분류(음식점)를 쓰기 때문에, 이미 정한 가게가 다시 후보로 나오는 것을 막는다.
 */
export function withoutPlaces<T extends { name: string; lat: number; lng: number }>(candidates: T[], places: { name: string; lat: number; lng: number }[]): T[] {
  const taken = new Set(places.map(cardKey));
  return candidates.filter((c) => !taken.has(cardKey(c)));
}

/**
 * "다시 선택"에서 이어 줄 카드 묶음을 만든다. 이미 보여 준 카드는 빼고, 남은 후보를
 * 점수 = 분류 반응 점수 + 탐색 보너스(아직 반응을 못 받은 분류) − 거리 감점(가까운 순에서 멀수록)로 정렬한다.
 * 이유 문구는 점수에서 가장 큰 항으로 만든다. 거리는 보여 주지 않는다(결정 2026-12-10).
 */
export function pickNextDeck(
  nearby: Nearby[],
  baseName: string,
  shown: { name: string; lat: number; lng: number }[],
  tallies: GroupTally[],
  size = DECK_SIZE,
  nearReason = `${baseName}에서 가까운 순이에요`,
): DeckCard[] {
  const seen = new Set(shown.map(cardKey));
  const byGroup = new Map(tallies.map((t) => [t.grp, t]));
  // 반응이 하나도 없으면(모두 안 누른 채 닫힌 경우) 탐색할 근거가 없으니 가까운 순을 지킨다.
  const learning = tallies.some((t) => t.likes + t.dislikes + t.holds > 0);
  const remaining = nearby.filter((n) => !seen.has(cardKey(n)));
  const scored = remaining.map((n, i) => {
    const tally = n.group ? byGroup.get(n.group) : undefined;
    const known = tally !== undefined && tally.likes + tally.dislikes + tally.holds > 0;
    const reaction = groupScore(tally);
    const explore = learning && n.group && !known ? EXPLORE_BONUS : 0;
    const score = reaction + explore - i * DISTANCE_STEP;
    let reason = nearReason;
    if (reaction > 0.2) reason = `모임에서 ${n.group} 반응이 좋았어요`;
    else if (explore > 0 && explore >= Math.abs(reaction)) reason = "아직 못 본 종류예요";
    return { n, score, reason, i };
  });
  scored.sort((a, b) => b.score - a.score || a.i - b.i);
  return scored.slice(0, size).map(({ n, reason }) => ({
    name: n.name,
    address: n.address || null,
    lat: n.lat,
    lng: n.lng,
    url: n.url,
    label: n.kind_label || null,
    grp: n.group || null,
    reason,
  }));
}

/** 마감 시각이 지났는지. 마감이 없거나 시각을 읽을 수 없으면 false. */
export function deadlinePassed(deadlineAt: string | null | undefined, now: Date = new Date()): boolean {
  if (!deadlineAt) return false;
  const ms = Date.parse(deadlineAt);
  return Number.isFinite(ms) && ms <= now.getTime();
}

/**
 * 카드 아래에 붙이는 안내 한 줄. 카카오가 가격·평점·영업시간을 주지 않는다는 말이 기본이다.
 * 공원은 보통 가격·평점이 따로 없으므로 열린 시간과 시설 상태를 링크에서 확인하라고 한다.
 * 링크가 없는 카드(수집한 행사)는 카카오 장소가 아니라서 제목으로 검색해 확인하라고 한다.
 */
export function cardNoticeFor(kind: ItemKind, hasUrl: boolean): string {
  if (!hasUrl) return "가격·시간 같은 자세한 정보는 보여 드리지 못해요. 행사는 제목으로 검색해 확인해 주세요.";
  if (kind === "park") return "열린 시간과 시설 상태는 카카오가 주지 않아 보여 드리지 못해요. 링크에서 확인해 주세요.";
  return "가격·평점·영업시간은 카카오가 주지 않아 보여 드리지 못해요. 링크에서 확인해 주세요.";
}

/** 투표자가 모두 모든 카드에 반응했는지. 투표자나 카드가 없으면 false. */
export function everyoneReacted(voters: readonly { reacted: number }[], cardCount: number): boolean {
  return cardCount > 0 && voters.length > 0 && voters.every((v) => v.reacted >= cardCount);
}
