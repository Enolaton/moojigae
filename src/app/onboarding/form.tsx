"use client";

import Link from "next/link";
import { useActionState } from "react";
import { BUDGET_BANDS, GENDERS, INTERESTS, TRANSPORTS } from "@/lib/profile";
import { saveProfile, updateProfile, type OnboardingState } from "./actions";

const initial: OnboardingState = { errors: {}, values: {} };

const field = "w-full rounded-lg border border-zinc-300 bg-transparent px-3 py-2 dark:border-zinc-700";
const label = "mb-1 block text-sm font-medium";

/** 처음 입력(온보딩)과 내 정보 수정이 같은 입력칸을 쓴다. 수정에서는 동의 칸이 없고 저장된 값으로 채운다. */
export function OnboardingForm({
  next,
  edit = false,
  defaults = {},
}: {
  next: string;
  edit?: boolean;
  defaults?: OnboardingState["values"];
}) {
  const [state, action, pending] = useActionState(edit ? updateProfile : saveProfile, { ...initial, values: defaults });
  const { errors, values } = state;
  const str = (k: string) => (typeof values[k] === "string" ? (values[k] as string) : "");
  const arr = (k: string) => (Array.isArray(values[k]) ? (values[k] as string[]) : []);
  const err = (k: string) =>
    errors[k] ? (
      <p role="alert" className="mt-1 text-sm text-red-600 dark:text-red-400">
        {errors[k]}
      </p>
    ) : null;

  return (
    <form action={action} className="flex w-full flex-col gap-5 text-left">
      <input type="hidden" name="next" value={next} />

      <div>
        <label htmlFor="nickname" className={label}>닉네임 *</label>
        <input id="nickname" name="nickname" maxLength={20} required defaultValue={str("nickname")} className={field} />
        {err("nickname")}
      </div>

      <div>
        <label htmlFor="birth_year" className={label}>출생연도 *</label>
        <input id="birth_year" name="birth_year" inputMode="numeric" placeholder="예: 1999" maxLength={4} required defaultValue={str("birth_year")} className={field} />
        <p className="mt-1 text-xs text-zinc-500">그룹원에게는 연령대(예: 20대)만 보여요. 만 14세 이상만 이용할 수 있어요.</p>
        {err("birth_year")}
      </div>

      <div>
        <label htmlFor="gender" className={label}>성별 (선택)</label>
        <select id="gender" name="gender" defaultValue={str("gender")} className={field}>
          <option value="">선택 안 함</option>
          {GENDERS.map((g) => <option key={g.value} value={g.value}>{g.label}</option>)}
        </select>
        {err("gender")}
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor="home_dong" className={label}>주로 있는 동네 (선택)</label>
          <input id="home_dong" name="home_dong" placeholder="예: 성수동" maxLength={30} defaultValue={str("home_dong")} className={field} />
        </div>
        <div>
          <label htmlFor="work_dong" className={label}>직장·학교 동네 (선택)</label>
          <input id="work_dong" name="work_dong" placeholder="예: 역삼동" maxLength={30} defaultValue={str("work_dong")} className={field} />
        </div>
      </div>
      <p className="-mt-3 text-xs text-zinc-500">상세 주소는 받지 않아요. 동 이름만 저장하고, 다른 그룹원에게 보이지 않아요.</p>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor="budget_band" className={label}>하루 예산 (선택)</label>
          <select id="budget_band" name="budget_band" defaultValue={str("budget_band")} className={field}>
            <option value="">선택 안 함</option>
            {BUDGET_BANDS.map((b) => <option key={b.value} value={b.value}>{b.label}</option>)}
          </select>
          {err("budget_band")}
        </div>
        <div>
          <label htmlFor="transport" className={label}>이동수단 (선택)</label>
          <select id="transport" name="transport" defaultValue={str("transport")} className={field}>
            <option value="">선택 안 함</option>
            {TRANSPORTS.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
          </select>
          {err("transport")}
        </div>
      </div>

      {(["likes", "dislikes"] as const).map((name) => (
        <fieldset key={name}>
          <legend className={label}>{name === "likes" ? "좋아하는 것 (선택)" : "피하고 싶은 것 (선택)"}</legend>
          <div className="flex flex-wrap gap-2">
            {INTERESTS.map((i) => (
              <label key={i} className="cursor-pointer rounded-full border border-zinc-300 px-3 py-1 text-sm has-[:checked]:border-(--primary) has-[:checked]:bg-(--primary) has-[:checked]:text-(--on-primary) dark:border-zinc-700">
                <input type="checkbox" name={name} value={i} defaultChecked={arr(name).includes(i)} className="sr-only" />
                {i}
              </label>
            ))}
          </div>
          {err(name)}
        </fieldset>
      ))}

      {!edit && (
      <div>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" name="consent" required defaultChecked={str("consent") === "on"} className="mt-1" />
          <span>
            <Link href="/privacy" target="_blank" className="underline">개인정보 수집·이용</Link>에 동의합니다 (필수). 입력한 정보는 추천 계산에만 쓰고, 출발지는 본인에게만 보여요.
          </span>
        </label>
        {err("consent")}
      </div>
      )}

      {err("form")}
      <button type="submit" disabled={pending} className="rounded-lg btn-primary px-4 py-3 font-semibold">
        {pending ? "저장 중…" : edit ? "저장하기" : "시작하기"}
      </button>
    </form>
  );
}
