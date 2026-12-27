import { redirect } from "next/navigation";
import { Suspense } from "react";
import { safeNextPath } from "@/lib/profile";
import { createClient } from "@/lib/supabase/server";
import { OnboardingForm } from "./form";

// 로그인·프로필 확인은 요청 시점에 쿠키를 읽으므로 Suspense 안에서 한다.
async function OnboardingContent({ searchParams }: { searchParams: PageProps<"/onboarding">["searchParams"] }) {
  const params = await searchParams;
  const next = safeNextPath(typeof params.next === "string" ? params.next : null);

  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect("/login?next=/onboarding");

  // 이미 프로필이 있으면 건너뛴다.
  const { data: profile } = await supabase.from("profiles").select("id").eq("id", data.user.id).maybeSingle();
  if (profile) redirect(next);

  return <OnboardingForm next={next} />;
}

export default function OnboardingPage({ searchParams }: PageProps<"/onboarding">) {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-md flex-col items-center gap-6 px-4 py-10">
      <div className="text-center">
        <h1 className="text-2xl font-bold tracking-tight">처음 오셨네요</h1>
        <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-300">
          몇 가지만 알려 주시면 그룹에 맞는 곳을 추천해 드려요.
        </p>
      </div>
      <Suspense fallback={<p className="text-sm text-zinc-500">불러오는 중…</p>}>
        <OnboardingContent searchParams={searchParams} />
      </Suspense>
    </main>
  );
}
