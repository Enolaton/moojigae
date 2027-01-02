"use client";

import { useActionState, useState } from "react";
import { PastelAvatar } from "@/components/pastel-avatar";
import type { PublicMember } from "@/lib/groups";
import { MAX_PURPOSES, PURPOSES } from "@/lib/outings";
import { BUDGET_BANDS } from "@/lib/profile";
import { hourSelectOptions } from "@/lib/time-window";
import { createRequest, type RequestFormState } from "../actions";

const initial: RequestFormState = { errors: {}, values: {} };
const field =
  "min-h-[44px] w-full rounded-lg border border-border-strong bg-surface px-3 py-2 text-sm text-ink-primary tabular-nums";
const chip =
  "inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-lg border border-border-strong bg-surface px-3.5 py-2 text-center text-[0.8125rem] font-semibold text-ink-secondary transition-colors has-[:checked]:border-accent has-[:checked]:bg-accent-soft has-[:checked]:text-accent";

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
  const selectedBudget = str("budget_band") || defaultBudget;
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
      <p role="alert" className="mt-1.5 text-sm font-medium text-danger">
        {errors[k]}
      </p>
    ) : null;

  return (
    <form action={action} className="flex w-full flex-col gap-5 text-left">
      <input type="hidden" name="group_id" value={groupId} />

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div>
          <label htmlFor="target_date" className="mb-1.5 block text-[0.8125rem] font-semibold text-ink-primary">
            날짜 *
          </label>
          <input
            id="target_date"
            name="target_date"
            type="date"
            required
            min={minDate}
            max={maxDate}
            value={date}
            onChange={(e) => handleDateChange(e.target.value)}
            className={field}
          />
          <p className="mt-1.5 text-xs text-ink-muted">오늘부터 10일 안의 날짜를 골라 주세요.</p>
          {err("target_date")}
        </div>

        <div>
          <p className="mb-1.5 block text-[0.8125rem] font-semibold text-ink-primary">만나는 시간</p>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="start_hour" className="sr-only">시작 시각</label>
              <select
                id="start_hour"
                name="start_hour"
                value={effectiveStartHour}
                onChange={(e) => handleStartHourChange(e.target.value)}
                className={field}
              >
                <option value="">시작 미정</option>
                {startOptions.map((h) => (
                  <option key={h} value={h}>{h}시</option>
                ))}
              </select>
              {err("start_hour")}
            </div>
            <div>
              <label htmlFor="end_hour" className="sr-only">종료 시각</label>
              <select
                id="end_hour"
                name="end_hour"
                value={effectiveEndHour}
                onChange={(e) => setEndHour(e.target.value)}
                className={field}
              >
                <option value="">종료 미정</option>
                {endOptions.map((h) => (
                  <option key={h} value={h}>{h === 24 ? "24시(자정)" : `${h}시`}</option>
                ))}
              </select>
              {err("end_hour")}
            </div>
          </div>
          <p className="mt-1.5 text-xs text-ink-muted">미정이면 낮 시간대(10~20시) 기준으로 혼잡도를 봐요.</p>
        </div>
      </div>

      <fieldset>
        <legend className="mb-1.5 block text-[0.8125rem] font-semibold text-ink-primary">
          1인 예산 (5단계) *
        </legend>
        <div className="flex flex-wrap gap-2 tabular-nums">
          {BUDGET_BANDS.map((b) => (
            <label key={b.value} className={chip}>
              <input
                type="radio"
                name="budget_band"
                value={b.value}
                required
                defaultChecked={selectedBudget === String(b.value)}
                className="sr-only"
              />
              {b.label}
            </label>
          ))}
        </div>
        <p className="mt-1.5 text-xs text-ink-muted">이번 일정에서 한 사람이 쓸 예산이에요.</p>
        {err("budget_band")}
      </fieldset>

      <fieldset>
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <legend className="text-[0.8125rem] font-semibold text-ink-primary">
            이번 일정의 목적 (최대 {MAX_PURPOSES}개)
          </legend>
          <span className="font-mono text-xs font-semibold tabular-nums text-accent">
            {purposes.length}/{MAX_PURPOSES} 선택
          </span>
        </div>
        <div className="flex flex-wrap gap-2">
          {PURPOSES.map((p) => {
            const checked = purposes.includes(p.value);
            const full = !checked && purposes.length >= MAX_PURPOSES;
            return (
              <label key={p.value} className={`${chip} ${full ? "cursor-not-allowed opacity-45" : ""}`}>
                <input
                  type="checkbox"
                  name="purposes"
                  value={p.value}
                  checked={checked}
                  disabled={full}
                  onChange={(e) =>
                    setPurposes((all) => (e.target.checked ? [...all, p.value] : all.filter((v) => v !== p.value)))
                  }
                  className="sr-only"
                />
                {p.label}
              </label>
            );
          })}
        </div>
        <p className="mt-1.5 text-xs text-ink-muted">고르지 않으면 ‘골고루’ 기준으로 찾아요.</p>
        {err("purposes")}
      </fieldset>

      <fieldset>
        <legend className="mb-1.5 block text-[0.8125rem] font-semibold text-ink-primary">이번에 가는 사람</legend>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {members.map((m) => {
            const isMe = m.user_id === myId;
            return (
              <label
                key={m.user_id}
                className="flex min-h-[44px] cursor-pointer items-center gap-3 rounded-lg border border-border-subtle bg-surface-subtle px-3.5 py-2.5 text-sm text-ink-primary transition-colors hover:border-border-strong"
              >
                <input
                  type="checkbox"
                  name="member_ids"
                  value={m.user_id}
                  defaultChecked={isMe || picked.includes(m.user_id)}
                  disabled={isMe}
                  className="h-4 w-4 accent-accent"
                />
                {/* 만든 사람은 항상 포함된다. 비활성 체크박스는 전송되지 않으므로 서버가 따로 넣는다. */}
                <PastelAvatar name={m.nickname} size="sm" />
                <span className="truncate font-medium">{m.nickname}</span>
                {isMe && <span className="ml-auto shrink-0 text-xs text-ink-muted">나 (항상 포함)</span>}
              </label>
            );
          })}
        </div>
        <p className="mt-1.5 text-xs text-ink-muted">
          일정을 만든 뒤 각 참여자가 출발 지역과 기분을 입력하며, 출발 좌표는 본인만 열람(RLS)할 수 있어요.
        </p>
      </fieldset>

      {errors.form && (
        <p role="alert" className="rounded-lg bg-danger-bg px-3.5 py-2.5 text-sm font-medium text-danger">
          {errors.form}
        </p>
      )}
      <button
        type="submit"
        disabled={pending}
        className="btn-primary min-h-[44px] w-full rounded-lg px-4 py-2.5 text-[0.9375rem] font-semibold"
      >
        {pending ? "만드는 중…" : "일정 만들기"}
      </button>
    </form>
  );
}
