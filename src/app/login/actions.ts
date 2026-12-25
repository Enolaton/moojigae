"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { resolveProvider, signInErrorMessage, validateEmail, validatePassword } from "@/lib/auth";
import { safeNextPath } from "@/lib/profile";
import { createClient } from "@/lib/supabase/server";

export interface AuthFormState {
  error?: string;
  /** 오류가 아닌 안내(예: 인증 메일 발송). */
  notice?: string;
  email?: string;
}

async function siteOrigin(): Promise<string> {
  const h = await headers();
  return h.get("origin") ?? process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";
}

const text = (form: FormData, key: string): string => {
  const v = form.get(key);
  return typeof v === "string" ? v : "";
};

// 소셜 로그인(카카오·구글). 제공자는 허용 목록에서만 고른다.
export async function signInWithProvider(formData: FormData) {
  const provider = resolveProvider(formData.get("provider"));
  if (!provider) redirect("/login?error=start");

  const next = safeNextPath(text(formData, "next"));
  const origin = await siteOrigin();
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: provider.supabase as "kakao" | "google",
    options: { redirectTo: `${origin}/auth/callback?next=${encodeURIComponent(next)}` },
  });

  if (error || !data.url) redirect("/login?error=start");
  redirect(data.url);
}

export async function signUpWithEmail(_prev: AuthFormState, form: FormData): Promise<AuthFormState> {
  const email = text(form, "email").trim();
  const password = text(form, "password");
  const next = safeNextPath(text(form, "next"));

  const problem = validateEmail(email) ?? validatePassword(password);
  if (problem) return { error: problem, email };
  if (password !== text(form, "password_confirm")) return { error: "비밀번호가 서로 달라요.", email };

  const origin = await siteOrigin();
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: { emailRedirectTo: `${origin}/auth/callback?next=${encodeURIComponent(next)}` },
  });

  if (error) {
    if (error.code === "weak_password") return { error: "비밀번호가 너무 약해요. 더 길게 만들어 주세요.", email };
    if (error.code === "over_email_send_rate_limit" || error.code === "over_request_rate_limit") {
      return { error: "요청이 너무 많아요. 잠시 후 다시 시도해 주세요.", email };
    }
    // 기본 메일 서버(커스텀 SMTP 미설정)는 팀 멤버 외 주소로 보내지 못해 email_address_not_authorized 가 난다.
    // 사용자에게는 상세를 숨기고, 원인 파악용으로 코드만 서버 로그에 남긴다(이메일 주소는 남기지 않는다).
    console.error("signUp failed:", error.code ?? error.status);
    return { error: "가입하지 못했어요. 잠시 후 다시 시도해 주세요.", email };
  }

  // 이메일 인증을 끈 환경에서는 가입과 동시에 세션이 생긴다.
  if (data.session) redirect(`/onboarding?next=${encodeURIComponent(next)}`);

  // 이미 가입된 이메일이면 Supabase 가 메일을 보내지 않고도 성공처럼 응답한다. 계정 존재 여부는 숨겨야 하므로
  // 같은 문구를 보여 주되, 메일이 오지 않는 흔한 이유를 함께 안내한다.
  return {
    notice:
      "인증 메일을 보냈어요. 메일의 링크를 누르면 가입이 완료돼요. 메일이 오지 않는다면 이미 가입한 이메일일 수 있어요. 구글·카카오로 가입했다면 그 방식으로 로그인해 주세요.",
    email,
  };
}

export async function signInWithEmail(_prev: AuthFormState, form: FormData): Promise<AuthFormState> {
  const email = text(form, "email").trim();
  const password = text(form, "password");
  const next = safeNextPath(text(form, "next"));

  if (validateEmail(email) || password.length === 0) return { error: "이메일과 비밀번호를 입력해 주세요.", email };

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) return { error: signInErrorMessage(error.code), email };

  redirect(next);
}

export async function requestPasswordReset(_prev: AuthFormState, form: FormData): Promise<AuthFormState> {
  const email = text(form, "email").trim();
  if (validateEmail(email)) return { error: "이메일 주소를 확인해 주세요.", email };

  const origin = await siteOrigin();
  const supabase = await createClient();
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${origin}/auth/callback?next=${encodeURIComponent("/auth/reset")}`,
  });
  if (error && (error.code === "over_email_send_rate_limit" || error.code === "over_request_rate_limit")) {
    return { error: "요청이 너무 많아요. 잠시 후 다시 시도해 주세요.", email };
  }
  // 화면 문구는 바꾸지 않고(가입 여부를 숨긴다), 발송 실패를 알 수 있게 코드만 서버 로그에 남긴다.
  if (error) console.error("resetPassword failed:", error.code ?? error.status);

  // 가입 여부와 관계없이 같은 안내를 보여 준다.
  return { notice: "가입된 이메일이라면 재설정 링크를 보냈어요.", email };
}

export async function updatePassword(_prev: AuthFormState, form: FormData): Promise<AuthFormState> {
  const password = text(form, "password");
  const problem = validatePassword(password);
  if (problem) return { error: problem };
  if (password !== text(form, "password_confirm")) return { error: "비밀번호가 서로 달라요." };

  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect("/login");

  const { error } = await supabase.auth.updateUser({ password });
  if (error) {
    return { error: error.code === "same_password" ? "이전과 다른 비밀번호를 입력해 주세요." : "변경하지 못했어요. 다시 시도해 주세요." };
  }
  redirect("/");
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/");
}
