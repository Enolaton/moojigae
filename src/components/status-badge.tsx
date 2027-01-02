import { formatOutingStageLabel, type OutingStage } from "@/lib/outing-stage";

const STAGE_CLASS: Record<OutingStage, string> = {
  input: "cat-butter",
  vote: "cat-sky",
  course: "cat-coral",
  done: "cat-teal",
};

function StageIcon({ stage }: { stage: OutingStage }) {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="shrink-0"
      aria-hidden="true"
    >
      {stage === "input" && (<><circle cx="8" cy="8" r="6" /><path d="M8 4.8V8l2.2 1.4" /></>)}
      {stage === "vote" && <path d="M3 13h10M5 13V8M8 13V4M11 13V6" />}
      {stage === "course" && (<><path d="M8 14s5-4.2 5-8a5 5 0 1 0-10 0c0 3.8 5 8 5 8Z" /><circle cx="8" cy="6" r="1.5" /></>)}
      {stage === "done" && (<><circle cx="8" cy="8" r="6" /><path d="M5.5 8.2 7.2 10l3.3-3.8" /></>)}
    </svg>
  );
}

export interface StatusBadgeProps {
  stage: OutingStage;
  submittedCount?: number | null;
  totalCount?: number | null;
  label?: string;
  className?: string;
}

/** 4단계 통일 일정 상태 배지. 파스텔 배경·글자(WCAG AA 5.5:1+)와 2D SVG 아이콘을 함께 보여 준다. */
export function StatusBadge({ stage, submittedCount, totalCount, label, className }: StatusBadgeProps) {
  const text = label ?? formatOutingStageLabel(stage, { submitted: submittedCount, total: totalCount });
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap tabular-nums ${STAGE_CLASS[stage]} ${className ?? ""}`}
    >
      <StageIcon stage={stage} />
      <span>{text}</span>
    </span>
  );
}
