"use client";

import { useState } from "react";
import { INTERESTS } from "@/lib/profile";

const chip =
  "cursor-pointer rounded-full border border-zinc-300 px-3 py-1 text-sm has-[:checked]:border-(--primary) has-[:checked]:bg-(--primary) has-[:checked]:text-(--on-primary) dark:border-zinc-700";

const option =
  "cursor-pointer rounded-lg border border-zinc-300 px-3 py-3 has-[:checked]:border-(--primary) dark:border-zinc-700";

/** 이 그룹에서 쓸 취향을 고른다: 저장된 성향 불러오기, 또는 새로 체크하기. */
export function PreferencePicker({ savedLikes, savedDislikes }: { savedLikes: string[]; savedDislikes: string[] }) {
  const [mode, setMode] = useState<"saved" | "new">("saved");
  const summary = (items: string[]) => (items.length > 0 ? items.join(", ") : "없음");

  return (
    <fieldset className="flex w-full flex-col gap-2 text-left">
      <legend className="mb-1 text-sm font-medium">이 그룹에서 쓸 내 성향</legend>

      <label className={option}>
        <input type="radio" name="pref_mode" value="saved" checked={mode === "saved"} onChange={() => setMode("saved")} className="sr-only" />
        <span className="block font-semibold">저장된 성향 불러오기</span>
        <span className="mt-1 block text-xs text-zinc-500">좋아하는 것: {summary(savedLikes)}</span>
        <span className="block text-xs text-zinc-500">피하고 싶은 것: {summary(savedDislikes)}</span>
      </label>

      <label className={option}>
        <input type="radio" name="pref_mode" value="new" checked={mode === "new"} onChange={() => setMode("new")} className="sr-only" />
        <span className="block font-semibold">이 그룹에서 새로 체크하기</span>
        <span className="block text-xs text-zinc-500">저장된 성향은 그대로 두고, 이 그룹에서만 다르게 써요.</span>
      </label>

      {mode === "new" &&
        (["likes", "dislikes"] as const).map((name) => (
          <div key={name} className="mt-2">
            <p className="mb-1 text-sm font-medium">{name === "likes" ? "좋아하는 것" : "피하고 싶은 것"}</p>
            <div className="flex flex-wrap gap-2">
              {INTERESTS.map((i) => (
                <label key={i} className={chip}>
                  <input
                    type="checkbox"
                    name={name}
                    value={i}
                    defaultChecked={(name === "likes" ? savedLikes : savedDislikes).includes(i)}
                    className="sr-only"
                  />
                  {i}
                </label>
              ))}
            </div>
          </div>
        ))}
    </fieldset>
  );
}
