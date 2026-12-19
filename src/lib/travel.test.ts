import assert from "node:assert/strict";
import { test } from "node:test";
import {
  haversineKm,
  parseTolerance,
  parseTransitMinutes,
  parseWalkMinutes,
  pickFastest,
  toleranceLabel,
  travelFit,
  travelScore,
} from "./travel.ts";

test("허용도: 적게는 20분, 보통은 45분 안이면 감점 없음", () => {
  assert.deepEqual(travelFit(20, "little"), { excluded: false, excess: 0, closeness: 0.2 });
  assert.deepEqual(travelFit(45, "normal"), { excluded: false, excess: 0, closeness: 0.2 });
});

test("허용도: 적게 움직임은 허용을 넘으면 후보에서 뺀다", () => {
  const f = travelFit(30, "little");
  assert.equal(f.excluded, true);
  assert.equal(f.excess, 0.5);
});

test("허용도: 보통은 넘어도 빼지 않고 초과 비율만큼 감점", () => {
  const f = travelFit(67.5, "normal");
  assert.equal(f.excluded, false);
  assert.equal(f.excess, 0.5);
});

test("허용도: 상관없음은 아무리 멀어도 감점이 없다", () => {
  assert.deepEqual(travelFit(300, "any"), { excluded: false, excess: 0, closeness: 1 });
});

test("이동 적합도: 허용 안에서도 가까울수록 높고, 넘으면 더 깎이며, 상관없음은 감점이 없다", () => {
  assert.equal(travelScore([]), 1);
  assert.ok(travelFit(10, "normal").closeness > travelFit(50, "normal").closeness);
  assert.ok(travelScore([travelFit(10, "normal")]) > travelScore([travelFit(50, "normal")]));
  assert.ok(travelScore([travelFit(50, "normal")]) > travelScore([travelFit(90, "normal")]));
  assert.equal(travelScore([travelFit(300, "any"), travelFit(5, "any")]), 1);
  // 두 사람 평균
  const near = travelFit(0, "normal"); // closeness 1
  assert.equal(travelScore([near, travelFit(67.5, "normal")]), 0.55); // 67.5분: 가까움 0.2 × (1 − 초과 0.5) = 0.1, 평균 (1 + 0.1) / 2
  // 허용의 두 배 이상이면 그 사람 몫은 0
  assert.equal(travelScore([travelFit(120, "normal")]), 0);
});

test("대중교통 응답: 가장 빠른 경로를 올림해 분으로", () => {
  const body = {
    status: "OK",
    routes: [{ properties: { totalTime: 2580 } }, { properties: { totalTime: 2040 } }, { properties: { totalTime: 3840 } }],
  };
  assert.equal(parseTransitMinutes(body), 34);
});

test("대중교통 응답: 경로 없음·형식 오류는 null", () => {
  assert.equal(parseTransitMinutes({ status: "NO_RESULTS" }), null);
  assert.equal(parseTransitMinutes({ status: "OK", routes: [] }), null);
  assert.equal(parseTransitMinutes({ status: "OK", routes: [{ properties: { totalTime: "x" } }] }), null);
  assert.equal(parseTransitMinutes(null), null);
});

test("도보 응답", () => {
  assert.equal(parseWalkMinutes({ status: "OK", route: { properties: { totalTime: 1501 } } }), 26);
  assert.equal(parseWalkMinutes({ status: "SAME_POINT" }), null);
  assert.equal(parseWalkMinutes({ status: "OK", route: { properties: { totalTime: 0 } } }), null);
});

test("더 빠른 쪽을 고르고, 같으면 대중교통", () => {
  assert.deepEqual(pickFastest(20, 25), { minutes: 20, mode: "transit" });
  assert.deepEqual(pickFastest(30, 12), { minutes: 12, mode: "walk" });
  assert.deepEqual(pickFastest(10, 10), { minutes: 10, mode: "transit" });
  assert.deepEqual(pickFastest(null, 12), { minutes: 12, mode: "walk" });
  assert.equal(pickFastest(null, null), null);
});

test("직선거리: 강남역~홍대입구는 약 12km", () => {
  const km = haversineKm({ lat: 37.4979, lng: 127.0276 }, { lat: 37.5572, lng: 126.9245 });
  assert.ok(km > 11 && km < 13, String(km));
  assert.equal(haversineKm({ lat: 37.5, lng: 127 }, { lat: 37.5, lng: 127 }), 0);
});

test("허용도 값 해석", () => {
  assert.equal(parseTolerance("any"), "any");
  assert.equal(parseTolerance("far"), null);
  assert.equal(parseTolerance(null), null);
  assert.equal(toleranceLabel("little"), "적게 움직여요");
  assert.equal(toleranceLabel(null), "-");
});
