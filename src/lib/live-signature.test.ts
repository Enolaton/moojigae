import { test } from "node:test";
import assert from "node:assert/strict";
import { liveSignature, shouldRefresh, type LiveRows } from "./live-signature.ts";

const base: LiveRows = {
  requests: [{ status: "confirmed" }],
  participants: [{ user_id: "a", submitted_at: "t1" }, { user_id: "b", submitted_at: null }],
  recommendations: [{ id: "r1" }],
  votes: [{ user_id: "a", choice: 1, rating: null }],
  items: [{ id: "i1", status: "reacting", deadline_at: "2026-12-25T10:00:00Z" }],
  voters: [{ user_id: "a", reacted: 1 }],
};
const before = Date.parse("2026-12-25T09:00:00Z");

test("행 순서가 달라도 같은 요약이다", () => {
  assert.equal(liveSignature(base, before), liveSignature({ ...base, participants: [...base.participants].reverse() }, before));
});

test("입력·투표·항목·반응 수가 바뀌면 요약이 달라진다", () => {
  const sig = liveSignature(base, before);
  assert.notEqual(sig, liveSignature({ ...base, votes: [{ user_id: "a", choice: 2, rating: null }] }, before));
  assert.notEqual(sig, liveSignature({ ...base, voters: [{ user_id: "a", reacted: 2 }] }, before));
  assert.notEqual(sig, liveSignature({ ...base, items: [] }, before));
});

test("마감이 지나면 DB 가 그대로여도 요약이 달라진다", () => {
  assert.notEqual(liveSignature(base, before), liveSignature(base, Date.parse("2026-12-25T11:00:00Z")));
});

test("첫 확인과 읽지 못한 때는 다시 그리고, 그대로면 그리지 않는다", () => {
  assert.equal(shouldRefresh(null, "a"), true);
  assert.equal(shouldRefresh("a", null), true);
  assert.equal(shouldRefresh("a", "a"), false);
  assert.equal(shouldRefresh("a", "b"), true);
});
