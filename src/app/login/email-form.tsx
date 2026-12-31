"use client";

import { useActionState, useState } from "react";
import { requestPasswordReset, signInWithEmail, signUpWithEmail, type AuthFormState } from "./actions";

type Mode = "signin" | "signup" | "forgot";

const input = "w-full rounded-lg border border-zinc-300 bg-transparent px-3 py-2 dark:border-zinc-700";
const primary = "w-full rounded-lg btn-primary px-4 py-3 font-semibold";
const initial: AuthFormState = {};

function Messages({ state }: { state: AuthFormState }) {
  return (
    <>
      {state.error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{state.error}</p>}
      {state.notice && <p role="status" className="text-sm text-emerald-600">{state.notice}</p>}
    </>
  );
}

function SignIn({ next, switchTo }: { next: string; switchTo: (m: Mode) => void }) {
  const [state, action, pending] = useActionState(signInWithEmail, initial);
  return (
    <form action={action} className="flex w-full flex-col gap-3 text-left">
      <input type="hidden" name="next" value={next} />
      <input name="email" type="email" autoComplete="email" placeholder="이메일" required defaultValue={state.email} className={input} />
      <input name="password" type="password" autoComplete="current-password" placeholder="비밀번호" required className={input} />
      <Messages state={state} />
      <button type="submit" disabled={pending} className={primary}>{pending ? "확인 중…" : "이메일로 로그인"}</button>
      <div className="flex justify-between text-sm text-zinc-500">
        <button type="button" onClick={() => switchTo("signup")} className="underline">회원가입</button>
        <button type="button" onClick={() => switchTo("forgot")} className="underline">비밀번호를 잊었어요</button>
      </div>
    </form>
  );
}

function SignUp({ next, switchTo }: { next: string; switchTo: (m: Mode) => void }) {
  const [state, action, pending] = useActionState(signUpWithEmail, initial);
  return (
    <form action={action} className="flex w-full flex-col gap-3 text-left">
      <input type="hidden" name="next" value={next} />
      <input name="email" type="email" autoComplete="email" placeholder="이메일" required defaultValue={state.email} className={input} />
      <input name="password" type="password" autoComplete="new-password" placeholder="비밀번호 (8자 이상, 영문+숫자)" required className={input} />
      <input name="password_confirm" type="password" autoComplete="new-password" placeholder="비밀번호 확인" required className={input} />
      <Messages state={state} />
      <button type="submit" disabled={pending} className={primary}>{pending ? "가입 중…" : "이메일로 가입"}</button>
      <button type="button" onClick={() => switchTo("signin")} className="link-tap text-sm text-zinc-500 underline">이미 계정이 있어요</button>
    </form>
  );
}

function Forgot({ switchTo }: { switchTo: (m: Mode) => void }) {
  const [state, action, pending] = useActionState(requestPasswordReset, initial);
  return (
    <form action={action} className="flex w-full flex-col gap-3 text-left">
      <input name="email" type="email" autoComplete="email" placeholder="가입한 이메일" required defaultValue={state.email} className={input} />
      <Messages state={state} />
      <button type="submit" disabled={pending} className={primary}>{pending ? "보내는 중…" : "재설정 링크 받기"}</button>
      <button type="button" onClick={() => switchTo("signin")} className="link-tap text-sm text-zinc-500 underline">로그인으로 돌아가기</button>
    </form>
  );
}

export function EmailForm({ next }: { next: string }) {
  const [mode, setMode] = useState<Mode>("signin");
  // key 로 폼을 바꿔 끼워 이전 모드의 오류·입력이 남지 않게 한다.
  if (mode === "signup") return <SignUp key="signup" next={next} switchTo={setMode} />;
  if (mode === "forgot") return <Forgot key="forgot" switchTo={setMode} />;
  return <SignIn key="signin" next={next} switchTo={setMode} />;
}
