import Link from "next/link";
import { DONG_ATTRIBUTION } from "@/lib/dongs";
import { CONTACT_EMAIL, SERVICE_NAME } from "@/lib/site";

const link = "underline underline-offset-2 transition-colors hover:text-ink-primary";
const navLink = "link-tap underline underline-offset-3 transition-colors hover:text-ink-primary";

/** 모든 화면 맨 아래에 두는 공통 푸터. 데이터 출처 고지, 개인정보처리방침, 문의처를 담는다. */
export function SiteFooter() {
  const [sgis, admdong, license] = DONG_ATTRIBUTION.links;
  return (
    <footer className="mx-auto w-full max-w-[1080px] px-4 pb-12 pt-5 text-xs leading-relaxed text-ink-muted md:px-6 md:pb-14">
      <div className="border-t border-border-subtle pt-5 md:flex md:gap-10">
        <div className="md:w-44 md:shrink-0">
          <p className="font-semibold text-ink-secondary">{SERVICE_NAME}</p>
          <nav className="mt-1 flex flex-wrap gap-x-3" aria-label="서비스 정보">
            <Link href="/privacy" className={navLink}>개인정보처리방침</Link>
            {CONTACT_EMAIL ? (
              <a href={`mailto:${CONTACT_EMAIL}`} className={navLink}>문의하기</a>
            ) : (
              <span className="inline-flex min-h-11 items-center">문의 이메일 준비 중</span>
            )}
          </nav>
        </div>
        <section className="mt-3 md:mt-0" aria-label="데이터 출처">
          <h2 className="font-semibold text-ink-secondary">데이터 출처</h2>
          <ul className="mt-1.5 list-disc space-y-1 pl-4">
            <li>
              날씨·혼잡도·카드 소비 등 실시간 도시데이터와 문화행사: 서울 열린데이터광장(
              <a href="https://data.seoul.go.kr" target="_blank" rel="noopener noreferrer" className={link}>data.seoul.go.kr</a>)
            </li>
            <li>이동 시간·주변 장소 검색: 카카오</li>
            <li>
              날씨 예보(단기·중기예보): 기상청(공공데이터포털{" "}
              <a href="https://www.data.go.kr" target="_blank" rel="noopener noreferrer" className={link}>www.data.go.kr</a>)
            </li>
            <li>
              미세먼지 예보(대기오염정보): 한국환경공단 에어코리아(
              <a href="https://www.airkorea.or.kr" target="_blank" rel="noopener noreferrer" className={link}>www.airkorea.or.kr</a>, 공공누리 제3유형)
            </li>
            <li>
              공연 정보: (재)예술경영지원센터 공연예술통합전산망(
              <a href="https://www.kopis.or.kr" target="_blank" rel="noopener noreferrer" className={link}>www.kopis.or.kr</a>)
            </li>
            <li>
              축제·행사 정보: 한국관광공사 TourAPI(
              <a href="https://api.visitkorea.or.kr" target="_blank" rel="noopener noreferrer" className={link}>api.visitkorea.or.kr</a>)
            </li>
            <li>
              행정동 위치: 통계청{" "}
              <a href={sgis.href} target="_blank" rel="noopener noreferrer" className={link}>{sgis.label}</a>{" "}
              행정동 경계(공공누리 제1유형)를{" "}
              <a href={admdong.href} target="_blank" rel="noopener noreferrer" className={link}>{admdong.label}</a>가 가공해{" "}
              <a href={license.href} target="_blank" rel="noopener noreferrer" className={link}>{license.label}</a>로 배포한 자료를 바탕으로, 동마다 대표 좌표만 추출해 사용했습니다.
            </li>
          </ul>
        </section>
      </div>
    </footer>
  );
}
