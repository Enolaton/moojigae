import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { formatOutingStageLabel, resolveOutingStage } from "./outing-stage.ts";

describe("outing-stage", () => {
  it("4단계 기본 라벨을 정확히 포맷한다", () => {
    assert.equal(formatOutingStageLabel("input", { submitted: 2, total: 4 }), "조건 입력 중 (2/4)");
    assert.equal(formatOutingStageLabel("input"), "조건 입력 중");
    assert.equal(formatOutingStageLabel("vote"), "추천 투표 중");
    assert.equal(formatOutingStageLabel("course"), "장소 확정 · 코스 선택 중");
    assert.equal(formatOutingStageLabel("done"), "일정 완료");
  });

  it("입력 인원 수가 비정상이면 안전하게 보정한다", () => {
    assert.equal(formatOutingStageLabel("input", { submitted: 6, total: 4 }), "조건 입력 중 (4/4)");
    assert.equal(formatOutingStageLabel("input", { submitted: 1, total: 0 }), "조건 입력 중");
    assert.equal(formatOutingStageLabel("input", { submitted: -1, total: 4 }), "조건 입력 중");
  });

  it("DB 상태와 날짜를 4단계로 올바르게 매핑한다", () => {
    assert.deepEqual(resolveOutingStage({ status: "collecting", submittedCount: 2, totalCount: 4 }), {
      stage: "input",
      label: "조건 입력 중 (2/4)",
    });
    assert.deepEqual(resolveOutingStage({ status: "recommended" }), {
      stage: "vote",
      label: "추천 투표 중",
    });
    assert.deepEqual(resolveOutingStage({ status: "confirmed", targetDate: "2027-01-03", today: "2027-01-02" }), {
      stage: "course",
      label: "장소 확정 · 코스 선택 중",
    });
    assert.deepEqual(resolveOutingStage({ status: "confirmed", targetDate: "2026-12-20", today: "2027-01-02" }), {
      stage: "done",
      label: "일정 완료",
    });
    assert.deepEqual(resolveOutingStage({ status: "confirmed", isCompleted: true }), {
      stage: "done",
      label: "일정 완료",
    });
  });
});
