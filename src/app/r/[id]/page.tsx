import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { RecommendationCards, type RecommendationResult } from "@/components/recommendation-cards";
import { isUuid } from "@/lib/outings";
import { SERVICE_NAME, SHARE_ENABLED } from "@/lib/site";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = {
  title: `추천 결과 · ${SERVICE_NAME}`,
  // 링크를 아는 사람만 보는 페이지라 검색에 노출하지 않는다.
  robots: { index: false, follow: false },
};

async function SharedResult({ params }: { params: PageProps<"/r/[id]">["params"] }) {
  const { id } = await params;
  if (!SHARE_ENABLED || !isUuid(id)) notFound();

  // 로그인 없이 호출 가능한 RPC. 추천 결과(result)만 돌려주고 개인 조건은 포함하지 않는다.
  const supabase = await createClient();
  const { data } = await supabase.rpc("get_shared_recommendation", { p_id: id });
  const result = data as RecommendationResult | null;
  if (!result || !Array.isArray(result.places)) notFound();

  return (
    <>
      <div className="text-center">
        <h1 className="text-2xl font-bold tracking-tight">오늘 갈 곳 추천</h1>
        <p className="mt-1 text-sm text-zinc-500">모임 사람들의 조건을 모아 고른 곳이에요.</p>
      </div>
      <section className="w-full text-left">
        <RecommendationCards result={result} headcount={1} />
      </section>
      <Link href="/" className="w-full rounded-lg border border-zinc-300 px-4 py-3 text-center text-sm dark:border-zinc-700">
        {SERVICE_NAME}에서 우리 모임도 추천받기
      </Link>
    </>
  );
}

export default function SharedPage({ params }: PageProps<"/r/[id]">) {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-md flex-col items-center gap-6 px-4 py-10">
      <Suspense fallback={<p className="text-sm text-zinc-500">불러오는 중…</p>}>
        <SharedResult params={params} />
      </Suspense>
    </main>
  );
}
