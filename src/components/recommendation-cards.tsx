import { PendingButton } from "@/components/pending-button";
import { PART_LABEL, type PartKey, type Scored, type WeightAdjustment } from "@/lib/recommend";
import type { EventBrief } from "@/lib/recommend-run";

export interface RecommendationResult {
  places: Scored[];
  /** place_id → 그날 근처에서 열리는 행사. 예전에 저장된 결과에는 없다. */
  events?: Record<number, EventBrief[]>;
  meta?: { used?: PartKey[]; travel_used?: boolean; adjustments?: WeightAdjustment[]; notes?: string[] };
}

export interface VoteInfo {
  counts: Map<number, number>;
  mine: number | null;
  onVote: (choice: number) => (() => Promise<void>) | undefined;
}

const CONGEST_STYLE: Record<string, string> = {
  여유: "bg-success-bg text-success",
  보통: "bg-info-bg text-info",
  "약간 붐빔": "bg-warning-bg text-warning",
  붐빔: "bg-danger-bg text-danger",
};
const CONGEST_ICON: Record<string, string> = { 여유: "●", 보통: "◐", "약간 붐빔": "▲", 붐빔: "■" };

function CongestionBadge({ level }: { level: string }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-semibold whitespace-nowrap ${CONGEST_STYLE[level] ?? "bg-surface-subtle text-ink-secondary"}`}>
      <span aria-hidden="true">{CONGEST_ICON[level] ?? "·"}</span>
      <span>{level}</span>
    </span>
  );
}

/** 추천 3곳 비교표(데스크톱) + 카드. 투표 정보가 없으면 읽기 전용(공유 페이지)으로 그린다. */
export function RecommendationCards({ result, votes, headcount }: { result: RecommendationResult; votes?: VoteInfo; headcount: number }) {
  if (result.places.length === 0) {
    return (
      <p className="rounded-lg border border-border-subtle bg-surface-subtle px-4 py-4 text-sm text-ink-secondary">
        모두의 조건에 맞는 곳을 찾지 못했어요. 날씨나 이동 허용도 때문에 후보가 모두 빠졌을 수 있어요.
      </p>
    );
  }
  const adjustments = result.meta?.adjustments ?? [];
  const notes = result.meta?.notes ?? [];
  const totalVotes = votes ? [...votes.counts.values()].reduce((sum, n) => sum + n, 0) : 0;
  const maxVotes = votes ? Math.max(0, ...votes.counts.values()) : 0;

  return (
    <div className="flex flex-col gap-4">
      {notes.length > 0 && (
        <ul className="list-disc space-y-1 rounded-lg border border-border-subtle bg-surface-subtle py-2.5 pl-7 pr-3.5 text-xs text-ink-muted">
          {notes.map((n) => <li key={n}>{n}</li>)}
        </ul>
      )}

      <div className="hidden overflow-hidden rounded-lg border border-border-subtle bg-surface md:block" aria-label="추천 장소 한눈 비교 요약표">
        <table className="w-full border-collapse text-[0.8125rem] tabular-nums">
          <thead>
            <tr className="border-b border-border-subtle bg-surface-subtle text-left text-xs font-semibold text-ink-muted">
              <th scope="col" className="px-3 py-2.5 whitespace-nowrap">순위</th>
              <th scope="col" className="px-3 py-2.5 whitespace-nowrap">장소명</th>
              <th scope="col" className="px-3 py-2.5 text-right whitespace-nowrap">총점</th>
              <th scope="col" className="px-3 py-2.5 whitespace-nowrap">혼잡도</th>
              <th scope="col" className="px-3 py-2.5 whitespace-nowrap">최대 이동시간</th>
              {votes && <th scope="col" className="px-3 py-2.5 text-right whitespace-nowrap">투표 현황</th>}
            </tr>
          </thead>
          <tbody>
            {result.places.map((p, i) => {
              const count = votes?.counts.get(i + 1) ?? 0;
              const pct = totalVotes > 0 ? Math.round((count / totalVotes) * 100) : 0;
              const isLeader = votes ? (maxVotes > 0 ? count === maxVotes : i === 0) : i === 0;
              return (
                <tr key={p.place_id} className={`border-b border-border-subtle last:border-b-0 ${isLeader ? "bg-surface-elevated font-semibold" : ""}`}>
                  <td className="px-3 py-2.5 font-mono whitespace-nowrap text-ink-secondary">{i + 1}위</td>
                  <td className="px-3 py-2.5 whitespace-nowrap text-ink-primary">
                    {p.name} <span className="font-normal text-ink-muted">{p.category ?? "장소"}</span>
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono whitespace-nowrap text-ink-primary">{Math.round(p.score * 100)} / 100</td>
                  <td className="px-3 py-2.5 whitespace-nowrap">
                    {p.congest_lvl ? <CongestionBadge level={p.congest_lvl} /> : <span className="text-ink-muted">—</span>}
                  </td>
                  <td className="px-3 py-2.5 whitespace-nowrap text-ink-secondary">
                    {p.max_minutes !== null ? `${headcount > 1 ? "최대 " : ""}약 ${p.max_minutes}분` : "—"}
                  </td>
                  {votes && (
                    <td className={`px-3 py-2.5 text-right font-mono whitespace-nowrap ${maxVotes > 0 && count === maxVotes ? "text-accent" : "text-ink-secondary"}`}>
                      {count}표 ({pct}%)
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <ol className="flex flex-col gap-3.5">
        {result.places.map((p, i) => {
          const count = votes?.counts.get(i + 1) ?? 0;
          const pct = totalVotes > 0 ? Math.round((count / totalVotes) * 100) : 0;
          const isLeader = votes ? (maxVotes > 0 ? count === maxVotes : i === 0) : i === 0;
          const voteAction = votes?.onVote(i + 1);
          const partKeys = Object.keys(p.parts) as PartKey[];
          const events = result.events?.[p.place_id] ?? [];

          return (
            <li
              key={p.place_id}
              className={`rounded-xl border bg-surface p-4 ${isLeader ? "border-border-ink" : "border-border-subtle"} ${
                votes ? "grid grid-cols-1 gap-3.5 lg:grid-cols-[minmax(0,1fr)_200px]" : "flex flex-col gap-2.5"
              }`}
            >
              <div className="flex min-w-0 flex-col gap-2.5">
                <div className="flex items-baseline justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="text-[1.0625rem] font-bold tracking-tight text-ink-primary">{i + 1}. {p.name}</h3>
                    <span className="text-[0.8125rem] text-ink-muted">{p.category ?? "장소"}</span>
                  </div>
                  <div className="font-mono text-[1.1875rem] font-bold whitespace-nowrap tabular-nums text-ink-primary">
                    {Math.round(p.score * 100)} <small className="text-xs font-medium text-ink-muted">/ 100</small>
                  </div>
                </div>

                {(p.congest_lvl || p.max_minutes !== null) && (
                  <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5 rounded-lg bg-surface-subtle px-3 py-2 text-[0.8125rem] tabular-nums text-ink-secondary">
                    {p.congest_lvl && <CongestionBadge level={p.congest_lvl} />}
                    {p.max_minutes !== null && <span>{headcount > 1 ? "가장 먼 사람 " : ""}약 {p.max_minutes}분</span>}
                  </div>
                )}

                {p.reasons.length > 0 && (
                  <ul className="list-disc space-y-0.5 pl-4.5 text-[0.84375rem] text-ink-secondary">
                    {p.reasons.map((r) => <li key={r}>{r}</li>)}
                  </ul>
                )}

                {events.length > 0 && (
                  <div className="text-[0.8125rem] text-ink-secondary">
                    <p className="text-xs font-medium text-ink-muted">이 날 근처에서 열리는 행사</p>
                    <ul className="mt-1 list-disc space-y-0.5 pl-4.5">
                      {events.map((e) => (
                        <li key={e.title}>
                          {e.url ? (
                            <a href={e.url} target="_blank" rel="noopener noreferrer" className="font-medium text-ink-primary underline underline-offset-3 hover:text-accent">{e.title}</a>
                          ) : (
                            <span className="font-medium text-ink-primary">{e.title}</span>
                          )}
                          <span className="text-xs text-ink-muted">
                            {[e.category, e.is_free === true ? "무료" : null].filter(Boolean).map((s) => ` · ${s}`).join("")}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {partKeys.length > 0 && (
                  <details className="group border-t border-border-subtle pt-0.5">
                    <summary className="flex min-h-[44px] cursor-pointer list-none items-center justify-between gap-2 text-[0.8125rem] font-semibold text-ink-secondary select-none hover:text-ink-primary [&::-webkit-details-marker]:hidden">
                      <span>
                        점수 상세 보기{" "}
                        <span className="font-normal text-ink-muted">· {partKeys.length}개 항목 점수{adjustments.length > 0 ? " 및 가중치 조정" : ""}</span>
                      </span>
                      <svg className="h-4 w-4 shrink-0 transition-transform duration-150 group-open:rotate-180" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                        <path d="M4 6l4 4 4-4" />
                      </svg>
                    </summary>
                    <div className="flex flex-col gap-2.5 pb-1.5 pt-1">
                      <dl className="grid grid-cols-1 gap-x-4 gap-y-1.5 sm:grid-cols-2" aria-label="항목별 점수">
                        {partKeys.map((k) => {
                          const val = Math.round((p.parts[k] ?? 0) * 100);
                          return (
                            <div key={k} className="grid grid-cols-[68px_1fr_28px] items-center gap-2 text-xs text-ink-muted">
                              <dt className="truncate">{PART_LABEL[k]}</dt>
                              <div className="h-1 overflow-hidden rounded-full bg-border-subtle" aria-hidden="true">
                                <div className="h-full rounded-full bg-accent" style={{ width: `${val}%` }} />
                              </div>
                              <dd className="text-right font-mono font-semibold tabular-nums text-ink-primary">{val}</dd>
                            </div>
                          );
                        })}
                      </dl>
                      {adjustments.length > 0 && (
                        <ul className="list-disc space-y-0.5 rounded-md bg-surface-subtle py-2 pl-6 pr-2.5 text-xs text-ink-muted">
                          {adjustments.map((a) => <li key={a.part}>{a.reason}</li>)}
                        </ul>
                      )}
                    </div>
                  </details>
                )}
              </div>

              {votes && (
                <div className="flex flex-col justify-between gap-2.5 border-t border-border-subtle pt-3 lg:border-l lg:border-t-0 lg:pl-4 lg:pt-0">
                  <div>
                    <div className="mb-1.5 flex items-center justify-between text-[0.84375rem] tabular-nums">
                      <strong className="font-semibold text-ink-primary">{count}표 ({pct}%)</strong>
                      <span className={maxVotes > 0 && count === maxVotes ? "font-bold text-accent" : "text-ink-muted"}>
                        {maxVotes > 0 && count === maxVotes ? "선두" : `${i + 1}위`}
                      </span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-surface-subtle" aria-hidden="true">
                      <div className="h-full rounded-full bg-accent" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                  {voteAction && (
                    <form action={voteAction}>
                      <PendingButton
                        pendingText="투표하는 중…"
                        className={`min-h-[44px] w-full rounded-lg px-3.5 py-2 text-[0.8125rem] font-semibold ${votes.mine === i + 1 ? "btn-primary" : "btn-secondary"}`}
                      >
                        {votes.mine === i + 1 ? "내 투표 ✓" : "여기로 투표"}
                      </PendingButton>
                    </form>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
