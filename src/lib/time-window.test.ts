import assert from "node:assert/strict";
import { test } from "node:test";
import { hourSelectOptions, hourWindow, nowHourKst, parseHours, windowLabel } from "./time-window.ts";

test("hourWindow: 둘 다 → 시작~종료(끝 미포함)", () => {
  const w = hourWindow(14, 18);
  assert.deepEqual(w.hours, [14, 15, 16, 17]);
  assert.equal(w.basis, "range");
});

test("hourWindow: 시작만 → 3시간, 자정을 넘기면 하루 안에서 자른다", () => {
  assert.deepEqual(hourWindow(14, null).hours, [14, 15, 16]);
  assert.equal(hourWindow(14, null).basis, "start");
  assert.deepEqual(hourWindow(22, null).hours, [22, 23]);
});

test("hourWindow: 끝만 → 끝 직전 3시간", () => {
  assert.deepEqual(hourWindow(null, 20).hours, [17, 18, 19]);
  assert.equal(hourWindow(null, 20).basis, "end");
  assert.deepEqual(hourWindow(null, 2).hours, [0, 1]);
});

test("hourWindow: 둘 다 미정 → 10~20시", () => {
  const w = hourWindow(null, null);
  assert.deepEqual(w.hours, [10, 11, 12, 13, 14, 15, 16, 17, 18, 19]);
  assert.equal(w.basis, "default");
});

test("hourWindow: 종료 24(자정)도 받는다", () => {
  assert.deepEqual(hourWindow(21, 24).hours, [21, 22, 23]);
});

test("windowLabel", () => {
  assert.equal(windowLabel(14, 18), "14시~18시");
  assert.equal(windowLabel(14, null), "14시부터");
  assert.equal(windowLabel(null, 20), "20시까지");
  assert.equal(windowLabel(null, null), "시각 미정");
});

test("parseHours: 미정·정상", () => {
  assert.deepEqual(parseHours("", "", false, 0), { ok: true, start: null, end: null });
  assert.deepEqual(parseHours("14", "18", false, 0), { ok: true, start: 14, end: 18 });
  assert.deepEqual(parseHours("", "24", false, 0), { ok: true, start: null, end: 24 });
});

test("parseHours: 범위·순서 오류", () => {
  const r1 = parseHours("24", "", false, 0);
  assert.ok(!r1.ok && r1.errors.start_hour);
  const r2 = parseHours("", "0", false, 0);
  assert.ok(!r2.ok && r2.errors.end_hour);
  const r3 = parseHours("18", "18", false, 0);
  assert.ok(!r3.ok && r3.errors.end_hour);
  const r4 = parseHours("abc", "", false, 0);
  assert.ok(!r4.ok && r4.errors.start_hour);
});

test("parseHours: 오늘은 지금 '시' 이후만 (13시 10분이면 14시부터)", () => {
  assert.ok(!parseHours("13", "", true, 13).ok);
  assert.ok(parseHours("14", "", true, 13).ok);
  assert.ok(!parseHours("", "13", true, 13).ok);
  assert.ok(parseHours("", "14", true, 13).ok);
  // 오늘이 아니면 상관없다
  assert.ok(parseHours("9", "", false, 13).ok);
});

test("nowHourKst: UTC 04:10 = 한국 13시", () => {
  assert.equal(nowHourKst(new Date("2026-12-09T04:10:00Z")), 13);
  assert.equal(nowHourKst(new Date("2026-12-09T15:00:00Z")), 0);
});

test("hourSelectOptions: 미래 날짜에서 고른 이른 시각이 오늘로 바뀌면 미정으로 정리된다", () => {
  const future = hourSelectOptions(false, 15, "10");
  assert.equal(future.startHour, "10");
  assert.equal(future.startOptions[0], 0);
  assert.equal(future.startOptions.at(-1), 23);
  assert.equal(future.endOptions[0], 11);
  assert.equal(future.endOptions.at(-1), 24);

  // 오늘(15시 → 16시부터 가능)로 바꾸면 "10"은 범위 밖이므로 미정("")으로 정리되고 종료 선택지는 16~24시
  const todayReset = hourSelectOptions(true, 15, "10");
  assert.equal(todayReset.startHour, "");
  assert.deepEqual(todayReset.startOptions, [16, 17, 18, 19, 20, 21, 22, 23]);
  assert.deepEqual(todayReset.endOptions, [16, 17, 18, 19, 20, 21, 22, 23, 24]);

  // 범위 안의 시작 시각("18")은 유지되고 종료 선택지는 19~24시
  const todayKeep = hourSelectOptions(true, 15, "18");
  assert.equal(todayKeep.startHour, "18");
  assert.deepEqual(todayKeep.endOptions, [19, 20, 21, 22, 23, 24]);
});

test("hourSelectOptions: nowHour === 23인 오늘도 안전하게 동작한다", () => {
  const res = hourSelectOptions(true, 23, "23");
  assert.equal(res.startHour, "");
  assert.equal(res.endHour, "");
  assert.deepEqual(res.startOptions, []);
  assert.deepEqual(res.endOptions, [24]);

  const unset = hourSelectOptions(true, 23, "");
  assert.equal(unset.startHour, "");
  assert.equal(unset.endHour, "");
  assert.deepEqual(unset.startOptions, []);
  assert.deepEqual(unset.endOptions, [24]);

  // nowHour === 23 경계에서 종료 24시는 유지되고, 범위 밖인 23시는 미정으로 정리된다
  const keepMidnight = hourSelectOptions(true, 23, "23", "24");
  assert.equal(keepMidnight.startHour, "");
  assert.equal(keepMidnight.endHour, "24");
  assert.deepEqual(keepMidnight.endOptions, [24]);

  const resetPastEnd = hourSelectOptions(true, 23, "", "23");
  assert.equal(resetPastEnd.endHour, "");
});

test("hourSelectOptions: endHour 유지 및 범위 밖 리셋", () => {
  // 시작 시각을 14시 → 15시로 올려도 유효 범위 안의 종료 시각(20시)은 유지된다
  const keepEnd = hourSelectOptions(false, 10, "15", "20");
  assert.equal(keepEnd.startHour, "15");
  assert.equal(keepEnd.endHour, "20");

  // 시작 시각이 종료 시각 이상으로 올라가면 endHour는 미정("")으로 정리된다
  const resetSame = hourSelectOptions(false, 10, "20", "20");
  assert.equal(resetSame.startHour, "20");
  assert.equal(resetSame.endHour, "");

  const resetEarlier = hourSelectOptions(false, 10, "21", "20");
  assert.equal(resetEarlier.startHour, "21");
  assert.equal(resetEarlier.endHour, "");

  // 오늘(15시 → 16시부터 가능)로 전환 시 범위 밖 종료 시각(15시)은 리셋, 범위 안(18시)은 유지
  const todayResetBoth = hourSelectOptions(true, 15, "10", "15");
  assert.equal(todayResetBoth.startHour, "");
  assert.equal(todayResetBoth.endHour, "");

  const todayKeepEnd = hourSelectOptions(true, 15, "10", "18");
  assert.equal(todayKeepEnd.startHour, "");
  assert.equal(todayKeepEnd.endHour, "18");
});
