import test from "node:test";
import assert from "node:assert/strict";
import { COMPUTING_POLL_MS, WAITING_POLL_MS, livePollMs } from "./live-poll.ts";

test("추천을 계산하는 중이면(추천 상태인데 결과가 아직 없다) 짧게 새로 읽는다", () => {
  assert.equal(livePollMs("recommended", false, null), COMPUTING_POLL_MS);
});

test("조건을 받는 중이거나 추천이 나온 뒤 투표를 기다리면 15초", () => {
  assert.equal(livePollMs("collecting", false, null), WAITING_POLL_MS);
  assert.equal(livePollMs("recommended", true, null), WAITING_POLL_MS);
});

test("확정됐어도 카드에 반응하는 항목이 있으면 15초, 없으면 새로 읽지 않는다", () => {
  assert.equal(livePollMs("confirmed", true, "reacting"), WAITING_POLL_MS);
  assert.equal(livePollMs("confirmed", true, "closed"), null);
  assert.equal(livePollMs("confirmed", true, null), null);
  assert.equal(livePollMs("confirmed", true, undefined), null);
});

test("계산 중 간격은 5초 미만이라 live.tsx 가 90초 뒤 느린 간격으로 바꾼다", () => {
  assert.ok(COMPUTING_POLL_MS < 5_000);
  assert.ok(WAITING_POLL_MS >= 5_000);
});
