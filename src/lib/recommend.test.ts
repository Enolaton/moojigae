import assert from "node:assert/strict";
import { test } from "node:test";
import { PURPOSES } from "./outings.ts";
import { BUDGET_BANDS } from "./profile.ts";
import {
  adjustWeights,
  affinity,
  ageBandOf,
  BUDGET_CAP,
  BUDGET_LOOSE_BAND,
  BUDGET_TIGHT_BAND,
  budgetScore,
  congestionScore,
  DISLIKE_VETO,
  overBudgetPenalty,
  PURPOSE_INTERESTS,
  purposeScore,
  scorePlaces,
  shortlist,
  ticketOf,
  vetoedBy,
  weatherBlocked,
  weatherScore,
  WEIGHTS,
  type EngineInput,
  type PlaceInfo,
  type Person,
  spreadTop,
  scoreCheckedFirst,
} from "./recommend.ts";

function place(over: Partial<PlaceInfo> & { id: number }): PlaceInfo {
  return {
    name: `장소${over.id}`,
    category: "발달상권",
    tags: [],
    congest_lvl: "보통",
    cmrcl_age_rate: { "10": 5, "20": 30, "30": 30, "40": 20, "50": 10, "60": 5 },
    cmrcl_by_category: [
      { cnt: 50, lrg: "음식·음료", mid: "한식" },
      { cnt: 30, lrg: "음식·음료", mid: "제과/커피/패스트푸드" },
      { cnt: 20, lrg: "유통", mid: "할인점/슈퍼마켓" },
    ],
    pay_cnt: 100,
    pay_amt_min: 3_000_000,
    pay_amt_max: 3_400_000,
    temp: 18,
    precipitation: 0,
    precpt_type: "없음",
    pm10: 30,
    pm25: 15,
    air_idx: "좋음",
    weather_alerts: [],
    ...over,
  };
}

function person(over: Partial<Person> & { id: string }): Person {
  return { age_band: "30", likes: [], dislikes: [], mood: "calm", tolerance: "normal", ...over };
}

const base = (places: PlaceInfo[], people: Person[], extra: Partial<EngineInput> = {}): EngineInput => ({
  groupType: "friends",
  budgetBand: 3,
  purposes: [],
  people,
  places,
  ...extra,
});

test("가중치는 유형마다 합이 1이다", () => {
  for (const w of Object.values(WEIGHTS)) {
    assert.ok(Math.abs(Object.values(w).reduce((a, b) => a + b, 0) - 1) < 1e-9);
  }
});

test("혼잡도: 여유 1, 붐빔 0, 모르면 null", () => {
  assert.equal(congestionScore("여유"), 1);
  assert.equal(congestionScore("붐빔"), 0);
  assert.ok(Math.abs((congestionScore("보통") as number) - 2 / 3) < 1e-9);
  assert.equal(congestionScore(null), null);
  assert.equal(congestionScore("???"), null);
});

test("연령대는 10년 단위이고 10~60 사이로 묶는다", () => {
  assert.equal(ageBandOf(1996, 2026), "30");
  assert.equal(ageBandOf(2015, 2026), "10");
  assert.equal(ageBandOf(1940, 2026), "60");
});

test("취향 어울림: 공원·카페·맛집", () => {
  const park = place({ id: 1, category: "공원", tags: ["공원"], cmrcl_by_category: null });
  assert.equal(affinity("공원·산책", park), 1);
  assert.equal(affinity("카페", park), 0.3); // 결제 정보가 없으면 낮은 기본값
  const street = place({ id: 2 });
  assert.equal(affinity("공원·산책", street), 0.2);
  assert.ok(affinity("카페", street) > 0.9); // 커피 비중 30% / 20%
  assert.equal(affinity("맛집", street), 0.8 / 0.5 > 1 ? 1 : 0.8 / 0.5);
});

test("목적 점수: 고른 목적에 맞는 곳이 높고, 여러 개면 평균, 없으면 골고루", () => {
  const park = place({ id: 1, category: "공원", tags: ["공원"], cmrcl_by_category: null });
  const street = place({ id: 2 });
  assert.equal(purposeScore(["walk"], park), 1);
  assert.equal(purposeScore(["walk"], street), 0.2);
  assert.ok(purposeScore(["cafe"], street) > purposeScore(["cafe"], park));
  // 두 목적을 고르면 목적별 점수의 평균이다.
  const both = purposeScore(["walk", "cafe"], park);
  assert.equal(both, (purposeScore(["walk"], park) + purposeScore(["cafe"], park)) / 2);
  // 고르지 않거나 모르는 값뿐이면 골고루 기준을 쓰고, 0~1 안이다.
  const general = purposeScore([], street);
  assert.equal(purposeScore(["nope"], street), general);
  assert.ok(general >= 0 && general <= 1);
});

test("목적 점수: 그날 행사가 있으면 행사로 판단하고, 행사 정보가 없으면 상권 어림을 쓴다", () => {
  const street = place({ id: 2 });
  const withShow = (n: number) => ({ ...street, events: { show: n, culture: 0, activity: 0 } });
  assert.equal(purposeScore(["show"], withShow(0)), 0); // 공연이 없는 날은 공연에 맞지 않는다
  assert.equal(purposeScore(["show"], withShow(1)), 1 / 3);
  assert.equal(purposeScore(["show"], withShow(5)), 1); // 3건 이상이면 만점
  assert.equal(purposeScore(["show"], street), affinity("영화·공연", street)); // 행사 정보 없음
  // 전시는 고궁 같은 상권·분류 어림도 함께 본다
  const palace = place({ id: 3, category: "고궁·문화유산", events: { show: 0, culture: 0, activity: 0 } });
  assert.equal(purposeScore(["culture"], palace), 0.9);
});

test("목적 값은 엔진과 입력 화면이 같다", () => {
  assert.deepEqual(Object.keys(PURPOSE_INTERESTS).sort(), PURPOSES.map((p) => p.value).sort());
});

test("예산대: 5단계 상한이 오름차순이고 예산 표기와 같다", () => {
  const caps = BUDGET_BANDS.map((b) => BUDGET_CAP[b.value]);
  assert.equal(caps.length, 5);
  assert.deepEqual(caps, [20000, 40000, 70000, 100000, 200000]);
  assert.deepEqual([...caps].sort((a, b) => a - b), caps);
  assert.ok(BUDGET_TIGHT_BAND < BUDGET_LOOSE_BAND);
});

test("날씨: 비 오면 야외만 제외하고, 실내 중심은 그대로 둔다", () => {
  const rainyPark = place({ id: 1, category: "공원", precpt_type: "비" });
  const rainyStreet = place({ id: 2, precpt_type: "비" });
  assert.equal(weatherBlocked(rainyPark), "비·눈이 와요");
  assert.equal(weatherBlocked(rainyStreet), null);
  assert.equal(weatherBlocked(place({ id: 3, category: "공원", pm10: 120 })), "미세먼지가 나빠요");
  assert.equal(weatherBlocked(place({ id: 4, category: "공원", weather_alerts: [{}] })), "기상특보가 있어요");
  assert.equal(weatherScore(place({ id: 5 })), 0.8);
  assert.equal(weatherScore(place({ id: 6, category: "공원", temp: 18 })), 1);
  assert.equal(weatherScore(place({ id: 7, category: "공원", temp: -3 })), 0);
});

test("미세먼지 예보와 거친 예보(weather_soft·air_soft)는 서로 간섭하지 않는다", () => {
  // 예보통보 나쁨/매우나쁨은 중기 날씨 예보(weather_soft)와 함께여도 야외 장소를 제외한다.
  assert.equal(weatherBlocked(place({ id: 1, category: "공원", air_idx: "나쁨", weather_soft: true })), "미세먼지가 나빠요");
  assert.equal(weatherBlocked(place({ id: 2, category: "공원", air_idx: "매우나쁨", temp: null })), "미세먼지가 나빠요");
  assert.equal(weatherBlocked(place({ id: 3, air_idx: "매우나쁨" })), null);

  // 주간예보 높음(air_soft)은 야외 장소를 제외하지 않고 점수만 낮춘다.
  const weeklyHighPark = place({ id: 4, category: "공원", temp: 18, air_idx: "높음", air_soft: true });
  assert.equal(weatherBlocked(weeklyHighPark), null);
  assert.equal(weatherScore(weeklyHighPark), 0.35);
  // 기온이 없어도(날씨 예보 off, 미세먼지만 반영) 야외 점수가 낮아진다.
  assert.equal(weatherScore(place({ id: 5, category: "공원", temp: null, air_idx: "높음", air_soft: true })), 0.35);
  // 주간예보 낮음은 점수를 깎지 않는다.
  assert.equal(weatherScore(place({ id: 6, category: "공원", temp: 18, air_idx: "낮음", air_soft: true })), 1);
  // 주간예보(air_soft)가 켜져 있어도 단기 비 예보(weather_soft 없음)는 여전히 야외를 제외한다.
  assert.equal(weatherBlocked(place({ id: 7, category: "공원", precpt_type: "비", air_idx: "높음", air_soft: true })), "비·눈이 와요");
  // 중기 비 예보(weather_soft)는 야외를 제외하지 않고 0.2점을 유지한다.
  assert.equal(weatherBlocked(place({ id: 8, category: "공원", precpt_type: "비", weather_soft: true, air_idx: "높음", air_soft: true })), null);
  assert.equal(weatherScore(place({ id: 8, category: "공원", precpt_type: "비", weather_soft: true, air_idx: "높음", air_soft: true })), 0.2);
});

test("예산: 결제 1건당 평균이 상한 안이면 1, 넘으면 줄고, 정보가 없으면 null", () => {
  const p = place({ id: 1 }); // (3.0M+3.4M)/2/100 = 32,000원
  assert.equal(ticketOf(p), 32000);
  assert.equal(budgetScore(p, 2), 1);
  assert.ok((budgetScore(p, 1) as number) < 1);
  assert.equal(budgetScore(place({ id: 2, pay_cnt: null }), 2), null);
});

test("예산: 상한을 넘으면 가파르게 깎이고, 결제 건수가 적은 곳은 평균을 믿지 않는다", () => {
  const p = place({ id: 1, pay_amt_min: 7_600_000, pay_amt_max: 8_200_000 }); // 79,000원
  assert.equal(ticketOf(p), 79000);
  const over = budgetScore(p, 3) as number; // 상한 7만원 → 약 13% 초과
  assert.ok(over < 0.7 && over > 0.5, String(over));
  assert.equal(budgetScore(place({ id: 2, pay_amt_min: 9_400_000, pay_amt_max: 9_400_000 }), 3), 0); // 9.4만원(상한의 4/3 이상) → 0점
  // 5건짜리 표본(평균 7천원)은 정보 없음으로 본다.
  const thin = place({ id: 3, pay_cnt: 5, pay_amt_min: 30_000, pay_amt_max: 40_000 });
  assert.equal(ticketOf(thin), null);
  assert.equal(budgetScore(thin, 1), null);
});

test("예산 초과 감점: 넘은 비율의 0.2배를 총점에서 빼고 0.1을 넘지 않는다", () => {
  const at = (total: number) => place({ id: 1, pay_amt_min: total, pay_amt_max: total }); // 결제 100건
  assert.equal(overBudgetPenalty(at(7_000_000), 3), 0); // 정확히 상한
  assert.ok(Math.abs(overBudgetPenalty(at(7_700_000), 3) - 0.02) < 1e-9); // 10% 초과
  assert.equal(overBudgetPenalty(at(20_000_000), 3), 0.1); // 상한
  assert.equal(overBudgetPenalty(place({ id: 2, pay_cnt: null }), 3), 0);
  // 같은 조건이면 예산을 넘는 곳이 점수에서 밀린다.
  const people = [person({ id: "a" })];
  const r = scorePlaces(base([place({ id: 1 }), place({ id: 2, pay_amt_min: 8_500_000, pay_amt_max: 8_500_000 })], people, { budgetBand: 3 })).ranked;
  assert.equal(r[0].place_id, 1);
});

test("목적 대표: 고른 목적에 맞는 곳이 상위 3곳에 없으면 점수 차이가 작은 대표를 올린다", () => {
  const street = (id: number) => place({ id, congest_lvl: "여유" });
  const park = place({ id: 9, category: "공원", congest_lvl: "보통" });
  const places = [street(1), street(2), street(3), park];
  const people = [person({ id: "a" })];
  const none = scorePlaces(base(places, people, { purposes: [] })).ranked.map((r) => r.place_id);
  const walk = scorePlaces(base(places, people, { purposes: ["walk"] })).ranked.map((r) => r.place_id);
  assert.ok(walk.slice(0, 3).includes(9), `walk: ${walk}`);
  assert.equal(walk.length, none.length);
  // 대표가 점수 한도 밖이면 올리지 않는다.
  const farPark = place({ id: 9, category: "공원", congest_lvl: "붐빔", cmrcl_age_rate: { "10": 0, "20": 0, "30": 0, "40": 0, "50": 0, "60": 100 } });
  const kept = scorePlaces(base([street(1), street(2), street(3), farPark], people, { purposes: ["walk"], weightsOverride: { C: 0.5, A: 0.5, P: 0, D: 0, W: 0, B: 0 } })).ranked.map((r) => r.place_id);
  assert.ok(!kept.slice(0, 3).includes(9), `kept: ${kept}`);
});

test("목적 대표: 식사·카페만 골랐을 때는 순서를 바꾸지 않는다", () => {
  const places = [place({ id: 1 }), place({ id: 2 }), place({ id: 3 }), place({ id: 4, category: "공원" })];
  const r = scorePlaces(base(places, [person({ id: "a" })], { purposes: ["meal", "cafe"] })).ranked;
  for (let i = 1; i < r.length; i++) assert.ok(r[i - 1].score >= r[i].score);
});

test("비선호가 뚜렷한 장소는 한 명만 싫어해도 제외한다", () => {
  const park = place({ id: 1, category: "공원", tags: ["공원"] });
  const street = place({ id: 2 });
  const r = scorePlaces(base([park, street], [person({ id: "a" }), person({ id: "b", dislikes: ["공원·산책"] })]));
  assert.deepEqual(r.ranked.map((x) => x.place_id), [2]);
  assert.equal(r.excluded.dislike, 1);
});

test("취향 어울림: 쇼핑은 편의점·슈퍼·미용서비스를 빼고 의류·패션잡화·화장품·백화점만 본다", () => {
  // P03 재현: 잠실새내역처럼 편의점·할인점/슈퍼마켓·미용서비스만 있는 역세권은 쇼핑 장소가 아니다.
  const station = place({
    id: 1,
    cmrcl_by_category: [
      { lrg: "음식·음료", mid: "한식", cnt: 500 },
      { lrg: "유통", mid: "편의점", cnt: 256 },
      { lrg: "유통", mid: "할인점/슈퍼마켓", cnt: 245 },
      { lrg: "패션·뷰티", mid: "미용서비스", cnt: 14 },
    ],
  });
  assert.equal(affinity("쇼핑", station), 0);
  // 의복·패션잡화·화장품 비중이 5% 이상이면 뚜렷한 쇼핑 상권(1.0)이다.
  const fashionHub = place({
    id: 2,
    cmrcl_by_category: [
      { lrg: "음식·음료", mid: "기타요식", cnt: 900 },
      { lrg: "패션·뷰티", mid: "의복/의류", cnt: 35 },
      { lrg: "패션·뷰티", mid: "패션/잡화", cnt: 20 },
      { lrg: "패션·뷰티", mid: "화장품", cnt: 5 },
    ],
  });
  assert.equal(affinity("쇼핑", fashionHub), 1);
  // 쇼핑 비선호 1명이 있는 4인 가족(P03 조건)에서 편의점 위주 역세권은 쇼핑 감점을 받지 않고, 실제 패션 상권만 감점된다.
  const family = [
    person({ id: "a", age_band: "40", likes: ["공원·산책", "맛집"], dislikes: ["쇼핑"], mood: "calm" }),
    person({ id: "b", age_band: "40", likes: ["맛집"], mood: "calm" }),
    person({ id: "c", age_band: "60", likes: ["공원·산책"], mood: "calm" }),
    person({ id: "d", age_band: "10", likes: ["액티비티"], mood: "lively" }),
  ];
  const noDislike = family.map((m) => ({ ...m, dislikes: [] }));
  const stationNoDislike = scorePlaces(base([station], noDislike, { groupType: "family", purposes: ["walk", "meal"] })).ranked[0].parts.P;
  const stationWithDislike = scorePlaces(base([station], family, { groupType: "family", purposes: ["walk", "meal"] })).ranked[0].parts.P;
  assert.equal(stationWithDislike, stationNoDislike);
  const hubNoDislike = scorePlaces(base([fashionHub], noDislike, { groupType: "family", purposes: ["walk", "meal"] })).ranked[0].parts.P as number;
  const hubWithDislike = scorePlaces(base([fashionHub], family, { groupType: "family", purposes: ["walk", "meal"] })).ranked[0].parts.P as number;
  assert.ok(hubWithDislike < hubNoDislike, `${hubWithDislike} < ${hubNoDislike}`);
});

test("결제 비중으로 어림하는 비선호(쇼핑 등)는 번화가를 후보에서 빼지 않고 점수만 깎는다", () => {
  // 쇼핑 업종 결제가 몰린 번화가는 쇼핑 어울림이 1.0 이어도 후보에 남는다
  const busy = place({ id: 1, cmrcl_by_category: [{ lrg: "유통", mid: "백화점", cnt: 100 }, { lrg: "음식", mid: "한식", cnt: 50 }] });
  assert.ok(affinity("쇼핑", busy) >= DISLIKE_VETO);
  assert.equal(vetoedBy([person({ id: "a", dislikes: ["쇼핑"] })], busy), null);
  const r = scorePlaces(base([busy, place({ id: 2 })], [person({ id: "a", dislikes: ["쇼핑"] })]));
  assert.equal(r.ranked.length, 2);
  assert.equal(r.excluded.dislike, 0);
  // 같은 사람이 쇼핑을 싫어하지 않을 때보다 취향 점수는 낮다
  const likes = scorePlaces(base([busy], [person({ id: "a" })])).ranked[0].parts.P as number;
  const dislikes = scorePlaces(base([busy], [person({ id: "a", dislikes: ["쇼핑"] })])).ranked[0].parts.P as number;
  assert.ok(dislikes < likes, `${dislikes} < ${likes}`);
  // 분류·태그로 정해지는 항목(공원·산책, 전시·미술관, 서점·도서관, 야경)은 그대로 후보에서 뺀다
  const night = place({ id: 3, tags: ["야경"] });
  assert.ok(vetoedBy([person({ id: "a", dislikes: ["야경"] })], night));
});

test("비 오는 날 야외 장소는 후보에서 빠진다", () => {
  const park = place({ id: 1, category: "공원", precpt_type: "눈" });
  const r = scorePlaces(base([park, place({ id: 2 })], [person({ id: "a" })]));
  assert.deepEqual(r.ranked.map((x) => x.place_id), [2]);
  assert.equal(r.excluded.weather, 1);
});

test("좋아하는 것이 맞는 장소가 위로 온다", () => {
  const cafeStreet = place({
    id: 1,
    cmrcl_by_category: [{ cnt: 90, lrg: "음식·음료", mid: "제과/커피/패스트푸드" }, { cnt: 10, lrg: "유통" }],
  });
  const shopStreet = place({
    id: 2,
    cmrcl_by_category: [{ cnt: 10, lrg: "음식·음료", mid: "한식" }, { cnt: 90, lrg: "유통" }],
  });
  const r = scorePlaces(base([shopStreet, cafeStreet], [person({ id: "a", likes: ["카페"] })]));
  assert.equal(r.ranked[0].place_id, 1);
  assert.ok(r.ranked[0].score > r.ranked[1].score);
});

test("이동: '적게 움직임'의 허용 시간을 넘는 장소는 빠지고, 상관없음은 감점이 없다", () => {
  const near = place({ id: 1 });
  const far = place({ id: 2 });
  const people = [person({ id: "a", tolerance: "little" }), person({ id: "b", tolerance: "any" })];
  const travel = { 1: { a: 10, b: 120 }, 2: { a: 30, b: 10 } };
  const r = scorePlaces(base([near, far], people, { travel }));
  assert.deepEqual(r.ranked.map((x) => x.place_id), [1]);
  assert.equal(r.excluded.travel, 1);
  assert.equal(r.ranked[0].parts.D, 0.8); // a: 10분 = 허용 20분 안에서 가까운 편(0.6), b 는 120분이어도 감점 없음(1)
  assert.equal(r.ranked[0].max_minutes, 120);
  assert.ok(r.used.includes("D"));
});

test("이동: 보통은 45분을 넘는 만큼 점수가 깎인다", () => {
  const a = place({ id: 1 });
  const b = place({ id: 2 });
  const people = [person({ id: "p", tolerance: "normal" })];
  const r = scorePlaces(base([a, b], people, { travel: { 1: { p: 30 }, 2: { p: 67.5 } } }));
  assert.equal(r.ranked[0].place_id, 1);
  assert.equal(r.ranked.find((x) => x.place_id === 2)?.parts.D, 0.1); // 67.5분: 가까움 0.2 × (1 − 초과 0.5)
});

test("이동 정보가 일부 장소에만 있으면 이동 항목을 빼고 비교한다", () => {
  const people = [person({ id: "p" })];
  const r = scorePlaces(base([place({ id: 1 }), place({ id: 2 })], people, { travel: { 1: { p: 20 }, 2: { p: null } } }));
  assert.ok(!r.used.includes("D"));
  assert.ok(r.ranked.every((x) => x.parts.D === undefined && x.max_minutes === null || x.place_id === 1));
});

test("정보가 없는 항목은 중립 0.5(혼잡도는 항목째 제외)로 두고, 점수는 0~1 이다", () => {
  const sparse = place({ id: 1, congest_lvl: null, cmrcl_age_rate: null, pay_cnt: null, cmrcl_by_category: null });
  const r = scorePlaces(base([sparse], [person({ id: "a" })]));
  const s = r.ranked[0];
  assert.equal(s.parts.C, undefined); // 혼잡도 근거가 어디에도 없으면 항목째 뺀다
  assert.ok(!r.used.includes("C"));
  assert.equal(s.parts.A, 0.5);
  assert.equal(s.parts.B, 0.5);
  assert.ok(s.score >= 0 && s.score <= 1);
});

test("점수가 같으면 장소 번호 순이고, 추천 근거는 점수가 높은 항목에서 최대 3개", () => {
  const r = scorePlaces(base([place({ id: 9 }), place({ id: 3 })], [person({ id: "a" })]));
  assert.deepEqual(r.ranked.map((x) => x.place_id), [3, 9]);
  assert.ok(r.ranked[0].reasons.length <= 3);
});

test("shortlist: 이동을 뺀 점수 상위 k곳만 고른다", () => {
  const places = [1, 2, 3, 4].map((id) => place({ id, congest_lvl: id === 4 ? "붐빔" : "여유" }));
  const picked = shortlist(base(places, [person({ id: "a" })]), 2);
  assert.equal(picked.length, 2);
  assert.ok(!picked.some((p) => p.id === 4));
});

test("shortlist: 가까운 자리를 두면 점수에서 밀리는 가까운 곳도 후보에 들어온다(중복 없이 k곳)", () => {
  const places = [1, 2, 3, 4, 5].map((id) => place({ id, congest_lvl: id >= 4 ? "붐빔" : "여유" }));
  const travel = Object.fromEntries([60, 60, 60, 10, 20].map((m, i) => [i + 1, { a: m }]));
  const input = base(places, [person({ id: "a" })], { travel });
  const ids = (k: number, near: number) => shortlist(input, k, near).map((p) => p.id).sort();
  assert.deepEqual(ids(3, 2), [1, 4, 5].sort());
  // 가까운 곳이 점수 상위와 겹쳐도 k곳을 채운다.
  assert.equal(new Set(ids(4, 4)).size, 4);
});

test("shortlist: 비선호로 빠진 곳은 가까워도 넣지 않고, 모두 '상관없음'이면 점수순 그대로다", () => {
  const places = [1, 2, 3].map((id) => place({ id, congest_lvl: id === 3 ? "붐빔" : "여유" }));
  const travel = { 1: { a: 60 }, 2: { a: 60 }, 3: { a: 5 } };
  const any = base(places, [person({ id: "a", tolerance: "any" })], { travel });
  assert.deepEqual(shortlist(any, 2, 1).map((p) => p.id).sort(), [1, 2]);
  const little = base(places, [person({ id: "a", tolerance: "little" })], { travel: { 1: { a: 60 }, 2: { a: 15 }, 3: { a: 5 } } });
  assert.ok(!shortlist(little, 2, 2).some((p) => p.id === 1));
  // 가장 가까워도 비선호가 뚜렷한 곳은 가까운 자리로 되살아나지 않는다.
  const park = place({ id: 4, category: "공원", tags: ["공원"] });
  const disliked = base([...places, park], [person({ id: "a", dislikes: ["공원·산책"] })], { travel: { ...travel, 4: { a: 1 } } });
  assert.ok(!shortlist(disliked, 3, 2).some((p) => p.id === 4));
});

test("후보가 없으면 빈 결과", () => {
  const r = scorePlaces(base([], [person({ id: "a" })]));
  assert.deepEqual(r.ranked, []);
});

// ---------------------------------------------------------------- 조건에 따른 가중치 조정

const sum = (w: Record<string, number>) => Object.values(w).reduce((a, b) => a + b, 0);

function adjInput(over: Partial<Pick<EngineInput, "groupType" | "budgetBand">> & { people?: Person[] } = {}) {
  const ppl = over.people ?? [
    { id: "a", age_band: "20", likes: ["카페", "맛집"], dislikes: [], mood: "new", tolerance: "normal" } as Person,
    { id: "b", age_band: "30", likes: ["카페"], dislikes: [], mood: "new", tolerance: "normal" } as Person,
  ];
  return { groupType: over.groupType ?? "friends", budgetBand: over.budgetBand ?? 3, purposes: [] as string[], people: ppl };
}

/** 이동 '보통'만 있을 때의 가중치: D 를 2배 한 뒤 합이 1 이 되게 맞춘 값 */
const withDoubleD = (() => {
  const w = { ...WEIGHTS.friends, D: WEIGHTS.friends.D * 2 };
  const total = sum(w);
  for (const k of Object.keys(w) as (keyof typeof w)[]) w[k] = Math.round((w[k] / total) * 1000) / 1000;
  return w;
})();

test("평범한 조건(이동 '보통')이면 이동 비중만 2배이고 화면에 알릴 조정 내역은 없다", () => {
  const r = adjustWeights(adjInput());
  assert.deepEqual(r.adjustments, []);
  assert.deepEqual(r.weights, withDoubleD);
});

test("이동을 적게 하고 싶은 사람이 있으면 이동 비중이 오르고 합은 1 이다", () => {
  const people = adjInput().people.map((p, i) => (i === 0 ? { ...p, tolerance: "little" as const } : p));
  const r = adjustWeights(adjInput({ people }));
  assert.ok(r.weights.D > WEIGHTS.friends.D);
  assert.ok(Math.abs(sum(r.weights) - 1) < 0.01);
  assert.equal(r.adjustments.find((a) => a.part === "D")?.factor, 2);
  // '적게'와 '보통'이 섞여도 2배가 겹쳐 4배가 되지 않는다.
  assert.deepEqual(r.weights, withDoubleD);
});

test("모두 이동이 상관없어도 이동 비중은 바꾸지 않는다(점수가 모두 같아 의미가 없다)", () => {
  const people = adjInput().people.map((p) => ({ ...p, tolerance: "any" as const }));
  assert.deepEqual(adjustWeights(adjInput({ people })).weights, WEIGHTS.friends);
});

test("예산대에 따라 예산 비중이 오르내린다", () => {
  assert.ok(adjustWeights(adjInput({ budgetBand: 1 })).weights.B > WEIGHTS.friends.B);
  assert.ok(adjustWeights(adjInput({ budgetBand: 5 })).weights.B < WEIGHTS.friends.B);
});

test("취향을 아무도 고르지 않으면 취향 비중이 내려가고, 자세히 고르면 올라간다", () => {
  const none = adjInput().people.map((p) => ({ ...p, likes: [], dislikes: [] }));
  assert.ok(adjustWeights(adjInput({ people: none })).weights.P < WEIGHTS.friends.P);
  const many = adjInput().people.map((p) => ({ ...p, likes: ["카페", "맛집", "쇼핑"], dislikes: ["야경", "액티비티"] }));
  assert.ok(adjustWeights(adjInput({ people: many })).weights.P > WEIGHTS.friends.P);
});

test("한적하게를 고른 사람이 있으면 혼잡도 비중이 오르고, 모두 활기차게면 내려간다", () => {
  const calm = adjInput().people.map((p, i) => (i === 0 ? { ...p, mood: "calm" } : p));
  assert.ok(adjustWeights(adjInput({ people: calm })).weights.C > WEIGHTS.friends.C);
  const lively = adjInput().people.map((p) => ({ ...p, mood: "lively" }));
  assert.ok(adjustWeights(adjInput({ people: lively })).weights.C < WEIGHTS.friends.C);
});

test("날씨·연령대 비중은 조건이 어떻든 비율이 바뀌지 않고 나머지와 함께 정규화만 된다", () => {
  const people = adjInput().people.map((p, i) => ({ ...p, age_band: i === 0 ? "10" : "50" }));
  const r = adjustWeights(adjInput({ people }));
  assert.deepEqual(r.adjustments, []);
  assert.deepEqual(r.weights, withDoubleD);
});

test("점수에 쓰지 않은 항목은 비중을 조정했다고 알리지 않는다(혼잡도 관측이 없을 때 한적하게를 골라도)", () => {
  const calm = [person({ id: "a", mood: "calm" })];
  const none = scorePlaces(base([place({ id: 1, congest_lvl: null }), place({ id: 2, congest_lvl: null })], calm));
  assert.ok(!none.used.includes("C"));
  assert.ok(!none.adjustments.some((a) => a.part === "C"));
  const some = scorePlaces(base([place({ id: 1 }), place({ id: 2 })], calm));
  assert.ok(some.used.includes("C"));
  assert.ok(some.adjustments.some((a) => a.part === "C"));
});

test("이유 문장에 개인을 가리키는 표현이 없다", () => {
  const people = adjInput().people.map((p, i) => ({ ...p, tolerance: "little" as const, mood: i === 0 ? "calm" : p.mood, likes: [], dislikes: [] }));
  const r = adjustWeights(adjInput({ people, budgetBand: 1 }));
  assert.equal(r.adjustments.length, 4);
  for (const a of r.adjustments) assert.ok(!/(님|사람이|[a-z0-9-]{8,})/.test(a.reason), a.reason);
});

test("weightsOverride 를 주면 조건 조정 없이 그 가중치를 쓴다", () => {
  const r = scorePlaces({
    groupType: "friends", budgetBand: 1, purposes: [], people: adjInput().people,
    places: [place({ id: 1 })], weightsOverride: WEIGHTS.friends,
  });
  assert.deepEqual(r.weights, WEIGHTS.friends);
  assert.deepEqual(r.adjustments, []);
});

test("scorePlaces 는 조정된 가중치를 결과에 담는다", () => {
  const r = scorePlaces({
    groupType: "friends", budgetBand: 1, purposes: [],
    people: adjInput().people,
    places: [place({ id: 1 }), place({ id: 2 })],
  });
  assert.ok(r.weights.B > WEIGHTS.friends.B);
  assert.equal(r.adjustments[0].part, "B");
});

// ---- 혼잡도 점수

import { eventKindOf, eventKindsFor, placeCongestion } from "./recommend.ts";
import { isOverlapping, OVERLAP_PAIRS } from "./place-overlaps.ts";

test("혼잡도 점수: 평균 단계(congest_avg)가 있으면 그것으로, 없으면 현재 단계로 낸다", () => {
  assert.ok(Math.abs((placeCongestion({ congest_lvl: "보통", congest_avg: 1 }) as number) - (1 - 1 / 3)) < 1e-9);
  assert.equal(placeCongestion({ congest_lvl: "붐빔" }), 0);
  assert.equal(placeCongestion({ congest_lvl: null }), null);
});

test("혼잡도: 일부 장소에만 근거가 없으면 그 장소만 중립 0.5 로 두고 항목은 쓴다", () => {
  const known = place({ id: 1, congest_lvl: "여유", congest_avg: 0, congest_days: 4 });
  const unknown = place({ id: 2, congest_lvl: null, congest_avg: null });
  const r = scorePlaces(base([known, unknown], [person({ id: "a" })]));
  assert.ok(r.used.includes("C"));
  assert.equal(r.ranked.find((x) => x.place_id === 1)?.parts.C, 1);
  assert.equal(r.ranked.find((x) => x.place_id === 2)?.parts.C, 0.5);
});

test("혼잡도 설명: 누적 추정이면 기준 문구와 관측 일수를, 아니면 현재 단계를 보여 준다", () => {
  const est = place({ id: 1, congest_lvl: "여유", congest_avg: 0, congest_days: 4 });
  const r = scorePlaces({ ...base([est], [person({ id: "a" })]), congestNote: "토요일 14~18시" });
  const line = r.ranked[0].reasons.find((x) => x.includes("혼잡도"));
  assert.equal(line, "토요일 14~18시 혼잡도는 ‘여유’예요 (같은 요일 4일 관측).");
  const now = place({ id: 1, congest_lvl: "여유" });
  const r2 = scorePlaces(base([now], [person({ id: "a" })]));
  assert.equal(r2.ranked[0].reasons.find((x) => x.includes("혼잡도")), "현재 혼잡도는 ‘여유’예요.");
});

test("날씨를 쓰지 않으면(오늘이 아닌 날짜) 비 오는 날 야외 장소도 제외하지 않고 날씨 항목을 뺀다", () => {
  const rainyPark = place({ id: 1, category: "공원", precpt_type: "비", precipitation: 2 });
  const withWeather = scorePlaces(base([rainyPark], [person({ id: "a" })]));
  assert.equal(withWeather.ranked.length, 0);
  const without = scorePlaces({ ...base([rainyPark], [person({ id: "a" })]), useWeather: false });
  assert.equal(without.ranked.length, 1);
  assert.ok(!without.used.includes("W"));
  assert.equal(without.ranked[0].parts.W, undefined);
  assert.equal(without.excluded.weather, 0);
});

test("같은 입력이면 후보 순서가 달라도 순위와 점수가 같다(무작위 요소가 없다)", () => {
  const people = [person({ id: "a", mood: "calm" })];
  const ps = [1, 2, 3, 4, 5].map((id) => place({ id, congest_lvl: id % 2 ? "여유" : "보통", pay_cnt: 100 + id * 7 }));
  const a = scorePlaces(base(ps, people)).ranked.map((r) => [r.place_id, r.score]);
  const b = scorePlaces(base([...ps].reverse(), people)).ranked.map((r) => [r.place_id, r.score]);
  const c = scorePlaces(base(ps, people)).ranked.map((r) => [r.place_id, r.score]);
  assert.deepEqual(a, b);
  assert.deepEqual(a, c);
});

test("spreadTop: 영역이 겹치는 곳은 건너뛰고 다른 곳을 먼저 고르며, 모자라면 점수 순으로 채운다", () => {
  const ranked = [1, 2, 3, 4].map((id) => ({ place_id: id }));
  const overlaps = (a: number, b: number) => (a === 1 && b === 2) || (a === 2 && b === 1);
  assert.deepEqual(spreadTop(ranked, overlaps, 3).map((r) => r.place_id), [1, 3, 4]);
  assert.deepEqual(spreadTop(ranked, overlaps, 4).map((r) => r.place_id), [1, 2, 3, 4]);
  assert.deepEqual(spreadTop(ranked.slice(0, 2), overlaps, 2).map((r) => r.place_id), [1, 2]);
  assert.deepEqual(spreadTop(ranked, () => false, 3).map((r) => r.place_id), [1, 2, 3]);
});

test("겹침 목록: 순서와 상관없이 찾고, 모르는 곳·같은 곳은 겹침이 아니다", () => {
  assert.equal(isOverlapping("POI005", "POI119"), true); // 잠실 관광특구 ⊃ 잠실역(중심 거리 약 2km)
  assert.equal(isOverlapping("POI119", "POI005"), true);
  assert.equal(isOverlapping("POI007", "POI055"), true); // 홍대 관광특구 ⊃ 홍대입구역(2호선)
  assert.equal(isOverlapping("POI007", "POI005"), false);
  assert.equal(isOverlapping("POI005", "POI005"), false);
  assert.equal(isOverlapping(null, "POI005"), false);
  assert.equal(OVERLAP_PAIRS.length, 16);
});

test("행사 분류를 전시·공연·체험으로 묶는다", () => {
  for (const c of ["콘서트", "클래식", "뮤지컬/오페라", "연극", "국악", "무용", "영화"]) assert.equal(eventKindOf(c), "show", c);
  assert.equal(eventKindOf("전시/미술"), "culture");
  assert.equal(eventKindOf("축제-문화/예술"), "culture");
  assert.equal(eventKindOf("축제-전통/역사"), "culture");
  assert.equal(eventKindOf("교육/체험"), "activity");
  assert.equal(eventKindOf("축제-관광/체육"), "activity");
  assert.equal(eventKindOf("축제-자연/경관"), "activity");
  assert.equal(eventKindOf("기타"), null);
  assert.equal(eventKindOf("축제"), null);
  assert.equal(eventKindOf(null), null);
  assert.equal(eventKindOf(""), null);
});

test("목적에 맞는 행사 분류만 보여 준다", () => {
  assert.deepEqual([...eventKindsFor(["meal"])!], []);
  assert.deepEqual([...eventKindsFor(["meal", "cafe"])!], []);
  assert.deepEqual([...eventKindsFor(["walk", "shopping"])!], []);
  assert.equal(eventKindsFor([]), null); // 골고루: 분류를 가리지 않는다
  assert.deepEqual([...eventKindsFor(["culture"])!], ["culture"]);
  assert.deepEqual([...eventKindsFor(["show"])!], ["show"]);
  assert.deepEqual([...eventKindsFor(["meal", "activity"])!].sort(), ["activity"]);
  assert.deepEqual([...eventKindsFor(["culture", "show"])!].sort(), ["culture", "show"]);
});

test("예산: 상한과 같으면 안에 있다고 말하고, 조금이라도 넘으면 말하지 않는다", () => {
  const paid = (won: number) => place({ id: 1, pay_cnt: 100, pay_amt_min: won * 100, pay_amt_max: won * 100 });
  const reasons = (won: number) => scorePlaces(base([paid(won)], [person({ id: "a" })], { budgetBand: 1 })).ranked[0].reasons.join(" ");
  assert.match(reasons(20_000), /예산\(20,000원 이하\) 안에/);
  assert.doesNotMatch(reasons(22_000), /예산/);
});

test("날씨: 기온 자료가 없는 야외 장소는 날씨가 괜찮다고 말하지 않는다", () => {
  const park = (temp: number | null) => scorePlaces(base([place({ id: 1, category: "공원", temp })], [person({ id: "a" })])).ranked[0].reasons.join(" ");
  assert.match(park(20), /날씨가 괜찮아요/);
  assert.doesNotMatch(park(null), /날씨/);
});

test("이동: '적게'는 다른 사람의 조회가 실패해도 아는 시간으로 제외한다", () => {
  const people = [person({ id: "a", tolerance: "little" }), person({ id: "b" })];
  const r = scorePlaces(base([place({ id: 1 }), place({ id: 2 })], people, { travel: { 1: { a: 10, b: 10 }, 2: { a: 90, b: null } } }));
  assert.deepEqual(r.ranked.map((x) => x.place_id), [1]);
  assert.equal(r.excluded.travel, 1);
});

test("이동: 확인한 곳이 있으면 '적게' 조건을 확인하지 못한 곳은 뺀다", () => {
  const people = [person({ id: "a", tolerance: "little" })];
  const travel = { 1: { a: 10 }, 2: { a: null } };
  const r = scoreCheckedFirst({ ...base([place({ id: 1 }), place({ id: 2 })], people), travel });
  assert.deepEqual(r.ranked.map((x) => x.place_id), [1]);
  assert.ok(r.used.includes("D"));
});

test("이동: 조회가 모두 실패하면 결과를 비우지 않고 이동 항목만 뺀다", () => {
  const people = [person({ id: "a", tolerance: "little" })];
  const travel = { 1: { a: null }, 2: { a: null } };
  const r = scoreCheckedFirst({ ...base([place({ id: 1 }), place({ id: 2 })], people), travel });
  assert.equal(r.ranked.length, 2);
  assert.ok(!r.used.includes("D"));
});

test("혼잡도 문장은 받침이 있는 단계에는 '이에요'를 쓴다", () => {
  const r = scorePlaces(base([place({ id: 1, congest_lvl: "보통" })], [person({ id: "a" })]));
  assert.equal(r.ranked[0].reasons.find((x) => x.includes("혼잡도")), "현재 혼잡도는 ‘보통’이에요.");
});
