"use client";

import { useActionState } from "react";
import { KIND_LABELS, kindsForPurposes, MANUAL_QUERY_MAX } from "@/lib/itinerary";
import { openItemAction, type ItemActionState } from "../actions";
import { DeadlineField } from "./deadline-field";

const btn = "btn-secondary min-h-[44px] rounded-lg px-4 py-2 text-sm font-medium active:scale-[0.98] disabled:opacity-60";

/**
 * "일정 추가하기": 종류를 고르면 직전 확정 항목 근처의 후보를 카드 10장으로 만들어 함께 고르기를 시작한다.
 * 카드에 반응하고 정하는 화면은 card-deck.tsx.
 */
export function AddItemPanel({ groupId, requestId, lastName, deadlineMax, until, purposes }: { groupId: string; requestId: string; lastName: string; deadlineMax: number; until: string | null; purposes: string[] | null }) {
  const [state, action, pending] = useActionState<ItemActionState, FormData>(openItemAction, {});
  const short = state.shortage;
  return (
    <div className="flex w-full flex-col gap-3">
    <form action={action} className="flex w-full flex-col gap-3">
      <input type="hidden" name="group_id" value={groupId} />
      <input type="hidden" name="request_id" value={requestId} />
      <p className="text-xs text-ink-muted">{lastName} 근처에서 후보 카드를 만들어요. 어떤 곳을 더 정할까요?</p>
      <DeadlineField max={deadlineMax} until={until} />
      <div className="flex flex-wrap gap-2">
        {kindsForPurposes(purposes).map((k) => (
          <button key={k} type="submit" name="kind" value={k} disabled={pending} className={btn}>
            {KIND_LABELS[k]}
          </button>
        ))}
      </div>
      {pending && (
        <p role="status" className="text-sm text-ink-muted">
          후보 카드를 만드는 중이에요. 잠시만 기다려 주세요.
        </p>
      )}
      {state.error && (
        <p role="alert" className="rounded-lg bg-danger-bg px-3 py-2 text-sm text-danger">
          {state.error}
        </p>
      )}
    </form>
      {short && (
        // 따로 둔 폼이다. 검색어 칸에서 Enter 를 눌러도 위의 종류 버튼이 눌리지 않는다.
        <form action={action} className="flex flex-col gap-2.5 rounded-lg border border-border-subtle bg-surface-subtle p-3.5">
          <input type="hidden" name="group_id" value={groupId} />
          <input type="hidden" name="request_id" value={requestId} />
          <input type="hidden" name="kind" value={short.kind} />
          <p role="status" className="text-sm text-ink-primary">
            {KIND_LABELS[short.kind]} 후보가 부족해요(주변 {short.found}곳). 다른 종류를 고르거나, 장소 이름으로 직접 찾아 주세요.
          </p>
          <DeadlineField key={short.hours} max={deadlineMax} until={until} initial={short.hours} />
          <div className="flex gap-2">
            <input
              name="place_q"
              defaultValue={short.q}
              maxLength={MANUAL_QUERY_MAX}
              required={short.found === 0}
              placeholder="장소 이름"
              aria-label="장소 이름"
              className="min-h-[44px] min-w-0 flex-1 rounded-lg border border-border-strong bg-surface px-3 text-sm text-ink-primary placeholder:text-ink-muted"
            />
            <button type="submit" name="place_search" value="1" disabled={pending} className={btn}>
              찾기
            </button>
          </div>
          {short.results && short.results.length === 0 && <p className="text-xs text-ink-muted">근처에서 찾지 못했어요. 다른 이름으로 찾아 주세요.</p>}
          {short.results?.map((r) => (
            <button key={r.key} type="submit" name="place_pick" value={r.key} disabled={pending} className={`${btn} text-left`}>
              <span className="block font-medium text-ink-primary">{r.name}</span>
              {r.address && <span className="block text-xs text-ink-muted">{r.address}</span>}
            </button>
          ))}
          {short.found > 0 && (
            <button type="submit" name="proceed" value="1" formNoValidate disabled={pending} className={btn}>
              찾은 {short.found}곳으로 진행
            </button>
          )}
        </form>
      )}
    </div>
  );
}
