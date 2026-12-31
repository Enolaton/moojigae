"use client";

import { useActionState } from "react";
import { updatePassword, type AuthFormState } from "@/app/login/actions";

const input = "w-full rounded-lg border border-zinc-300 bg-transparent px-3 py-2 dark:border-zinc-700";

export function ResetForm() {
  const [state, action, pending] = useActionState(updatePassword, {} as AuthFormState);
  return (
    <form action={action} className="flex w-full flex-col gap-3 text-left">
      <input name="password" type="password" autoComplete="new-password" placeholder="새 비밀번호 (8자 이상, 영문+숫자)" required className={input} />
      <input name="password_confirm" type="password" autoComplete="new-password" placeholder="새 비밀번호 확인" required className={input} />
      {state.error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{state.error}</p>}
      <button type="submit" disabled={pending} className="w-full rounded-lg btn-primary px-4 py-3 font-semibold">
        {pending ? "변경 중…" : "비밀번호 변경"}
      </button>
    </form>
  );
}
