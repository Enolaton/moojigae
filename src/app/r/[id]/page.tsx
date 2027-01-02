import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { RecommendationCards, type RecommendationResult } from "@/components/recommendation-cards";
import { SkeletonBlock, SkeletonComparisonTable, SkeletonRecommendationList } from "@/components/ui-skeleton";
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
    <div className="rounded-xl border border-border-subtle bg-surface p-5 md:p-7">
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3 border-b border-border-subtle pb-4.5">
        <div className="min-w-0">
          <h1 className="text-[1.375rem] font-bold tracking-tight text-ink-primary">오늘 갈 곳 추천</h1>
          <p className="mt-1 text-sm text-ink-muted">
            모임 사람들의 조건을 모아 고른 곳이에요. 개인 출발지와 세부 조건은 포함되지 않아요.
          </p>
        </div>
        <Link
          href="/"
          className="btn-secondary inline-flex min-h-[44px] items-center justify-center rounded-lg px-4 py-2 text-[0.875rem] font-semibold"
        >
          {SERVICE_NAME}에서 우리 모임도 추천받기
        </Link>
      </div>
      <section className="w-full text-left" aria-label="공유된 추천 장소 목록">
        <RecommendationCards result={result} headcount={1} />
      </section>
    </div>
  );
}

function SharedResultFallback() {
  return (
    <div role="status" aria-label="추천 결과를 불러오는 중이에요" className="rounded-xl border border-border-subtle bg-surface p-5 md:p-7">
      <span className="sr-only">추천 결과를 불러오는 중이에요</span>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3 border-b border-border-subtle pb-4.5">
        <div className="flex flex-col gap-2">
          <SkeletonBlock className="h-7 w-40" />
          <SkeletonBlock className="h-4 w-72 max-w-full" />
        </div>
        <SkeletonBlock className="h-11 w-48 rounded-lg" />
      </div>
      <div className="flex flex-col gap-4">
        <SkeletonComparisonTable className="hidden md:block" />
        <SkeletonRecommendationList />
      </div>
    </div>
  );
}

export default function SharedPage({ params }: PageProps<"/r/[id]">) {
  return (
    <main className="mx-auto flex w-full max-w-[1080px] flex-1 flex-col px-4 pb-14 pt-6 [word-break:keep-all] md:px-6 md:pb-16 md:pt-8">
      <Suspense fallback={<SharedResultFallback />}>
        <SharedResult params={params} />
      </Suspense>
    </main>
  );
}
