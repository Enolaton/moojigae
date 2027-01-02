"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense } from "react";
import { SERVICE_NAME } from "@/lib/site";
import styles from "./site-header.module.css";

function BrandMark() {
  return (
    <svg width="26" height="26" viewBox="0 0 28 28" fill="none" aria-hidden="true" className={styles.brandMark}>
      <rect
        x="0.75"
        y="0.75"
        width="26.5"
        height="26.5"
        rx="8"
        fill="var(--cat-coral-bg)"
        stroke="var(--color-border-strong)"
        strokeWidth="1"
      />
      <path d="M7 18.5a7 7 0 0 1 14 0" stroke="#C55B3D" strokeWidth="2.1" strokeLinecap="round" />
      <path d="M10 18.5a4 4 0 0 1 8 0" stroke="#368A72" strokeWidth="2.1" strokeLinecap="round" />
    </svg>
  );
}

function TopBar() {
  return (
    <header className={styles.topbar}>
      <div className={styles.topbarInner}>
        <Link href="/" className={styles.brand}>
          <BrandMark />
          <span className={styles.brandTitle}>{SERVICE_NAME}</span>
        </Link>
        <span className={styles.brandTag}>서울 모임 장소·일정 결정</span>
      </div>
    </header>
  );
}

function RouteTopBar() {
  const pathname = usePathname();
  if (pathname === "/login") return null;
  return <TopBar />;
}

/**
 * 모든 화면 최상단에 두는 4색 파스텔 헤어라인과 "무지개" 상단 바.
 * /login 은 본문에 큰 제목이 있으므로 헤어라인만 보여 준다.
 * cacheComponents(Partial Prerender)에서 동적 경로의 usePathname()은 중단(suspend)되므로
 * Suspense 로 감싸고, 동적 경로는 모두 상단 바를 표시하므로 fallback 도 TopBar 로 둔다.
 */
export function SiteHeader() {
  return (
    <>
      <div className={styles.pastelHairline} aria-hidden="true">
        <span />
        <span />
        <span />
        <span />
      </div>
      <Suspense fallback={<TopBar />}>
        <RouteTopBar />
      </Suspense>
    </>
  );
}
