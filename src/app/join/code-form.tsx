"use client";

import { useActionState } from "react";
import { enterInviteCode, type CodeState } from "@/app/groups/actions";

export function CodeForm() {
  const [state, action, pending] = useActionState(enterInviteCode, {} as CodeState);

  return (
    <form action={action} className="flex w-full flex-col gap-3 text-left">
      <label htmlFor="code" className="text-sm font-medium">초대 코드</label>
      <input
        id="code"
        name="code"
        required
        autoComplete="off"
        autoCapitalize="characters"
        maxLength={32}
        defaultValue={state.code}
        placeholder="예: 3F9A1C7B2D"
        className="w-full rounded-lg border border-zinc-300 bg-transparent px-3 py-2 font-mono uppercase tracking-wider dark:border-zinc-700"
      />
      {state.error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{state.error}</p>}
      <button
        type="submit"
        disabled={pending}
        className="rounded-lg btn-primary px-4 py-3 font-semibold"
      >
        {pending ? "확인 중…" : "다음"}
      </button>
    </form>
  );
}
