"use client";

import { useActionState } from "react";
import { KIND_LABELS, kindsForPurposes } from "@/lib/itinerary";
import { openItemAction, type ItemActionState } from "../actions";
import { DeadlineField } from "./deadline-field";

const btn = "min-h-11 rounded-lg border border-zinc-300 px-4 py-1.5 text-sm active:scale-[0.98] disabled:opacity-60 dark:border-zinc-700";

/**
 * "일정 추가하기": 종류를 고르면 직전 확정 항목 근처의 후보를 카드 10장으로 만들어 함께 고르기를 시작한다.
 * 카드에 반응하고 정하는 화면은 card-deck.tsx.
 */
export function AddItemPanel({ groupId, requestId, lastName, deadlineMax, purposes }: { groupId: string; requestId: string; lastName: string; deadlineMax: number; purposes: string[] | null }) {
  const [state, action, pending] = useActionState<ItemActionState, FormData>(openItemAction, {});
  return (
    <form action={action} className="flex w-full flex-col gap-3">
      <input type="hidden" name="group_id" value={groupId} />
      <input type="hidden" name="request_id" value={requestId} />
      <p className="text-xs text-zinc-500">{lastName} 근처에서 후보 카드를 만들어요. 어떤 곳을 더 정할까요?</p>
      <DeadlineField max={deadlineMax} />
      <div className="flex flex-wrap gap-2">
        {kindsForPurposes(purposes).map((k) => (
          <button key={k} type="submit" name="kind" value={k} disabled={pending} className={btn}>
            {KIND_LABELS[k]}
          </button>
        ))}
      </div>
      {pending && (
        <p role="status" className="text-sm text-zinc-500">
          후보 카드를 만드는 중이에요. 잠시만 기다려 주세요.
        </p>
      )}
      {state.error && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {state.error}
        </p>
      )}
    </form>
  );
}
