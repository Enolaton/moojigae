/**
 * 투표 마감 시간 고르기(만든 사람이 항목을 열거나 "다시 선택"할 때). max 가 0 이면 일정까지 시간이 많지 않아 마감 없이 진행한다.
 * 값은 폼의 deadline_hours 로 가고, 서버 액션이 같은 상한으로 다시 확인한다.
 */
export function DeadlineField({ max, until, initial }: { max: number; until?: string | null; initial?: string }) {
  if (max <= 0) {
    return <p className="text-xs text-zinc-500">일정까지 시간이 많지 않아 투표 마감 없이 진행해요. 만든 사람이 바로 정해요.</p>;
  }
  return (
    <label className="flex flex-wrap items-center gap-2 text-sm">
      <span className="text-zinc-600 dark:text-zinc-400">투표 마감</span>
      <select
        name="deadline_hours"
        defaultValue={initial && Number(initial) >= 1 && Number(initial) <= max ? initial : String(Math.min(12, max))}
        className="rounded-md border border-zinc-300 bg-transparent px-2 py-1 text-sm dark:border-zinc-700"
      >
        {Array.from({ length: max }, (_, i) => i + 1).map((h) => (
          <option key={h} value={h}>
            {h}시간 뒤
          </option>
        ))}
      </select>
      {until && <span className="text-xs text-zinc-500">{until}</span>}
    </label>
  );
}
