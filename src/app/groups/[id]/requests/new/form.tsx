"use client";

import { useActionState, useState } from "react";
import type { PublicMember } from "@/lib/groups";
import { MAX_PURPOSES, PURPOSES } from "@/lib/outings";
import { BUDGET_BANDS } from "@/lib/profile";
import { hourSelectOptions } from "@/lib/time-window";
import { createRequest, type RequestFormState } from "../actions";

const initial: RequestFormState = { errors: {}, values: {} };
const field = "w-full rounded-lg border border-zinc-300 bg-transparent px-3 py-2 dark:border-zinc-700";
const chip =
  "cursor-pointer rounded-lg border border-zinc-300 px-3 py-3 text-center text-sm has-[:checked]:border-(--primary) has-[:checked]:bg-(--primary) has-[:checked]:text-(--on-primary) dark:border-zinc-700";

export function RequestForm({
  groupId,
  members,
  myId,
  minDate,
  maxDate,
  nowHour,
  defaultBudget,
}: {
  groupId: string;
  members: PublicMember[];
  myId: string;
  minDate: string;
  maxDate: string;
  /** 지금 한국 시각의 '시'. 오늘 날짜를 고르면 이 시각 이후만 고를 수 있다. */
  nowHour: number;
  defaultBudget: string;
}) {
  const [state, action, pending] = useActionState(createRequest, initial);
  const { errors, values } = state;
  const fresh = Object.keys(values).length === 0;
  const str = (k: string) => (typeof values[k] === "string" ? (values[k] as string) : "");
  const list = (k: string) => (Array.isArray(values[k]) ? (values[k] as string[]) : []);
  // 처음에는 모두 선택. 오류로 되돌아왔을 때는 사용자가 고른 그대로 보여 준다.
  const picked = fresh ? members.map((m) => m.user_id) : list("member_ids");
  const [purposes, setPurposes] = useState<string[]>(() => list("purposes"));
  const [date, setDate] = useState(() => str("target_date"));
  const [startHour, setStartHour] = useState(() => str("start_hour"));
  const [endHour, setEndHour] = useState(() => str("end_hour"));
  const isToday = date === minDate;
  // 오늘이면 지금 '시' 이후만, 종료는 시작보다 늦은 시각만 고를 수 있다.
  const {
    startHour: effectiveStartHour,
    endHour: effectiveEndHour,
    startOptions,
    endOptions,
  } = hourSelectOptions(isToday, nowHour, startHour, endHour);
  const handleDateChange = (nextDate: string) => {
    const next = hourSelectOptions(nextDate === minDate, nowHour, startHour, endHour);
    setDate(nextDate);
    setStartHour(next.startHour);
    setEndHour(next.endHour);
  };
  const handleStartHourChange = (nextStartHour: string) => {
    const next = hourSelectOptions(isToday, nowHour, nextStartHour, endHour);
    setStartHour(next.startHour);
    setEndHour(next.endHour);
  };
  const err = (k: string) =>
    errors[k] ? (
      <p role="alert" className="mt-1 text-sm text-red-600 dark:text-red-400">
        {errors[k]}
      </p>
    ) : null;

  return (
    <form action={action} className="flex w-full flex-col gap-5 text-left">
      <input type="hidden" name="group_id" value={groupId} />

      <div>
        <label htmlFor="target_date" className="mb-1 block text-sm font-medium">날짜 *</label>
        <input id="target_date" name="target_date" type="date" required min={minDate} max={maxDate} value={date} onChange={(e) => handleDateChange(e.target.value)} className={field} />
        {err("target_date")}
      </div>

      <div>
        <p className="mb-1 block text-sm font-medium">만나는 시간</p>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label htmlFor="start_hour" className="mb-1 block text-xs text-zinc-500">시작</label>
            <select
              id="start_hour"
              name="start_hour"
              value={effectiveStartHour}
              onChange={(e) => handleStartHourChange(e.target.value)}
              className={field}
            >
              <option value="">미정</option>
              {startOptions.map((h) => (
                <option key={h} value={h}>{h}시</option>
              ))}
            </select>
            {err("start_hour")}
          </div>
          <div>
            <label htmlFor="end_hour" className="mb-1 block text-xs text-zinc-500">종료</label>
            <select
              id="end_hour"
              name="end_hour"
              value={effectiveEndHour}
              onChange={(e) => setEndHour(e.target.value)}
              className={field}
            >
              <option value="">미정</option>
              {endOptions.map((h) => (
                <option key={h} value={h}>{h === 24 ? "24시(자정)" : `${h}시`}</option>
              ))}
            </select>
            {err("end_hour")}
          </div>
        </div>
        <p className="mt-1 text-xs text-zinc-500">정하지 않아도 돼요. 미정이면 낮 시간대(10~20시) 기준으로 혼잡도를 봐요.</p>
      </div>

      <div>
        <label htmlFor="budget_band" className="mb-1 block text-sm font-medium">1인 예산 *</label>
        <select id="budget_band" name="budget_band" required defaultValue={str("budget_band") || defaultBudget} className={field}>
          <option value="">골라 주세요</option>
          {BUDGET_BANDS.map((b) => (
            <option key={b.value} value={b.value}>{b.label}</option>
          ))}
        </select>
        <p className="mt-1 text-xs text-zinc-500">이번 일정에서 한 사람이 쓸 예산이에요.</p>
        {err("budget_band")}
      </div>

      <fieldset>
        <legend className="mb-1 block text-sm font-medium">이번 일정의 목적은 무엇인가요?</legend>
        <div className="grid grid-cols-3 gap-2">
          {PURPOSES.map((p) => {
            const checked = purposes.includes(p.value);
            const full = !checked && purposes.length >= MAX_PURPOSES;
            return (
              <label key={p.value} className={`${chip} ${full ? "cursor-not-allowed opacity-40" : ""}`}>
                <input
                  type="checkbox"
                  name="purposes"
                  value={p.value}
                  checked={checked}
                  disabled={full}
                  onChange={(e) => setPurposes((all) => (e.target.checked ? [...all, p.value] : all.filter((v) => v !== p.value)))}
                  className="sr-only"
                />
                {p.label}
              </label>
            );
          })}
        </div>
        <p className="mt-1 text-xs text-zinc-500">{MAX_PURPOSES}개까지 고를 수 있어요. 고르지 않으면 골고루 찾아요.</p>
        {err("purposes")}
      </fieldset>

      <fieldset>
        <legend className="mb-1 block text-sm font-medium">이번에 가는 사람</legend>
        <div className="flex flex-col gap-2">
          {members.map((m) => {
            const isMe = m.user_id === myId;
            return (
              <label
                key={m.user_id}
                className="flex cursor-pointer items-center gap-3 rounded-lg border border-zinc-300 px-4 py-3 dark:border-zinc-700"
              >
                <input
                  type="checkbox"
                  name="member_ids"
                  value={m.user_id}
                  defaultChecked={isMe || picked.includes(m.user_id)}
                  disabled={isMe}
                />
                {/* 만든 사람은 항상 포함된다. 비활성 체크박스는 전송되지 않으므로 서버가 따로 넣는다. */}
                <span>{m.nickname}</span>
                {isMe && <span className="text-xs text-zinc-500">나 (항상 포함)</span>}
              </label>
            );
          })}
        </div>
      </fieldset>

      {errors.form && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{errors.form}</p>}
      <button
        type="submit"
        disabled={pending}
        className="rounded-lg btn-primary px-4 py-3 font-semibold"
      >
        {pending ? "만드는 중…" : "일정 만들기"}
      </button>
    </form>
  );
}
