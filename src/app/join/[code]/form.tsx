"use client";

import { useActionState } from "react";
import { joinGroup, type JoinState } from "@/app/groups/actions";
import { PreferencePicker } from "@/app/groups/preference-picker";

export function JoinForm({ code, savedLikes, savedDislikes }: { code: string; savedLikes: string[]; savedDislikes: string[] }) {
  const [state, action, pending] = useActionState(joinGroup, {} as JoinState);

  return (
    <form action={action} className="flex w-full flex-col gap-4">
      <input type="hidden" name="code" value={code} />
      <PreferencePicker savedLikes={savedLikes} savedDislikes={savedDislikes} />
      {state.error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{state.error}</p>}
      <p className="text-xs text-zinc-500">
        &lsquo;그룹에 참여하기&rsquo;를 누르면 닉네임·연령대·취향 태그가 이 그룹의 멤버에게 보이는 것에 동의한 것으로 봅니다.
      </p>
      <button
        type="submit"
        disabled={pending}
        className="rounded-lg btn-primary px-4 py-3 font-semibold"
      >
        {pending ? "참여하는 중…" : "그룹에 참여하기"}
      </button>
    </form>
  );
}
