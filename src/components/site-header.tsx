"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense } from "react";
import styles from "./site-header.module.css";

function TopBar() {
  return (
    <header className={styles.topbar}>
      <div className={styles.topbarInner}>
        <Link href="/" className={styles.brand}>
          무지개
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
 * 모든 화면 최상단에 두는 7색 띠와 "무지개" 상단 바.
 * /login 은 본문에 큰 제목이 있으므로 7색 띠만 보여 준다.
 * cacheComponents(Partial Prerender)에서 동적 경로의 usePathname()은 중단(suspend)되므로
 * Suspense 로 감싸고, 동적 경로는 모두 상단 바를 표시하므로 fallback 도 TopBar 로 둔다.
 */
export function SiteHeader() {
  return (
    <>
      <div className={styles.spectrumBar} aria-hidden="true">
        <span />
        <span />
        <span />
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
