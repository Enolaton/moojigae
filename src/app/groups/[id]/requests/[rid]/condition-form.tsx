"use client";

import { useActionState, useState } from "react";
import { MOODS } from "@/lib/outings";
import type { Region } from "@/lib/regions";
import { TOLERANCES } from "@/lib/travel";
import { saveCondition, type RequestFormState } from "../actions";
import { RegionPicker } from "./region-picker";

const chip =
  "cursor-pointer rounded-lg border border-zinc-300 px-2 py-3 text-center text-sm has-[:checked]:border-(--primary) has-[:checked]:bg-(--primary) has-[:checked]:text-(--on-primary) dark:border-zinc-700";

export interface ConditionDefaults {
  start_label: string;
  start_lat: string;
  start_lng: string;
  mood: string;
  travel_tolerance: string;
}

export function ConditionForm({
  groupId,
  requestId,
  defaults,
  saved,
}: {
  groupId: string;
  requestId: string;
  defaults: ConditionDefaults;
  saved: boolean;
}) {
  const [state, action, pending] = useActionState(saveCondition, { errors: {}, values: {} } as RequestFormState);
  const { errors, values } = state;
  const str = (k: keyof ConditionDefaults) => (typeof values[k] === "string" ? (values[k] as string) : defaults[k]);
  const err = (k: string) =>
    errors[k] ? (
      <p role="alert" className="mt-1 text-sm text-red-600 dark:text-red-400">
        {errors[k]}
      </p>
    ) : null;

  // 고른 출발 지역. 저장에 실패해 되돌아왔을 때도 고른 값을 유지한다.
  const [picked, setPicked] = useState<Region | null>(() => {
    const label = str("start_label");
    const lat = Number(str("start_lat"));
    const lng = Number(str("start_lng"));
    return label && str("start_lat") !== "" && Number.isFinite(lat) && Number.isFinite(lng) ? { label, lat, lng } : null;
  });

  return (
    <form action={action} className="flex w-full flex-col gap-5 text-left">
      <input type="hidden" name="group_id" value={groupId} />
      <input type="hidden" name="request_id" value={requestId} />
      <input type="hidden" name="start_label" value={picked?.label ?? ""} />
      <input type="hidden" name="start_lat" value={picked ? String(picked.lat) : ""} />
      <input type="hidden" name="start_lng" value={picked ? String(picked.lng) : ""} />

      <div>
        <span className="mb-1 block text-sm font-medium">출발 지역 *</span>
        {picked ? (
          <p className="rounded-lg bg-zinc-100 px-3 py-2 text-sm dark:bg-zinc-800">
            {picked.label}
            <button type="button" onClick={() => setPicked(null)} className="ml-2 text-xs text-zinc-500 underline">
              바꾸기
            </button>
          </p>
        ) : (
          <RegionPicker onPick={setPicked} />
        )}
        <p className="mt-1 text-xs text-zinc-500">출발할 곳과 가까운 지하철역이나 동네를 고르면 돼요. 전국 어디든 괜찮아요. 정확한 주소는 저장하지 않고, 다른 멤버에게도 보이지 않아요.</p>
        {err("start_label")}
      </div>

      <fieldset>
        <legend className="mb-1 block text-sm font-medium">오늘의 기분 *</legend>
        <div className="grid grid-cols-2 gap-2">
          {MOODS.map((m) => (
            <label key={m.value} className={chip}>
              <input type="radio" name="mood" value={m.value} required defaultChecked={str("mood") === m.value} className="sr-only" />
              {m.label}
            </label>
          ))}
        </div>
        {err("mood")}
      </fieldset>

      <fieldset>
        <legend className="mb-1 block text-sm font-medium">오늘 이동은 얼마나 괜찮나요? *</legend>
        <div className="grid grid-cols-3 gap-2">
          {TOLERANCES.map((t) => (
            <label key={t.value} className={chip}>
              <input type="radio" name="travel_tolerance" value={t.value} required defaultChecked={str("travel_tolerance") === t.value} className="sr-only" />
              {t.label}
            </label>
          ))}
        </div>
        <p className="mt-1 text-xs text-zinc-500">적게: 한 방향 20분 이내 · 보통: 45분 이내가 좋아요 · 상관없어요: 거리 제한 없이 골라요.</p>
        {err("travel_tolerance")}
      </fieldset>

      {errors.form && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{errors.form}</p>}
      <button
        type="submit"
        disabled={pending}
        className="rounded-lg btn-primary px-4 py-3 font-semibold"
      >
        {pending ? "저장 중…" : saved ? "조건 수정하기" : "조건 입력 완료"}
      </button>
      {pending && (
        <p role="status" className="text-center text-xs text-zinc-500">
          마지막 입력이면 추천을 계산해요. 10~20초 걸려요.
        </p>
      )}
    </form>
  );
}
