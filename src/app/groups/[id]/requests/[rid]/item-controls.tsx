"use client";

import { useActionState } from "react";
import { cancelItemAction, confirmItemAction, reselectItemAction, type ItemActionState } from "../actions";
import { DeadlineField } from "./deadline-field";

/** 좋아요가 가장 많은 카드 하나로 항목을 정한다. 요청을 만든 사람에게만 보인다. */
export function ConfirmCardButton({
  groupId,
  requestId,
  itemId,
  cardId,
  name,
  label = "여기로 정하기",
}: {
  groupId: string;
  requestId: string;
  itemId: string;
  cardId: string;
  name: string;
  label?: string;
}) {
  const [state, action, pending] = useActionState<ItemActionState, FormData>(confirmItemAction, {});
  return (
    <form action={action} className="inline">
      <input type="hidden" name="group_id" value={groupId} />
      <input type="hidden" name="request_id" value={requestId} />
      <input type="hidden" name="item_id" value={itemId} />
      <input type="hidden" name="card_id" value={cardId} />
      <button
        type="submit"
        disabled={pending}
        aria-label={`${name}: 여기로 정하기`}
        className="rounded-md border border-zinc-300 px-2 py-1 text-xs active:scale-[0.98] disabled:opacity-60 dark:border-zinc-700"
      >
        {pending ? "정하는 중…" : label}
      </button>
      {state.error && (
        <span role="alert" className="ml-2 text-xs text-red-600 dark:text-red-400">
          {state.error}
        </span>
      )}
    </form>
  );
}

/** 투표 중인 항목을 취소한다(카드와 반응도 지워진다). 요청을 만든 사람에게만 보인다. */
export function CancelItemButton({ groupId, requestId }: { groupId: string; requestId: string }) {
  const [state, action, pending] = useActionState<ItemActionState, FormData>(cancelItemAction, {});
  return (
    <form action={action} className="mt-3">
      <input type="hidden" name="group_id" value={groupId} />
      <input type="hidden" name="request_id" value={requestId} />
      <button type="submit" disabled={pending} className="link-tap text-xs text-zinc-500 underline disabled:opacity-60">
        {pending ? "취소하는 중…" : "이 항목 취소하기"}
      </button>
      {state.error && (
        <span role="alert" className="ml-2 text-xs text-red-600 dark:text-red-400">
          {state.error}
        </span>
      )}
    </form>
  );
}

/**
 * 닫힌 항목(동률·기준 미달)에서 새 카드 10장을 이어 받아 다시 반응받는다. 이전 반응은 그대로 두고, 모임의 분류별 반응으로 순서를 정한다.
 * 요청을 만든 사람에게만 보인다.
 */
export function ReselectForm({ groupId, requestId, itemId, deadlineMax, until }: { groupId: string; requestId: string; itemId: string; deadlineMax: number; until: string | null }) {
  const [state, action, pending] = useActionState<ItemActionState, FormData>(reselectItemAction, {});
  return (
    <form action={action} className="mt-3 flex flex-col gap-2 rounded-lg border border-zinc-200 px-3 py-3 dark:border-zinc-800">
      <input type="hidden" name="group_id" value={groupId} />
      <input type="hidden" name="request_id" value={requestId} />
      <input type="hidden" name="item_id" value={itemId} />
      <p className="text-xs text-zinc-500">지금까지의 반응은 그대로 두고 새 카드 10장을 더 받아요. 모임이 좋아한 종류가 앞에 와요.</p>
      <DeadlineField max={deadlineMax} until={until} />
      <div>
        <button
          type="submit"
          disabled={pending}
          className="rounded-lg border border-zinc-300 px-3 py-1.5 text-sm active:scale-[0.98] disabled:opacity-60 dark:border-zinc-700"
        >
          {pending ? "새 카드를 받는 중…" : "다시 선택"}
        </button>
      </div>
      {pending && (
        <p role="status" className="text-xs text-zinc-500">
          후보 카드를 만드는 중이에요. 잠시만 기다려 주세요.
        </p>
      )}
      {state.error && (
        <p role="alert" className="text-xs text-red-600 dark:text-red-400">
          {state.error}
        </p>
      )}
    </form>
  );
}
