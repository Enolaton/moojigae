import localFont from "next/font/local";
import Link from "next/link";
import { Suspense } from "react";
import { signOut } from "@/app/login/actions";
import { parseCategoryLabel } from "@/lib/category-color";
import { createClient } from "@/lib/supabase/server";
import styles from "./home.module.css";

// 홈 화면은 2026-12-10의 "색은 분류 칩과 반응 버튼에만" 규칙의 의도적인 예외다(시안 D 확정).
// 글꼴(Pretendard 한글 서브셋)과 시안 D 색 토큰은 이 메인 화면에만 적용한다.
const pretendard = localFont({
  src: [
    { path: "./fonts/Pretendard-Regular.subset.woff2", weight: "400", style: "normal" },
    { path: "./fonts/Pretendard-SemiBold.subset.woff2", weight: "600", style: "normal" },
    { path: "./fonts/Pretendard-Bold.subset.woff2", weight: "700", style: "normal" },
  ],
  display: "swap",
  adjustFontFallback: false,
  fallback: ["Apple SD Gothic Neo", "Malgun Gothic", "Noto Sans KR", "sans-serif"],
});

function categoryChipClass(label: string) {
  const hue = parseCategoryLabel(label)?.hue ?? "gray";
  return `cat cat-${hue}`;
}

// 로그인 상태는 요청 시점에 쿠키를 읽어야 하므로 정적 셸 밖(Suspense)에서 스트리밍한다.
async function Actions() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();

  if (!data.user) {
    return (
      <div className={styles.actionStack}>
        <Link href="/login" className={styles.btnPrimary}>시작하기</Link>
      </div>
    );
  }

  const { data: profile } = await supabase.from("profiles").select("nickname").eq("id", data.user.id).maybeSingle();
  if (!profile) {
    return (
      <div className={styles.actionStack}>
        <Link href="/onboarding" className={styles.btnPrimary}>프로필 입력하기</Link>
      </div>
    );
  }

  return (
    <div className={styles.authBlock}>
      <div className={styles.greetingBox}>
        <p className={styles.greetingName}>{profile.nickname}님, 안녕하세요!</p>
        <p className={styles.greetingHelp}>새 그룹을 만들거나 초대 코드로 들어가세요.</p>
      </div>
      <div className={styles.actionStack}>
        <Link href="/groups/new" className={styles.btnPrimary}>그룹 만들기</Link>
        <Link href="/join" className={styles.btnSecondary}>코드로 그룹 입장하기</Link>
      </div>
      <nav className={styles.utilityLinks} aria-label="내 계정 메뉴">
        <Link href="/groups" className={`link-tap ${styles.utilityLink}`}>내 그룹 보기</Link>
        <Link href="/profile" className={`link-tap ${styles.utilityLink}`}>내 정보</Link>
        <form action={signOut}>
          <button type="submit" className={`link-tap ${styles.utilityLink}`}>로그아웃</button>
        </form>
      </nav>
    </div>
  );
}

export default function Home() {
  const koreanChip = categoryChipClass("한식");
  const cafeChip = categoryChipClass("카페");
  // parseCategoryLabel은 음식점·카페 분류 전용이라 공원은 gray가 되므로, 시안 D대로 globals.css의 .cat-green을 쓴다.
  const parkChip = "cat cat-green";

  return (
    <div className={`${pretendard.className} ${styles.homeRoot}`}>
      <div className={styles.spectrumBar} aria-hidden="true">
        <span />
        <span />
        <span />
        <span />
        <span />
        <span />
        <span />
      </div>

      <header className={styles.topbar}>
        <div className={styles.topbarInner}>
          <Link href="/" className={styles.brand}>무지개</Link>
          <span className={styles.brandTag}>서울 모임 장소·일정 결정</span>
        </div>
      </header>

      <main className={styles.pageMain}>
        <section className={styles.leadCol} aria-labelledby="main-title">
          <div>
            <h1 id="main-title" className={styles.heroHeading}>
              서로 다른 우리가 모여,
              <br />
              오늘 서울에서 갈 곳을 정해요.
            </h1>
            <p className={styles.heroSub}>
              서울 주요 장소 3곳을 추천받아 투표하고, 확정된 곳 주변에서 식당·카페 같은 일정을 하나씩 이어 쌓아요.
            </p>
          </div>

          <div className={styles.actionsSlot}>
            <Suspense fallback={<div className={styles.actionsFallback} aria-hidden="true" />}>
              <Actions />
            </Suspense>
          </div>
        </section>

        {/* 진행 흐름 시각 예시 (누를 수 없는 정적 일러스트) */}
        <aside className={styles.flowSheet} aria-label="이용 흐름 예시">
          <div className={styles.sheetHead}>
            <h2 className={styles.sheetTitle}>진행 흐름</h2>
            <span className={styles.exampleBadge}>예시 화면</span>
          </div>

          <div className={`${styles.flowStage} ${styles.stage1}`}>
            <div className={styles.stageHeader}>
              <span className={styles.stageNum}>01</span>
              <h3 className={styles.stageName}>어디 갈래 · 서울 장소 3곳 투표</h3>
            </div>
            <ul className={styles.voteList}>
              <li className={`${styles.voteRow} ${styles.voteRowSelected}`}>
                <span className={styles.votePlace}>
                  <span className={styles.votePlaceName}>성수동 (예시)</span>
                  <span className={styles.votePlaceNote}>투표로 첫 장소 확정</span>
                </span>
                <span className={styles.voteCount}>2표 · 확정</span>
              </li>
              <li className={styles.voteRow}>
                <span className={styles.votePlace}>
                  <span className={styles.votePlaceName}>연남동 (예시)</span>
                  <span className={styles.votePlaceNote}>추천 후보</span>
                </span>
                <span className={styles.voteCount}>1표</span>
              </li>
              <li className={styles.voteRow}>
                <span className={styles.votePlace}>
                  <span className={styles.votePlaceName}>을지로 (예시)</span>
                  <span className={styles.votePlaceNote}>추천 후보</span>
                </span>
                <span className={styles.voteCount}>0표</span>
              </li>
            </ul>
          </div>

          <div className={`${styles.flowStage} ${styles.stage2}`}>
            <div className={styles.stageHeader}>
              <span className={styles.stageNum}>02</span>
              <h3 className={styles.stageName}>뭐 할래 · 항목 하나씩 카드 반응</h3>
            </div>
            <div className={styles.cardSpecimen}>
              <div className={styles.cardTop}>
                <div className={styles.cardMetaGroup}>
                  <span className={koreanChip}>한식</span>
                  <span className={styles.cardSub}>성수동 주변 식당 후보</span>
                </div>
                <span className={styles.exampleBadge}>예시</span>
              </div>
              <p className={styles.cardName}>성수 국밥집 (예시)</p>
              <div className={styles.reactionRow} aria-hidden="true">
                <span className={`${styles.reactionPill} react-like`}>좋아요</span>
                <span className={`${styles.reactionPill} ${styles.reactionNeutral}`}>보류</span>
                <span className={`${styles.reactionPill} ${styles.reactionNeutral}`}>싫어요</span>
              </div>
            </div>

            <div className={styles.courseTrail} aria-label="쌓인 코스 예시">
              <span>코스 예시</span>
              <span className={styles.trailStep}>성수동</span>
              <span className={styles.trailSep} aria-hidden="true">/</span>
              <span className={styles.trailStep}>
                <span className={koreanChip}>한식</span> 국밥
              </span>
              <span className={styles.trailSep} aria-hidden="true">/</span>
              <span className={styles.trailStep}>
                <span className={cafeChip}>카페</span>
              </span>
              <span className={styles.trailSep} aria-hidden="true">/</span>
              <span className={styles.trailStep}>
                <span className={parkChip}>공원</span>
              </span>
            </div>
          </div>
        </aside>
      </main>
    </div>
  );
}
