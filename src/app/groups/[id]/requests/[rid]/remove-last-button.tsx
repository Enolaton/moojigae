"use client";

import { useActionState } from "react";
import { removeLastItemAction, type ItemActionState } from "../actions";

/** 마지막 항목을 뺀다. 요청을 만든 사람에게만 보인다. */
export function RemoveLastButton({ groupId, requestId, name }: { groupId: string; requestId: string; name: string }) {
  const [state, action, pending] = useActionState<ItemActionState, FormData>(removeLastItemAction, {});
  return (
    <form action={action} className="mt-1">
      <input type="hidden" name="group_id" value={groupId} />
      <input type="hidden" name="request_id" value={requestId} />
      <button type="submit" disabled={pending} aria-label={`${name} 빼기`} className="link-tap text-xs text-ink-muted underline underline-offset-3 hover:text-ink-primary disabled:opacity-60">
        {pending ? "빼는 중…" : "빼기"}
      </button>
      {state.error && (
        <span role="alert" className="ml-2 text-xs text-danger">
          {state.error}
        </span>
      )}
    </form>
  );
}
