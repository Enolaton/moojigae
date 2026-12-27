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
      <div className={`${styles.actionStack} ${styles.actionStackSingle}`}>
        <Link href="/login" className={styles.btnPrimary}>시작하기</Link>
      </div>
    );
  }

  const { data: profile } = await supabase.from("profiles").select("nickname").eq("id", data.user.id).maybeSingle();
  if (!profile) {
    return (
      <div className={`${styles.actionStack} ${styles.actionStackSingle}`}>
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
        <section className={styles.heroBand} aria-labelledby="main-title">
          <div className={styles.heroInner}>
            <div className={styles.heroCopy}>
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
          </div>
        </section>

        {/* 진행 흐름 시각 예시 (데스크톱 960px+: 시안 B 3열 가로 흐름, 960px 미만: 기존 세로 흐름, 누를 수 없는 정적 셸) */}
        <aside className={styles.exampleBand} aria-label="성수동 모임 진행 예시">
          <div className={styles.exampleInner}>
            <p className={styles.editorialCaption}>성수동으로 정해진 모임 예시</p>

            <ol className={styles.stageGrid}>
              <li className={`${styles.stageCol} ${styles.stagePrimary}`}>
                <div className={styles.stageBody}>
                  <h2 className={styles.beatTitle}>먼저 만날 동네를 투표해요</h2>
                  <ul className={styles.pollBars}>
                    <li className={`${styles.pollRow} ${styles.pollWinner}`}>
                      <div className={styles.pollMeta}>
                        <span className={styles.pollName}>성수동</span>
                        <span className={styles.pollStat}>
                          <span>2표</span>
                          <span className={styles.pollConfirm}>확정</span>
                        </span>
                      </div>
                      <div className={styles.barTrack} aria-hidden="true">
                        <div className={styles.barFill} style={{ width: "67%" }} />
                      </div>
                    </li>
                    <li className={styles.pollRow}>
                      <div className={styles.pollMeta}>
                        <span className={styles.pollName}>연남동</span>
                        <span className={styles.pollStat}>1표</span>
                      </div>
                      <div className={styles.barTrack} aria-hidden="true">
                        <div className={styles.barFill} style={{ width: "33%" }} />
                      </div>
                    </li>
                    <li className={styles.pollRow}>
                      <div className={styles.pollMeta}>
                        <span className={styles.pollName}>을지로</span>
                        <span className={styles.pollStat}>0표</span>
                      </div>
                      <div className={styles.barTrack} aria-hidden="true">
                        <div className={styles.barFill} style={{ width: "0%" }} />
                      </div>
                    </li>
                  </ul>
                </div>
              </li>

              <li className={styles.stageCol}>
                <div className={styles.stageBody}>
                  <h2 className={styles.beatTitle}>주변 후보를 카드마다 골라요</h2>
                  <div className={styles.candidateLine}>
                    <span className={koreanChip}>한식</span>
                    <span className={styles.candidateName}>골목 국밥집</span>
                    <span className={styles.candidateArea}>성수동 주변</span>
                  </div>
                  <ul className={styles.tallyLine} aria-label="카드 반응 집계">
                    <li className={`${styles.tallyItem} ${styles.tallyLike}`}>
                      <span className={styles.likeDot} aria-hidden="true" />
                      좋아요 2
                    </li>
                    <li className={styles.tallyItem}>보류 1</li>
                    <li className={styles.tallyItem}>싫어요 0</li>
                  </ul>
                  <p className={styles.tallyNote}>절반 이상 좋아요를 받아 일정에 담겼어요.</p>
                </div>
              </li>

              <li className={styles.stageCol}>
                <div className={styles.stageBody}>
                  <h2 className={styles.beatTitle}>하나씩 이어 오늘 코스를 쌓아요</h2>
                  <ol className={styles.courseSteps}>
                    <li className={styles.courseStep}>
                      <span className={styles.courseStepName}>성수동</span>
                      <span className={styles.courseStepState}>만날 동네</span>
                    </li>
                    <li className={styles.courseStep}>
                      <span className={koreanChip}>한식</span>
                      <span className={styles.courseStepName}>골목 국밥집</span>
                      <span className={`${styles.courseStepState} ${styles.courseStepDone}`}>확정</span>
                    </li>
                    <li className={styles.courseStep}>
                      <span className={cafeChip}>카페</span>
                      <span className={styles.courseStepName}>동네 로스터리</span>
                      <span className={`${styles.courseStepState} ${styles.courseStepDone}`}>확정</span>
                    </li>
                    <li className={styles.courseStep}>
                      <span className={parkChip}>공원</span>
                      <span className={styles.courseStepName}>근처 숲공원</span>
                      <span className={styles.courseStepState}>고르는 중</span>
                    </li>
                  </ol>
                </div>
              </li>
            </ol>
          </div>
        </aside>
      </main>
    </div>
  );
}
