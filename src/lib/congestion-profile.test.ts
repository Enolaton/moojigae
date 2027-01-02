import assert from "node:assert/strict";
import test from "node:test";
import { dowOf, estimateCongestion, HALF_LIFE_DAYS, SHRINK_DAYS, type HourlyObs } from "./congestion-profile.ts";

// 2026-12-05 토, 12-06 일, 12-07 월, 12-08 화
const obs = (day: string, hours: number[], idx: number): HourlyObs[] => hours.map((hour) => ({ day, hour, idx }));

test("요일은 날짜 문자열로 구한다", () => {
  assert.equal(dowOf("2026-12-05"), 6);
  assert.equal(dowOf("2026-12-06"), 0);
});

test("해당 요일 관측이 없으면 null", () => {
  const r = estimateCongestion(obs("2026-12-07", [14, 15, 16], 2), { dows: [6, 0], hours: [14, 15, 16], asOf: "2026-12-08" });
  assert.equal(r, null);
});

test("같은 날 여러 시간은 한 날로 센다", () => {
  const r = estimateCongestion(obs("2026-12-05", [14, 15, 16], 1), { dows: [6], hours: [14, 15, 16], asOf: "2026-12-08" });
  assert.equal(r?.days, 1);
});

test("관측이 하나면 같은 시각 구간 전체 평균 쪽으로 약하게 끌어당긴다", () => {
  const all = [...obs("2026-12-05", [14], 3), ...obs("2026-12-07", [14], 0), ...obs("2026-12-08", [14], 0)];
  const r = estimateCongestion(all, { dows: [6], hours: [14], asOf: "2026-12-08" });
  assert.ok(r);
  // prior = (3+0+0)/3 = 1, 3일 전 토요일 값 3 의 비중 ≈ 0.86, 수축 0.35 → 같은 요일 값을 크게 훼손하지 않는다
  const w = 0.5 ** (3 / HALF_LIFE_DAYS);
  assert.ok(Math.abs(r.avg - (w * 3 + SHRINK_DAYS * 1) / (w + SHRINK_DAYS)) < 1e-9);
  assert.ok(r.avg < 3 && r.avg > 2.2);
});

test("4주치 백테스트 기준 기본 상수(반감기 14일, 수축 0.35)가 적용되어 있다", () => {
  assert.equal(HALF_LIFE_DAYS, 14);
  assert.equal(SHRINK_DAYS, 0.35);
});

test("최근 날이 더 큰 비중을 갖는다", () => {
  const old = obs("2026-10-03", [14], 0);
  const recent = obs("2026-12-05", [14], 3);
  const r = estimateCongestion([...old, ...recent], { dows: [6], hours: [14], asOf: "2026-12-08" });
  assert.ok(r && r.avg > 1.5);
});

test("서울시 단계 이름으로 바꾼다", () => {
  const rows = ["2026-11-14", "2026-11-21", "2026-11-28", "2026-12-05"].flatMap((d) => obs(d, [14], 2));
  const r = estimateCongestion(rows, { dows: [6], hours: [14], asOf: "2026-12-08" });
  assert.equal(r?.level, "약간 붐빔");
  assert.equal(r?.days, 4);
});
