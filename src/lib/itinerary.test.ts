import assert from "node:assert/strict";
import { test } from "node:test";
import { manualCard, placeKey, untilStartLabel, cardNoticeFor, MIXED_REASON, nearReasonFor, acceptsKind, acceptsNearby, deferOverflow, firstDeck, SHOPPING_REASON, interleaveNearby, ADDABLE_KINDS, ITEM_KINDS, KIND_SEARCH, KIND_LABELS, NEARBY_CATEGORIES, parseCategory, parseNearby, pickDeck, likesNeeded, reactErrorMessage, DECK_SIZE, REACTIONS, deadlineLimit, parseDeadlineHours, remainingLabel, groupScore, pickNextDeck, MAX_DEADLINE_HOURS, deadlinePassed, withoutPlaces, type Nearby, kindsForPurposes, everyoneReacted } from "./itinerary.ts";

test("주변 검색 응답: 이름·좌표가 맞는 것만, 도로명 주소를 먼저 쓴다", () => {
  const body = {
    documents: [
      {
        place_name: " 맛집 ",
        road_address_name: "서울 성동구 아차산로 1",
        address_name: "서울 성동구 성수동 1",
        x: "127.0561",
        y: "37.5441",
        place_url: "https://place.map.kakao.com/1",
        category_name: "음식점 > 한식 > 국밥",
        distance: "120",
      },
      { place_name: "", x: "127", y: "37" },
      { place_name: "해외", x: "10", y: "10" },
      { place_name: "주소만", address_name: "서울 중구", x: "126.98", y: "37.56", place_url: "http://evil.example/x", distance: "" },
    ],
  };
  const r = parseNearby(body);
  assert.equal(r.length, 2);
  assert.deepEqual(r[0], {
    name: "맛집",
    address: "서울 성동구 아차산로 1",
    lat: 37.544,
    lng: 127.056,
    url: "https://place.map.kakao.com/1",
    kind_label: "한식 · 국밥",
    group: "한식 국밥·탕·찌개",
    categoryName: "음식점 > 한식 > 국밥",
  });
  assert.equal(r[1].url, null);
  assert.equal(r[1].kind_label, "");
  assert.deepEqual(parseNearby(null), []);
});

const near = (name: string, group: string, i = 0): Nearby => ({
  name,
  address: "서울",
  lat: 37.5 + i * 0.001,
  lng: 127,
  url: `https://place.map.kakao.com/${i + 1}`,
  kind_label: group,
  group,
});

test("카드 묶음: 처음 3장은 서로 다른 분류로, 나머지는 가까운 순으로 채우고 10장까지만", () => {
  const list = [
    near("한식1", "한식", 0),
    near("한식2", "한식", 1),
    near("일식1", "일식", 2),
    near("분식1", "분식", 3),
    ...Array.from({ length: 12 }, (_, i) => near(`기타${i}`, "한식", 4 + i)),
  ];
  const deck = pickDeck(list, "신촌·이대역");
  assert.equal(deck.length, DECK_SIZE);
  assert.deepEqual(deck.slice(0, 3).map((c) => c.grp), ["한식", "일식", "분식"]);
  assert.deepEqual(deck.slice(0, 3).map((c) => c.name), ["한식1", "일식1", "분식1"]);
  assert.equal(deck[3].name, "한식2"); // 나머지는 가까운 순
  assert.ok(deck.slice(0, 3).every((c) => c.reason.includes("여러 종류")));
  assert.ok(deck.slice(3).every((c) => c.reason.startsWith("신촌·이대역에서")));
  assert.equal(new Set(deck.map((c) => c.name)).size, deck.length); // 같은 곳이 두 번 나오지 않는다
});

test("카드 묶음: 후보가 적으면 있는 만큼, 분류가 없으면 탐색 없이 가까운 순", () => {
  assert.equal(pickDeck([], "기준").length, 0);
  const deck = pickDeck([near("가", "", 0), near("나", "", 1)], "기준");
  assert.deepEqual(deck.map((c) => c.name), ["가", "나"]);
  assert.equal(deck[0].grp, null);
  assert.ok(deck.every((c) => c.reason.startsWith("기준에서")));
});

test("최소 기준은 투표자의 절반 이상이다", () => {
  assert.deepEqual([1, 2, 3, 4, 5, 8].map(likesNeeded), [1, 1, 2, 2, 3, 4]);
});

test("반응 종류는 DB 의 item_reactions 제약과 같다", async () => {
  const { readFileSync } = await import("node:fs");
  const sql = readFileSync(new URL("../../supabase/migrations/20261210000200_item_cards.sql", import.meta.url), "utf8");
  const m = sql.match(/reaction in \(([^)]*)\)/);
  assert.ok(m, "반응 제약을 찾지 못했어요");
  assert.deepEqual([...m![1].matchAll(/'(\w+)'/g)].map((x) => x[1]).sort(), [...REACTIONS].sort());
  // 카드로 열 수 있는 종류(ADDABLE_KINDS)는 open_outing_item 이 받는 종류에 모두 들어 있다
  const open = sql.match(/p_kind not in \(([^)]*)\)/);
  assert.ok(open, "열 수 있는 종류 목록을 찾지 못했어요");
  const allowed = [...open![1].matchAll(/'(\w+)'/g)].map((x) => x[1]);
  for (const k of ADDABLE_KINDS) assert.ok(allowed.includes(k), k);
});

test("항목 종류: 라벨이 모든 종류에 있고, 담을 수 있는 종류는 모두 검색 분류가 있다", () => {
  for (const k of ITEM_KINDS) assert.ok(KIND_LABELS[k], k);
  assert.ok(ADDABLE_KINDS.every((k) => ITEM_KINDS.includes(k) && k !== "place"));
  for (const k of ADDABLE_KINDS) {
    const found = KIND_SEARCH[k];
    const list = Array.isArray(found) ? found : found ? [found] : [];
    assert.ok(list.length > 0 && list.every((s) => (typeof s === "string" ? NEARBY_CATEGORIES.includes(s) : s.keyword.length > 0)), k);
  }
});

test("항목 종류는 DB 마이그레이션의 kind 제약과 같다", async () => {
  const { readFileSync } = await import("node:fs");
  const sql = readFileSync(new URL("../../supabase/migrations/20261209000200_outing_item_kinds.sql", import.meta.url), "utf8");
  const m = sql.match(/check \(kind in \(([^)]*)\)\)/);
  assert.ok(m);
  const dbKinds = [...m[1].matchAll(/'([a-z]+)'/g)].map((x) => x[1]).sort();
  assert.deepEqual(dbKinds, [...ITEM_KINDS].sort());
});

test("담을 수 있는 종류는 add_outing_item 이 받는 종류의 부분집합이다", async () => {
  const { readFileSync } = await import("node:fs");
  const sql = readFileSync(new URL("../../supabase/migrations/20261210000100_outing_items_flow.sql", import.meta.url), "utf8");
  const m = sql.match(/p_kind not in \(([^)]*)\)/);
  assert.ok(m);
  const dbKinds = [...m[1].matchAll(/'([a-z]+)'/g)].map((x) => x[1]);
  for (const k of ADDABLE_KINDS) assert.ok(dbKinds.includes(k), k);
  assert.ok(!dbKinds.includes("place"));
});

test("분류 문구: 큰 분류를 먼저 보여 주고, 3단계는 음식 종류를 나누는 분류에서만 붙인다", () => {
  const c = (s: unknown) => parseCategory(s);
  assert.deepEqual(c("음식점 > 한식 > 곰탕"), { group: "한식 국밥·탕·찌개", label: "한식 · 곰탕" });
  assert.deepEqual(c("음식점 > 일식 > 참치회"), { group: "일식 초밥·롤·회", label: "일식 · 참치회" });
  assert.deepEqual(c("음식점 > 한식 > 육류,고기 > 불고기,두루치기"), { group: "한식 고기", label: "한식 · 육류,고기" });
  assert.deepEqual(c("음식점 > 분식 > 떡볶이 > 청년다방"), { group: "분식", label: "분식" }); // 가게 이름은 보여 주지 않는다
  assert.deepEqual(c("음식점 > 술집 > 오뎅바 > 투다리"), { group: "술집", label: "술집" });
  assert.deepEqual(c("음식점 > 샐러드"), { group: "기타", label: "샐러드" });
  assert.deepEqual(c("음식점 > 한식"), { group: "한식 기타", label: "한식" });
  assert.deepEqual(c(undefined), { group: "", label: "" });
});

test("종류별 후보 거르기: 식당에서 술집·간식 등을 빼고, 술은 술집만, 카페는 카페·간식만", () => {
  for (const g of ["한식", "일식", "양식", "중식", "분식", "치킨", "샐러드", "도시락"]) assert.ok(acceptsKind("restaurant", g), g);
  for (const g of ["술집", "간식", "카페", "구내식당", "식품판매", "기사식당", ""]) assert.ok(!acceptsKind("restaurant", g), g);
  assert.ok(acceptsKind("drink", "술집"));
  assert.ok(!acceptsKind("drink", "한식"));
  assert.ok(acceptsKind("cafe", "카페") && acceptsKind("cafe", "간식"));
  assert.ok(!acceptsKind("cafe", "유아") && !acceptsKind("cafe", ""));
});

test("parseNearby: 카카오가 http 로 준 장소 링크를 https 로 바꿔 받고, 다른 주소는 버린다", () => {
  const doc = (place_url: string) => ({
    documents: [{ place_name: "가게", category_name: "음식점 > 카페", x: "126.94", y: "37.557", road_address_name: "서울 어딘가", address_name: "", place_url }],
  });
  assert.equal(parseNearby(doc("http://place.map.kakao.com/123"))[0].url, "https://place.map.kakao.com/123");
  assert.equal(parseNearby(doc("https://place.map.kakao.com/123"))[0].url, "https://place.map.kakao.com/123");
  assert.equal(parseNearby(doc("http://evil.example.com/123"))[0].url, null);
});

test("reactErrorMessage: DB 가 사용자용 문구로 던진 오류는 그대로 보여 준다", () => {
  assert.equal(reactErrorMessage({ code: "P0001", message: "이미 정해졌거나 닫힌 항목이에요." }), "이미 정해졌거나 닫힌 항목이에요.");
  assert.equal(reactErrorMessage({ code: "P0002", message: "반응할 수 있는 카드가 아닙니다." }), "반응할 수 있는 카드가 아닙니다.");
});

test("reactErrorMessage: 로그인이 풀린 경우는 다시 로그인을 안내한다", () => {
  assert.match(reactErrorMessage({ code: "28000", message: "x" }), /다시 로그인/);
});

test("reactErrorMessage: 그 밖의 오류는 내부 내용을 숨긴다", () => {
  const m = reactErrorMessage({ code: "42501", message: "permission denied for table item_reactions" });
  assert.doesNotMatch(m, /permission|item_reactions/);
  assert.match(m, /저장하지 못했어요/);
  assert.match(reactErrorMessage({}), /저장하지 못했어요/);
});

// ---- 4단계: 마감 ----
// 기준 시각: 2026-12-10 12:00 서울(= 03:00 UTC)
const NOW = new Date("2026-12-10T03:00:00Z");

test("deadlineLimit: 먼 미래 일정은 24시간이 상한이다", () => {
  assert.equal(deadlineLimit("2026-12-20", 18, NOW), MAX_DEADLINE_HOURS);
});

test("deadlineLimit: 시작 시각까지 남은 시간이 24시간보다 적으면 그 시간(내림)이 상한이다", () => {
  assert.equal(deadlineLimit("2026-12-11", 6, NOW), 17); // 내일 06:00 까지 18시간, 시작 1시간 전까지
  assert.equal(deadlineLimit("2026-12-11", 0, NOW), 11); // 내일 0시까지 12시간, 1시간 전까지
});

test("deadlineLimit: 시작 시각이 없으면 그 날 0시까지로 계산한다", () => {
  assert.equal(deadlineLimit("2026-12-11", null, NOW), 11);
  assert.equal(deadlineLimit("2026-12-12", null, NOW), 24);
});

test("deadlineLimit: 시작까지 3시간 미만이면 마감을 두지 않는다", () => {
  assert.equal(deadlineLimit("2026-12-11", 2, NOW), 13); // 14시간 남음, 1시간 전까지
  assert.equal(deadlineLimit("2026-12-10", 14, NOW), 0); // 오늘 14:00, 2시간 남음
  assert.equal(deadlineLimit("2026-12-10", 15, NOW), 2); // 오늘 15:00, 정확히 3시간 남음: 시작 1시간 전까지 2시간
});

test("deadlineLimit: 오늘 일정은 시작 시각이 없으면 시작을 알 수 없어 상한을 두지 않는다", () => {
  assert.equal(deadlineLimit("2026-12-10", null, NOW), MAX_DEADLINE_HOURS);
});

test("deadlineLimit: 오늘 일정은 시작 1시간 전까지다", () => {
  assert.equal(deadlineLimit("2026-12-10", 18, NOW), 5); // 오늘 18:00, 6시간 남음 → 5시간
  assert.equal(deadlineLimit("2026-12-10", 23, NOW), 10); // 11시간 남음 → 10시간
  assert.equal(deadlineLimit("2026-12-10", 24, NOW), 11); // 자정까지 12시간 → 11시간
});

test("deadlineLimit: 날짜 형식이 이상하면 마감을 두지 않는다", () => {
  assert.equal(deadlineLimit("가나다", 9, NOW), 0);
});

test("parseDeadlineHours: 상한이 0 이면 마감 없음이다", () => {
  assert.deepEqual(parseDeadlineHours("5", 0), { ok: true, hours: null });
  assert.deepEqual(parseDeadlineHours(null, 0), { ok: true, hours: null });
});

test("parseDeadlineHours: 1~상한의 정수만 받는다", () => {
  assert.deepEqual(parseDeadlineHours("1", 12), { ok: true, hours: 1 });
  assert.deepEqual(parseDeadlineHours("12", 12), { ok: true, hours: 12 });
  for (const bad of ["0", "13", "-1", "1.5", "", " ", "abc", "007x", null]) {
    assert.equal(parseDeadlineHours(bad as string | null, 12).ok, false, String(bad));
  }
  assert.match((parseDeadlineHours("13", 12) as { error: string }).error, /1~12시간/);
});

test("remainingLabel: 시간·분 문구", () => {
  assert.equal(remainingLabel(5 * 3_600_000 + 12 * 60_000), "5시간 12분");
  assert.equal(remainingLabel(2 * 3_600_000), "2시간");
  assert.equal(remainingLabel(40 * 60_000), "40분");
  assert.equal(remainingLabel(30_000), "1분 미만");
  assert.equal(remainingLabel(0), null);
  assert.equal(remainingLabel(-5), null);
});

// ---- 4단계: 다시 선택과 학습 ----
const mk = (name: string, group: string, i: number): Nearby => ({
  name,
  address: "서울",
  lat: 37.5 + i * 0.001,
  lng: 127.0,
  url: null,
  kind_label: group,
  group,
});

test("groupScore: (좋아요 − 싫어요) / 반응 수, 반응이 없으면 0", () => {
  assert.equal(groupScore(undefined), 0);
  assert.equal(groupScore({ grp: "한식", likes: 0, dislikes: 0, holds: 0 }), 0);
  assert.equal(groupScore({ grp: "한식", likes: 3, dislikes: 1, holds: 0 }), 0.5);
  assert.equal(groupScore({ grp: "한식", likes: 0, dislikes: 2, holds: 2 }), -0.5);
  assert.equal(groupScore({ grp: "한식", likes: 1, dislikes: 0, holds: 3 }), 0.25);
});

test("pickNextDeck: 이미 보여 준 카드는 빼고 반응이 좋은 분류를 앞에 둔다", () => {
  const nearby = [
    mk("가", "한식", 0),
    mk("나", "일식", 1),
    mk("다", "양식", 2),
    mk("라", "한식", 3),
    mk("마", "일식", 4),
  ];
  const shown = [{ name: "가", lat: 37.5, lng: 127.0 }];
  const tallies = [
    { grp: "한식", likes: 0, dislikes: 4, holds: 0 },
    { grp: "일식", likes: 4, dislikes: 0, holds: 0 },
    { grp: "양식", likes: 0, dislikes: 0, holds: 3 },
  ];
  const deck = pickNextDeck(nearby, "신촌역", shown, tallies, 10);
  assert.deepEqual(deck.map((c) => c.name), ["나", "마", "다", "라"]);
  assert.equal(deck[0].reason, "모임에서 일식 반응이 좋았어요");
  assert.equal(deck[3].reason, "신촌역에서 가까운 순이에요"); // 싫어요가 많은 분류는 뒤로 밀리고 이유도 거리뿐이다
});

test("pickNextDeck: 아직 반응을 못 받은 분류는 탐색 보너스를 받는다", () => {
  const nearby = [mk("가", "한식", 0), mk("나", "한식", 1), mk("다", "중식", 2)];
  const tallies = [{ grp: "한식", likes: 0, dislikes: 0, holds: 2 }];
  const deck = pickNextDeck(nearby, "신촌역", [], tallies, 10);
  assert.equal(deck[0].name, "다");
  assert.equal(deck[0].reason, "아직 못 본 종류예요");
});

test("pickNextDeck: 학습 정보가 없으면 가까운 순을 지킨다", () => {
  const nearby = [mk("가", "", 0), mk("나", "", 1), mk("다", "", 2)];
  const deck = pickNextDeck(nearby, "신촌역", [], [], 10);
  assert.deepEqual(deck.map((c) => c.name), ["가", "나", "다"]);
  assert.equal(deck[0].reason, "신촌역에서 가까운 순이에요");
});

test("pickNextDeck: 크기를 넘기지 않고, 보여 준 카드를 모두 빼면 비어 있다", () => {
  const nearby = Array.from({ length: 30 }, (_, i) => mk(`가게${i}`, "한식", i));
  assert.equal(pickNextDeck(nearby, "x", [], [], 10).length, 10);
  const shown = nearby.map((n) => ({ name: n.name, lat: n.lat, lng: n.lng }));
  assert.equal(pickNextDeck(nearby, "x", shown, [], 10).length, 0);
});

test("pickNextDeck: 이름이 같아도 좌표가 다르면 다른 가게다", () => {
  const nearby = [mk("분점", "한식", 0), mk("분점", "한식", 5)];
  const deck = pickNextDeck(nearby, "x", [{ name: "분점", lat: 37.5, lng: 127.0 }], [], 10);
  assert.equal(deck.length, 1);
  assert.equal(deck[0].lat, 37.505);
});

test("withoutPlaces: 이미 코스에 있는 가게는 후보에서 뺀다", () => {
  const nearby = [mk("덤버거", "양식", 0), mk("다른집", "한식", 1), mk("셋째집", "일식", 2)];
  const out = withoutPlaces(nearby, [{ name: "덤버거", lat: nearby[0].lat, lng: nearby[0].lng }]);
  assert.deepEqual(out.map((n) => n.name), ["다른집", "셋째집"]);
});

test("withoutPlaces: 이름이 같아도 좌표가 다르면 다른 가게라 남긴다", () => {
  const nearby = [mk("분점", "한식", 0), mk("분점", "한식", 5)];
  const out = withoutPlaces(nearby, [{ name: "분점", lat: nearby[0].lat, lng: nearby[0].lng }]);
  assert.equal(out.length, 1);
  assert.equal(out[0].lat, nearby[1].lat);
});

test("withoutPlaces: 제외할 곳이 없으면 그대로 돌려준다", () => {
  const nearby = [mk("가", "한식", 0), mk("나", "일식", 1)];
  assert.equal(withoutPlaces(nearby, []).length, 2);
});

const mkPark = (name: string, categoryName: string): Nearby => {
  const { group, label } = parseCategory(categoryName);
  return { name, address: "서울", lat: 37.5, lng: 127, url: null, kind_label: label, group, categoryName };
};

test("parseCategory: 공원은 분류 위치와 상관없이 공원으로 묶고 세부 분류를 붙인다", () => {
  assert.deepEqual(parseCategory("여행 > 공원 > 도시근린공원"), { group: "공원", label: "공원 · 도시근린공원" });
  assert.deepEqual(parseCategory("여행 > 관광,명소 > 공원 > 한강시민공원"), { group: "공원", label: "공원 · 한강시민공원" });
  assert.deepEqual(parseCategory("여행 > 공원"), { group: "공원", label: "공원" });
  assert.deepEqual(parseCategory("음식점 > 한식 > 곰탕"), { group: "한식 국밥·탕·찌개", label: "한식 · 곰탕" });
});

test("acceptsNearby: 세부 분류 없이 '여행 > 공원'뿐인 곳은 이름이 공원다울 때만 받는다(카카오가 가게를 공원으로 분류한다)", () => {
  // 2026-12-21 명동 근처에서 실제로 공원 카드에 섞여 나온 곳(카카오 분류가 "여행 > 공원")
  assert.ok(!acceptsNearby("park", mkPark("하나플레이파크", "여행 > 공원")));
  assert.ok(!acceptsNearby("park", mkPark("녹녹타임워크 명동", "여행 > 공원")));
  assert.ok(!acceptsNearby("park", mkPark("윈 리조트마카오", "여행 > 공원")));
  // 같은 응답의 진짜 공원은 그대로 받는다
  for (const name of ["명동문화공원", "남산예장공원", "청계천한빛공원", "다동공원", "서린공원", "일본군'위안부'기억의터"]) {
    assert.ok(acceptsNearby("park", mkPark(name, "여행 > 공원")), name);
  }
  // 세부 분류가 있으면 이름에 공원이 없어도 받는다
  assert.ok(acceptsNearby("park", mkPark("서울광장", "여행 > 공원 > 도시근린공원")));
  assert.ok(acceptsNearby("park", mkPark("을지로역시민쉼터", "여행 > 공원 > 도시근린공원")));
});

test("acceptsNearby: 공원은 분류에 공원이 있고 시설 이름이 아닌 것만 받는다", () => {
  assert.ok(acceptsNearby("park", mkPark("서울숲", "여행 > 공원 > 도시근린공원")));
  assert.ok(acceptsNearby("park", mkPark("뚝섬한강공원", "여행 > 관광,명소 > 공원 > 한강시민공원")));
  assert.ok(!acceptsNearby("park", mkPark("공원약국", "의료,건강 > 약국")));
  // 카카오의 "공원시설물" 분류는 이름에 공원이 들어가지만 음수대·벤치 같은 시설이다(프리뷰에서 실제로 나왔다)
  assert.ok(!acceptsNearby("park", mkPark("창천근린공원 음수대", "여행 > 관광,명소 > 공원시설물")));
  assert.ok(!acceptsNearby("park", mkPark("공원 정자", "여행 > 공원시설물")));
  assert.ok(!acceptsNearby("park", mkPark("서울숲 공영주차장", "교통,수송 > 주차장")));
  assert.ok(!acceptsNearby("park", mkPark("서울숲 공원 화장실", "여행 > 공원 > 도시근린공원")));
  assert.ok(!acceptsNearby("park", mkPark("공원 앞 카페", "음식점 > 카페")));
  // 나머지 종류는 큰 분류로 거른다
  assert.ok(acceptsNearby("cafe", mkPark("카페", "음식점 > 카페")));
  assert.ok(!acceptsNearby("restaurant", mkPark("술집", "음식점 > 술집 > 호프")));
});

test("parseNearby: 분류 이름 전체를 남긴다", () => {
  const out = parseNearby({ documents: [{ place_name: "서울숲", x: "127.04", y: "37.54", category_name: "여행 > 공원 > 도시근린공원", address_name: "서울" }] });
  assert.equal(out[0].categoryName, "여행 > 공원 > 도시근린공원");
  assert.equal(out[0].group, "공원");
});

test("deadlinePassed: 마감이 없거나 읽을 수 없으면 지나지 않은 것이다", () => {
  assert.equal(deadlinePassed(null, NOW), false);
  assert.equal(deadlinePassed(undefined, NOW), false);
  assert.equal(deadlinePassed("잘못된 값", NOW), false);
  assert.equal(deadlinePassed("2026-12-10T03:00:01Z", NOW), false);
  assert.equal(deadlinePassed("2026-12-10T03:00:00Z", NOW), true);
  assert.equal(deadlinePassed("2026-12-09T00:00:00Z", NOW), true);
});

test("pickNextDeck: 반응이 하나도 없으면 탐색 보너스 없이 가까운 순이다", () => {
  const nearby = [mk("가", "한식", 0), mk("나", "일식", 1), mk("다", "양식", 2)];
  const deck = pickNextDeck(nearby, "신촌역", [], [{ grp: "한식", likes: 0, dislikes: 0, holds: 0 }], 10);
  assert.deepEqual(deck.map((c) => c.name), ["가", "나", "다"]);
  assert.ok(deck.every((c) => c.reason === "신촌역에서 가까운 순이에요"));
});

test("acceptsNearby: 쇼핑은 둘러볼 상점 분류만 받고 온라인 업체·시설은 뺀다", () => {
  assert.ok(acceptsNearby("shopping", mkPark("무신사 스토어 홍대", "가정,생활 > 패션 > 의류판매 > 무신사 스토어")));
  assert.ok(acceptsNearby("shopping", mkPark("아트박스 홍대점", "가정,생활 > 문구,사무용품 > 디자인문구 > 아트박스")));
  assert.ok(acceptsNearby("shopping", mkPark("롯데월드몰", "가정,생활 > 복합쇼핑몰")));
  assert.ok(acceptsNearby("shopping", mkPark("AK플라자 홍대", "가정,생활 > 백화점 > AK플라자")));
  assert.ok(!acceptsNearby("shopping", mkPark("스페이스히트", "가정,생활 > 통신판매 > 인터넷쇼핑몰")));
  assert.ok(!acceptsNearby("shopping", mkPark("와우쇼핑몰 주차장", "교통,수송 > 교통시설 > 주차장")));
  assert.ok(!acceptsNearby("shopping", mkPark("롯데월드타워몰 안내데스크", "가정,생활 > 복합쇼핑몰")));
  assert.ok(!acceptsNearby("shopping", mkPark("롯데하이마트 창동점", "가정,생활 > 전자제품 > 전자제품판매 > 롯데하이마트")));
  assert.ok(!acceptsNearby("shopping", mkPark("쇼핑몰 카페", "음식점 > 카페")));
  assert.deepEqual(parseCategory("가정,생활 > 패션 > 의류판매 > 여성의류"), { group: "의류판매", label: "패션 · 의류판매" });
  assert.equal(parseCategory("가정,생활 > 패션 > 패션잡화점 > 가방").group, "패션잡화점");
  // 백화점 안 입점 매장은 빼고 백화점 자체는 받는다
  assert.ok(!acceptsNearby("shopping", mkPark("나이키키즈 롯데백화점노원점", "가정,생활 > 패션 > 의류판매 > 아동복,유아복")));
  assert.ok(!acceptsNearby("shopping", mkPark("헌트이너웨어 잠실지하상가점", "가정,생활 > 패션 > 의류판매")));
  assert.ok(acceptsNearby("shopping", mkPark("롯데백화점 노원점", "가정,생활 > 백화점 > 롯데백화점")));
});

test("interleaveNearby: 번갈아 섞고 같은 가게는 한 번만 둔다", () => {
  const m = (name: string): Nearby => ({ name, address: "", lat: 1, lng: 2, url: null, kind_label: "", group: "" });
  const out = interleaveNearby([[m("a"), m("b"), m("c")], [m("x"), m("b")]]);
  assert.deepEqual(out.map((n) => n.name), ["a", "x", "b", "c"]);
});

test("acceptsNearby: 체험은 공방·보드게임·방탈출·포토부스만 받고 화랑·카페는 뺀다", () => {
  assert.ok(acceptsNearby("activity", mkPark("레드버튼 홍대점", "가정,생활 > 여가시설 > 보드카페 > 레드버튼")));
  assert.ok(acceptsNearby("activity", mkPark("시크릿코드", "가정,생활 > 여가시설 > 방탈출카페")));
  assert.ok(acceptsNearby("activity", mkPark("뮤즈포터리", "문화,예술 > 미술,공예 > 도자기")));
  assert.ok(acceptsNearby("activity", mkPark("순아리크", "문화,예술 > 미술,공예")));
  assert.ok(acceptsNearby("activity", mkPark("인생네컷 홍대", "문화,예술 > 사진 > 사진관,포토스튜디오 > 즉석사진 > 인생네컷")));
  assert.ok(!acceptsNearby("activity", mkPark("핸즈앤핸즈", "문화,예술 > 미술,공예 > 화랑")));
  assert.ok(!acceptsNearby("activity", mkPark("미래아트", "문화,예술 > 미술,공예 > 골동품")));
  assert.ok(!acceptsNearby("activity", mkPark("ADM갤러리", "문화,예술 > 미술,공예")));
  assert.ok(!acceptsNearby("activity", mkPark("맥스스튜디오", "문화,예술 > 사진 > 사진관,포토스튜디오")));
  assert.ok(!acceptsNearby("activity", mkPark("마라공방 강남역점", "음식점 > 중식 > 중국요리")));
  assert.ok(!acceptsNearby("activity", mkPark("벌툰", "가정,생활 > 여가시설 > 만화방 > 만화카페 > 벌툰")));
  assert.deepEqual(parseCategory("가정,생활 > 여가시설 > 보드카페 > 레드버튼"), { group: "보드카페", label: "보드카페" });
  assert.deepEqual(parseCategory("문화,예술 > 사진 > 사진관,포토스튜디오 > 즉석사진 > 인생네컷"), { group: "즉석사진", label: "포토부스" });
});

test("acceptsNearby: 문화는 공연장·전시관·미술관·박물관·서점만 받는다", () => {
  assert.ok(acceptsNearby("culture", mkPark("다리 소극장", "문화,예술 > 문화시설 > 공연장,연극극장")));
  assert.ok(acceptsNearby("culture", mkPark("브릭아트뮤지엄", "문화,예술 > 문화시설 > 전시관")));
  assert.ok(acceptsNearby("culture", mkPark("와우갤러리", "문화,예술 > 문화시설 > 미술관")));
  assert.ok(acceptsNearby("culture", mkPark("국립고궁박물관", "문화,예술 > 문화시설 > 박물관")));
  assert.ok(acceptsNearby("culture", mkPark("책익다", "문화,예술 > 도서 > 서점 > 독립서점")));
  assert.ok(!acceptsNearby("culture", mkPark("조계종출판사 불교전문서점", "문화,예술 > 도서 > 서점 > 종교서점")));
  assert.ok(!acceptsNearby("culture", mkPark("CGV 홍대", "문화,예술 > 영화,영상 > 영화관 > CGV")));
  assert.ok(!acceptsNearby("culture", mkPark("주한일본대사관 공보문화원", "문화,예술 > 문화시설 > 문화원")));
  assert.ok(!acceptsNearby("culture", mkPark("교보문고 신논현역팝업스토어", "문화,예술 > 도서 > 서점 > 교보문고")));
  assert.ok(!acceptsNearby("culture", mkPark("올리팅 영풍문고 주차장", "교통,수송 > 교통시설 > 주차장")));
  assert.ok(!acceptsNearby("culture", mkPark("아트박스 교보문고 강남점", "가정,생활 > 문구,사무용품 > 디자인문구 > 아트박스")));
  assert.deepEqual(parseCategory("문화,예술 > 문화시설 > 전시관"), { group: "전시관", label: "전시관" });
  assert.deepEqual(parseCategory("문화,예술 > 도서 > 서점 > 독립서점"), { group: "서점", label: "서점 · 독립서점" });
});

test("deferOverflow: 한 분류가 max 를 넘으면 넘는 것은 뒤로 보내고 길이는 그대로", () => {
  const m = (name: string, group: string): Nearby => ({ name, address: "", lat: 1, lng: 2, url: null, kind_label: "", group });
  const list = [m("a1", "옷"), m("a2", "옷"), m("a3", "옷"), m("a4", "옷"), m("b1", "소품"), m("a5", "옷"), m("c1", "문구")];
  const out = deferOverflow(list, 3);
  assert.equal(out.length, list.length);
  assert.deepEqual(out.map((n) => n.name), ["a1", "a2", "a3", "b1", "c1", "a4", "a5"]);
  // 분류가 비어 있으면 세지 않는다
  const none = [m("x", ""), m("y", ""), m("z", ""), m("w", "")];
  assert.deepEqual(deferOverflow(none, 2).map((n) => n.name), ["x", "y", "z", "w"]);
});

test("parseCategory: 상가는 여러 가게가 모인 곳임을 보여 주고 큰 분류는 그대로 둔다", () => {
  const r = parseCategory("가정,생활 > 상가,아케이드");
  assert.equal(r.group, "상가,아케이드");
  assert.equal(r.label, "상가 · 여러 가게가 모인 곳");
  assert.ok(r.label.length <= 40);
});

test("firstDeck: 쇼핑은 분류 쏠림을 뒤로 미루고 이유를 맞추며, 다른 종류는 pickDeck 그대로", () => {
  const m = (name: string, group: string, i: number): Nearby => ({ name, address: "", lat: 37 + i / 1000, lng: 127, url: null, kind_label: group, group });
  const found = [...Array.from({ length: 8 }, (_, i) => m(`옷${i}`, "의류판매", i)), m("소품1", "생활용품점", 9), m("소품2", "생활용품점", 10), m("문구", "문구,사무용품", 11), m("잡화1", "패션잡화점", 12), m("잡화2", "패션잡화점", 13), m("백화점", "백화점", 14)];
  const shop = firstDeck("shopping", found, "앞");
  assert.equal(shop.length, 10);
  assert.equal(shop.filter((c) => c.grp === "의류판매").length, 4); // 상한 3 + 다른 분류 6곳 뒤에 1곳만 채운다
  assert.ok(shop.filter((c) => c.reason !== "여러 종류를 보여 드리려고 골랐어요").every((c) => c.reason === SHOPPING_REASON));
  assert.ok(SHOPPING_REASON.length <= 60);
  assert.notEqual(SHOPPING_REASON, "여러 종류를 보여 드리려고 골랐어요");
  for (const k of ["restaurant", "cafe", "park"] as const) {
    assert.deepEqual(firstDeck(k, found, "앞"), pickDeck(found, "앞"), k);
  }
  assert.equal(pickDeck(found, "앞")[5].reason, "앞에서 가까운 순이에요");
});

test("nearReasonFor: 섞어 만든 종류는 섞었다고, 하나의 검색은 가까운 순이라고 한다", () => {
  for (const k of ["drink", "activity", "culture"] as const) assert.equal(nearReasonFor(k, "앞"), MIXED_REASON, k);
  for (const k of ["restaurant", "cafe", "park"] as const) assert.equal(nearReasonFor(k, "앞"), "앞에서 가까운 순이에요", k);
  assert.ok(MIXED_REASON.length <= 60);
  const m = (name: string, i: number): Nearby => ({ name, address: "", lat: 37 + i / 1000, lng: 127, url: null, kind_label: "", group: `g${i}` });
  const found = Array.from({ length: 10 }, (_, i) => m(`n${i}`, i));
  for (const k of ["drink", "activity", "culture"] as const) {
    const d = firstDeck(k, found, "앞");
    assert.equal(d.length, 10);
    assert.ok(d.filter((c) => c.reason !== "여러 종류를 보여 드리려고 골랐어요").every((c) => c.reason === MIXED_REASON), k);
  }
});

test("카드 안내: 공원은 열린 시간·시설 상태, 그 밖에는 가격·평점·영업시간, 링크가 없으면 제목 검색", () => {
  assert.match(cardNoticeFor("park", true), /열린 시간과 시설 상태/);
  assert.doesNotMatch(cardNoticeFor("park", true), /평점/);
  assert.match(cardNoticeFor("restaurant", true), /가격·평점·영업시간/);
  assert.match(cardNoticeFor("culture", false), /제목으로 검색/);
  assert.match(cardNoticeFor("park", false), /제목으로 검색/);
});

test("일정 목적에 맞는 종류를 앞에 둔다", () => {
  assert.deepEqual(kindsForPurposes(["show", "meal"]).slice(0, 3), ["restaurant", "drink", "culture"]);
  assert.deepEqual(kindsForPurposes(null), [...ADDABLE_KINDS]);
  assert.equal(kindsForPurposes(["walk"]).length, ADDABLE_KINDS.length);
});

test("식당 분류는 한식·일식·양식·중식만 3단계 학습 단위로 나눈다", () => {
  const unit = (c: string) => parseCategory(c).group;
  assert.equal(unit("음식점 > 한식 > 육류,고기"), "한식 고기");
  assert.equal(unit("음식점 > 한식 > 국수 > 칼국수"), "한식 국수·냉면");
  assert.equal(unit("음식점 > 한식 > 국밥"), "한식 국밥·탕·찌개");
  assert.equal(unit("음식점 > 한식"), "한식 기타");
  assert.equal(unit("음식점 > 일식 > 초밥,롤"), "일식 초밥·롤·회");
  assert.equal(unit("음식점 > 양식 > 이탈리안"), "양식 이탈리안");
  assert.equal(unit("음식점 > 중식 > 양꼬치"), "중식 양꼬치");
  assert.equal(unit("음식점 > 분식 > 떡볶이"), "분식");
  assert.equal(unit("음식점 > 샐러드"), "기타");
  assert.equal(unit("음식점 > 술집 > 호프"), "술집");
  assert.equal(unit("음식점 > 간식 > 제과,베이커리"), "간식");
});

test("일정까지 남은 시간: 시작 시각이 없으면 일정 날짜 0시까지, 지났으면 보여 주지 않는다", () => {
  const now = new Date("2026-12-25T00:30:00+09:00");
  assert.equal(untilStartLabel("2026-12-25", 14, now), "일정까지 13시간");
  assert.equal(untilStartLabel("2026-12-27", null, now), "일정 날짜까지 47시간");
  assert.equal(untilStartLabel("2026-12-25", null, now), null);
  assert.equal(untilStartLabel("2026-12-25", 1, now), null);
});

test("직접 고른 곳의 카드는 이유가 다르고, 같은 곳인지는 이름과 좌표로 맞춘다", () => {
  const n: Nearby = { name: "우리집 근처 식당", address: "서울", lat: 37.5, lng: 127, url: null, kind_label: "한식", group: "한식 기타" };
  assert.equal(manualCard(n).reason, "직접 고른 곳이에요");
  assert.equal(manualCard(n).grp, "한식 기타");
  assert.equal(placeKey(n), "우리집 근처 식당|37.5|127");
});

test("모두 반응: 투표자나 카드가 없으면 아니다", () => {
  assert.equal(everyoneReacted([{ reacted: 3 }, { reacted: 3 }], 3), true);
  assert.equal(everyoneReacted([{ reacted: 3 }, { reacted: 2 }], 3), false);
  assert.equal(everyoneReacted([], 3), false);
  assert.equal(everyoneReacted([{ reacted: 0 }], 0), false);
});
