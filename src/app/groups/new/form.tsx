"use client";

import { useActionState } from "react";
import { GROUP_PURPOSES } from "@/lib/groups";
import { createGroup, type GroupFormState } from "../actions";
import { PreferencePicker } from "../preference-picker";

const initial: GroupFormState = { errors: {}, values: {} };

export function GroupForm({ savedLikes, savedDislikes }: { savedLikes: string[]; savedDislikes: string[] }) {
  const [state, action, pending] = useActionState(createGroup, initial);
  const { errors, values } = state;

  return (
    <form action={action} className="flex w-full flex-col gap-5 text-left">
      <div>
        <label htmlFor="name" className="mb-1 block text-sm font-medium">그룹 이름 *</label>
        <input
          id="name"
          name="name"
          maxLength={30}
          required
          defaultValue={values.name}
          placeholder="예: 주말 나들이"
          className="w-full rounded-lg border border-zinc-300 bg-transparent px-3 py-2 dark:border-zinc-700"
        />
        {errors.name && <p role="alert" className="mt-1 text-sm text-red-600 dark:text-red-400">{errors.name}</p>}
      </div>

      <fieldset>
        <legend className="mb-1 block text-sm font-medium">누구와 가나요? *</legend>
        <div className="grid grid-cols-2 gap-2">
          {GROUP_PURPOSES.map((p) => (
            <label
              key={p.value}
              className="cursor-pointer rounded-lg border border-zinc-300 px-3 py-3 has-[:checked]:border-(--primary) has-[:checked]:bg-(--primary) has-[:checked]:text-(--on-primary) dark:border-zinc-700"
            >
              <input type="radio" name="type" value={p.value} required defaultChecked={values.type === p.value} className="sr-only" />
              <span className="block font-semibold">{p.label}</span>
              <span className="block text-xs opacity-70">{p.hint}</span>
            </label>
          ))}
        </div>
        {errors.type && <p role="alert" className="mt-1 text-sm text-red-600 dark:text-red-400">{errors.type}</p>}
      </fieldset>

      <PreferencePicker savedLikes={savedLikes} savedDislikes={savedDislikes} />

      {errors.form && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{errors.form}</p>}
      <p className="text-xs text-zinc-500">
        &lsquo;그룹 만들기&rsquo;를 누르면 닉네임·연령대·취향 태그가 이 그룹의 멤버에게 보이는 것에 동의한 것으로 봅니다. 집·회사 동네와 성별은 보이지 않아요.
      </p>
      <button
        type="submit"
        disabled={pending}
        className="rounded-lg btn-primary px-4 py-3 font-semibold"
      >
        {pending ? "만드는 중…" : "그룹 만들기"}
      </button>
    </form>
  );
}
