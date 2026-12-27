import { redirect } from "next/navigation";
import { Suspense } from "react";
import { createClient } from "@/lib/supabase/server";
import { ResetForm } from "./form";

// 재설정 메일의 링크를 거쳐 로그인된 상태로 들어온다. 세션이 없으면 로그인으로 보낸다.
async function Content() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect("/login?error=callback");
  return <ResetForm />;
}

export default function ResetPage() {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-md flex-col items-center justify-center gap-5 px-4 text-center">
      <h1 className="text-2xl font-bold tracking-tight">새 비밀번호 설정</h1>
      <Suspense fallback={<div className="h-32 w-full" aria-hidden />}>
        <Content />
      </Suspense>
    </main>
  );
}
