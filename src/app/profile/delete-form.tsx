"use client";

import { useActionState } from "react";
import { DELETE_WORD } from "@/lib/account";
import { deleteAccount, type DeleteState } from "./actions";

export function DeleteForm() {
  const [state, action, pending] = useActionState<DeleteState, FormData>(deleteAccount, {});
  return (
    <form action={action} className="flex flex-col gap-2">
      <p className="text-sm text-zinc-600 dark:text-zinc-300">
        탈퇴하면 프로필, 내가 입력한 조건과 투표가 지워지고 되돌릴 수 없어요. 내가 만든 그룹은 가장 오래된 다른 멤버에게 넘어가고, 혼자 있는 그룹은 사라져요.
      </p>
      <label htmlFor="confirm" className="text-sm font-medium">
        계속하려면 ‘{DELETE_WORD}’를 입력해 주세요
      </label>
      <input id="confirm" name="confirm" autoComplete="off" className="w-full rounded-lg border border-zinc-300 bg-transparent px-3 py-2 dark:border-zinc-700" />
      {state.error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{state.error}</p>}
      <button type="submit" disabled={pending} className="rounded-lg border border-red-600 px-4 py-3 font-semibold text-red-600 disabled:opacity-60 dark:border-red-400 dark:text-red-400">
        {pending ? "처리 중…" : "회원 탈퇴"}
      </button>
    </form>
  );
}
