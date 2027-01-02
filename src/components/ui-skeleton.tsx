// PR 2~4 화면에서 로딩 시 레이아웃 튐(CLS)을 막는 스켈레톤 프리미티브 모음.

export function SkeletonBlock({ className = "h-3 w-full" }: { className?: string }) {
  return <div aria-hidden="true" className={`rounded bg-border-subtle motion-safe:animate-pulse ${className}`} />;
}

export function SkeletonCard({ lines = 2, showFooter = true, className = "" }: { lines?: number; showFooter?: boolean; className?: string }) {
  return (
    <div aria-hidden="true" className={`flex flex-col gap-3 rounded-xl border border-border-subtle bg-surface p-4 ${className}`}>
      <div className="flex items-center justify-between gap-3">
        <SkeletonBlock className="h-3.5 w-28" />
        <SkeletonBlock className="h-5 w-16 rounded-md" />
      </div>
      <SkeletonBlock className="h-5 w-2/3" />
      {Array.from({ length: lines }, (_, i) => (
        <SkeletonBlock key={i} className={i === lines - 1 ? "h-3 w-4/5" : "h-3 w-full"} />
      ))}
      {showFooter && (
        <div className="mt-1 flex items-center justify-between border-t border-border-subtle pt-3">
          <SkeletonBlock className="h-3.5 w-20" />
          <SkeletonBlock className="h-5 w-24 rounded-md" />
        </div>
      )}
    </div>
  );
}

export function SkeletonList({
  rows = 3,
  variant = "row",
  label = "목록을 불러오는 중이에요",
  className = "",
}: {
  rows?: number;
  variant?: "row" | "card";
  label?: string;
  className?: string;
}) {
  return (
    <div role="status" aria-label={label} className={`flex flex-col gap-2.5 ${className}`}>
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }, (_, i) =>
        variant === "card" ? (
          <SkeletonCard key={i} />
        ) : (
          <div key={i} aria-hidden="true" className="flex items-center justify-between gap-3 rounded-lg border border-border-subtle bg-surface px-3.5 py-3">
            <div className="flex items-center gap-2.5">
              <SkeletonBlock className="h-8 w-8 shrink-0 rounded-full" />
              <div className="flex flex-col gap-1.5">
                <SkeletonBlock className="h-3.5 w-24" />
                <SkeletonBlock className="h-3 w-36" />
              </div>
            </div>
            <SkeletonBlock className="h-6 w-20 rounded-md" />
          </div>
        ),
      )}
    </div>
  );
}

/** 추천 결과 3곳 데스크톱 비교표와 동일한 높이·열 구조의 스켈레톤. */
export function SkeletonComparisonTable({ rows = 3, label = "추천 비교표를 불러오는 중이에요", className = "" }: { rows?: number; label?: string; className?: string }) {
  return (
    <div role="status" aria-label={label} className={`overflow-hidden rounded-lg border border-border-subtle bg-surface ${className}`}>
      <span className="sr-only">{label}</span>
      <div aria-hidden="true" className="grid grid-cols-5 gap-3 border-b border-border-subtle bg-surface-subtle px-3 py-2.5">
        <SkeletonBlock className="h-3 w-10" />
        <SkeletonBlock className="h-3 w-20" />
        <SkeletonBlock className="h-3 w-12 justify-self-end" />
        <SkeletonBlock className="h-3 w-16" />
        <SkeletonBlock className="h-3 w-14 justify-self-end" />
      </div>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} aria-hidden="true" className="grid grid-cols-5 items-center gap-3 border-b border-border-subtle px-3 py-3 last:border-b-0">
          <SkeletonBlock className="h-3.5 w-8" />
          <SkeletonBlock className="h-3.5 w-24" />
          <SkeletonBlock className="h-3.5 w-14 justify-self-end" />
          <SkeletonBlock className="h-5 w-16 rounded-md" />
          <SkeletonBlock className="h-3.5 w-16 justify-self-end" />
        </div>
      ))}
    </div>
  );
}

/** 추천 장소 카드(모바일 1열 · 데스크톱 좌측 본문 + 우측 200px 투표 칸)와 동일한 레이아웃 스켈레톤. */
export function SkeletonRecommendationCard({ className = "" }: { className?: string }) {
  return (
    <div aria-hidden="true" className={`grid grid-cols-1 gap-3.5 rounded-xl border border-border-subtle bg-surface p-4 lg:grid-cols-[minmax(0,1fr)_200px] ${className}`}>
      <div className="flex flex-col gap-2.5">
        <div className="flex items-center justify-between gap-3">
          <SkeletonBlock className="h-5 w-32" />
          <SkeletonBlock className="h-5 w-16" />
        </div>
        <SkeletonBlock className="h-8 w-full rounded-lg" />
        <SkeletonBlock className="h-3 w-5/6" />
        <SkeletonBlock className="h-3 w-2/3" />
        <SkeletonBlock className="mt-1 h-3.5 w-1/2" />
      </div>
      <div className="flex flex-col justify-between gap-3 border-t border-border-subtle pt-3 lg:border-l lg:border-t-0 lg:pl-4 lg:pt-0">
        <div className="flex flex-col gap-2">
          <SkeletonBlock className="h-3.5 w-2/3" />
          <SkeletonBlock className="h-1.5 w-full rounded-full" />
        </div>
        <SkeletonBlock className="h-11 w-full rounded-lg" />
      </div>
    </div>
  );
}

export function SkeletonRecommendationList({ count = 3, label = "추천 장소를 계산하고 있어요", className = "" }: { count?: number; label?: string; className?: string }) {
  return (
    <div role="status" aria-label={label} className={`flex flex-col gap-3.5 ${className}`}>
      <span className="sr-only">{label}</span>
      {Array.from({ length: count }, (_, i) => <SkeletonRecommendationCard key={i} />)}
    </div>
  );
}
