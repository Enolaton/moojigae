import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { OnboardingForm } from "@/app/onboarding/form";
import { createClient } from "@/lib/supabase/server";
import { DeleteForm } from "./delete-form";

async function ProfileContent() {
  const supabase = await createClient();
  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) redirect("/login?next=/profile");

  const { data: p } = await supabase
    .from("profiles")
    .select("nickname, birth_year, gender, home_dong, work_dong, budget_band, transport, likes, dislikes")
    .eq("id", userData.user.id)
    .maybeSingle();
  if (!p) redirect("/onboarding?next=/profile");

  const defaults = {
    nickname: p.nickname,
    birth_year: String(p.birth_year),
    gender: p.gender ?? "",
    home_dong: p.home_dong ?? "",
    work_dong: p.work_dong ?? "",
    budget_band: p.budget_band === null ? "" : String(p.budget_band),
    transport: p.transport ?? "",
    likes: p.likes ?? [],
    dislikes: p.dislikes ?? [],
  };

  return (
    <>
      <OnboardingForm next="/" edit defaults={defaults} />
      <section className="w-full border-t border-zinc-200 pt-6 text-left dark:border-zinc-800">
        <h2 className="mb-2 text-base font-semibold">회원 탈퇴</h2>
        <DeleteForm />
      </section>
    </>
  );
}

export default function ProfilePage() {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-md flex-col items-center gap-6 px-4 py-10">
      <h1 className="text-2xl font-bold tracking-tight">내 정보</h1>
      <Suspense fallback={<p className="text-sm text-zinc-500">불러오는 중…</p>}>
        <ProfileContent />
      </Suspense>
      <Link href="/privacy" className="link-tap text-sm text-zinc-500 underline">개인정보처리방침</Link>
      <Link href="/" className="link-tap text-sm text-zinc-500 underline">홈으로</Link>
    </main>
  );
}
