import assert from "node:assert/strict";
import { test } from "node:test";
import { afterRun } from "./recommend-state.ts";

test("장소가 있는 결과는 그대로 저장한다", () => {
  assert.equal(afterRun("places", false), "keep");
  assert.equal(afterRun("places", true), "keep");
});

test("빈 결과: 처음이면 조건을 고칠 수 있게 되돌리고, 이전 추천이 있으면 버린다", () => {
  assert.equal(afterRun("empty", false), "reopen");
  assert.equal(afterRun("empty", true), "discard");
});

test("실패: 보여 줄 추천이 없으면 되돌리고, 있으면 그대로 둔다", () => {
  assert.equal(afterRun("failed", false), "reopen");
  assert.equal(afterRun("failed", true), "stay");
});
