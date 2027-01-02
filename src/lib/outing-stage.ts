// 4단계 통일 일정 상태 판별·라벨 포맷 순수 헬퍼 (Next·Supabase 의존성 없음).

export type OutingStage = "input" | "vote" | "course" | "done";

export interface OutingStageCounts {
  submitted?: number | null;
  total?: number | null;
}

export interface OutingStageInput {
  status: string;
  submittedCount?: number | null;
  totalCount?: number | null;
  targetDate?: string | null;
  today?: string | null;
  isCompleted?: boolean;
}

export interface OutingStageInfo {
  stage: OutingStage;
  label: string;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

const validCount = (n: number | null | undefined): number | null =>
  typeof n === "number" && Number.isFinite(n) && n >= 0 ? Math.floor(n) : null;

/** 4단계 상태 키를 통일된 한국어 라벨로 바꾼다. */
export function formatOutingStageLabel(stage: OutingStage, counts?: OutingStageCounts): string {
  if (stage === "input") {
    const submitted = validCount(counts?.submitted);
    const total = validCount(counts?.total);
    return submitted !== null && total !== null && total > 0
      ? `조건 입력 중 (${Math.min(submitted, total)}/${total})`
      : "조건 입력 중";
  }
  if (stage === "vote") return "추천 투표 중";
  if (stage === "course") return "장소 확정 · 코스 선택 중";
  return "일정 완료";
}

/** DB 일정 상태·참여 현황·날짜를 4단계 통일 상태로 매핑한다. */
export function resolveOutingStage(input: OutingStageInput): OutingStageInfo {
  const { status, submittedCount, totalCount, targetDate, today, isCompleted } = input;
  if (status === "completed" || status === "done") return { stage: "done", label: formatOutingStageLabel("done") };
  if (status === "confirmed") {
    const passed = Boolean(targetDate && today && ISO_DATE.test(targetDate) && ISO_DATE.test(today) && targetDate < today);
    const stage: OutingStage = isCompleted || passed ? "done" : "course";
    return { stage, label: formatOutingStageLabel(stage) };
  }
  if (status === "recommended") return { stage: "vote", label: formatOutingStageLabel("vote") };
  return { stage: "input", label: formatOutingStageLabel("input", { submitted: submittedCount, total: totalCount }) };
}
