import type { Metadata } from "next";
import Link from "next/link";
import { CONTACT_EMAIL, PRIVACY_UPDATED, SERVICE_NAME } from "@/lib/site";

export const metadata: Metadata = {
  title: `개인정보처리방침 · ${SERVICE_NAME}`,
};

const h2 = "mt-7 mb-2 text-base font-semibold";
const ul = "list-disc pl-5 text-sm leading-relaxed text-zinc-700 dark:text-zinc-300";
const p = "text-sm leading-relaxed text-zinc-700 dark:text-zinc-300";
const th = "border border-zinc-300 bg-zinc-50 px-2 py-1 text-left font-medium dark:border-zinc-700 dark:bg-zinc-900";
const td = "border border-zinc-300 px-2 py-1 align-top dark:border-zinc-700";

function Contact() {
  return CONTACT_EMAIL ? (
    <a href={`mailto:${CONTACT_EMAIL}`} className="underline">{CONTACT_EMAIL}</a>
  ) : (
    <>문의 이메일은 준비 중입니다.</>
  );
}

export default function PrivacyPage() {
  return (
    <main className="mx-auto min-h-screen w-full max-w-md px-4 py-10">
      <h1 className="text-2xl font-bold tracking-tight">개인정보처리방침</h1>
      <p className="mt-1 text-xs text-zinc-500">시행일: {PRIVACY_UPDATED}</p>
      <p className={`${p} mt-4`}>
        {SERVICE_NAME}(이하 ‘서비스’)는 이용자의 개인정보를 꼭 필요한 만큼만 받고, 「개인정보 보호법」에 따라 아래와 같이 처리합니다.
      </p>

      <h2 className={h2}>1. 처리하는 개인정보 항목과 처리 목적</h2>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-xs leading-relaxed">
          <thead>
            <tr>
              <th className={th}>구분</th>
              <th className={th}>항목</th>
              <th className={th}>목적</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className={td}>로그인(필수)</td>
              <td className={td}>이메일 주소 또는 카카오·구글 계정의 식별 정보(이메일, 고유 ID)</td>
              <td className={td}>회원 확인, 로그인 유지</td>
            </tr>
            <tr>
              <td className={td}>프로필(필수)</td>
              <td className={td}>닉네임, 출생연도</td>
              <td className={td}>그룹원 표시, 연령대별 추천, 만 14세 이상 확인</td>
            </tr>
            <tr>
              <td className={td}>프로필(선택)</td>
              <td className={td}>성별, 주로 있는 동네·직장·학교 동네(동 이름까지), 하루 예산, 이동수단, 좋아하는 것·피하고 싶은 것</td>
              <td className={td}>추천 정확도 향상. 입력하지 않아도 이용할 수 있습니다.</td>
            </tr>
            <tr>
              <td className={td}>일정 조건(필수)</td>
              <td className={td}>출발 지역 이름과 좌표(소수점 셋째 자리, 약 100m 단위), 오늘의 기분, 이동 허용도</td>
              <td className={td}>이동시간 계산과 장소 추천</td>
            </tr>
            <tr>
              <td className={td}>이용 기록</td>
              <td className={td}>그룹 가입, 일정 만들기 기록, 추천 결과, 투표, 후보 카드에 대한 반응(좋아요·싫어요·보류), 확정한 코스</td>
              <td className={td}>서비스 제공</td>
            </tr>
          </tbody>
        </table>
      </div>
      <ul className={`${ul} mt-2`}>
        <li>다른 그룹원에게는 닉네임, 연령대(예: 20대), 취향만 보이고 출발 지역은 본인에게만 보입니다.</li>
        <li>상세 주소, 전화번호, 정확한 실시간 위치는 받지 않습니다.</li>
        <li>수집한 정보를 인공지능 모델 학습에 사용하지 않습니다. 추천은 정해진 점수 계산식으로만 이루어집니다.</li>
        <li>가명정보는 처리하지 않습니다.</li>
      </ul>

      <h2 className={h2}>2. 처리 및 보유 기간</h2>
      <p className={p}>
        회원 탈퇴 시 지체 없이 파기합니다. 탈퇴하면 프로필, 내가 입력한 일정 조건, 투표, 후보 카드에 대한 반응, 로그인 정보가 삭제됩니다. 내가 만든 그룹은 가장 오래된 다른 멤버에게 넘어가고, 혼자 있는 그룹은 함께 삭제됩니다. 법령에서 별도로 보관하라고 정한 정보는 현재 받지 않습니다. 호스팅·데이터베이스 업체가 보안을 위해 남기는 접속 기록은 해당 업체의 정책에 따라 일정 기간 보관될 수 있습니다.
      </p>

      <h2 className={h2}>3. 개인정보의 제3자 제공</h2>
      <p className={p}>이용자의 개인정보를 제3자에게 제공하지 않습니다. 법령에 따라 수사기관 등의 적법한 요청이 있는 경우는 예외입니다.</p>

      <h2 className={h2}>4. 개인정보 처리 위탁과 국외 이전</h2>
      <p className={p}>서비스 운영을 위해 아래 업체에 처리를 맡기고 있습니다. 위탁받은 업체는 서비스 제공 범위에서만 정보를 처리합니다.</p>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full border-collapse text-xs leading-relaxed">
          <thead>
            <tr>
              <th className={th}>수탁자</th>
              <th className={th}>위탁 업무와 이전 항목</th>
              <th className={th}>소재 국가</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className={td}>Supabase</td>
              <td className={td}>데이터베이스 저장, 로그인 처리. 1번 표의 모든 항목</td>
              <td className={td}>호주(시드니)</td>
            </tr>
            <tr>
              <td className={td}>Vercel</td>
              <td className={td}>웹 서비스 호스팅. 서비스 이용 중 주고받는 정보 전체</td>
              <td className={td}>미국 등</td>
            </tr>
            <tr>
              <td className={td}>카카오</td>
              <td className={td}>이동시간 계산, 출발 지역 검색, 정한 장소 주변의 식당·카페·술·공원·쇼핑·문화·체험 검색. 출발 지역과 장소의 좌표, 이용자가 검색창에 입력한 지하철역·장소 이름을 전달하고 계정 등 이용자를 알아볼 수 있는 정보는 함께 보내지 않습니다.</td>
              <td className={td}>대한민국</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className={`${p} mt-2`}>
        Supabase와 Vercel은 서비스를 이용하는 시점에 네트워크를 통해 정보가 전송되며, 탈퇴 시까지 보관됩니다. 국외 이전에 동의하지 않으실 수 있으나, 이 경우 서비스를 이용할 수 없습니다.
      </p>

      <h2 className={h2}>5. 개인정보의 파기 절차와 방법</h2>
      <p className={p}>
        탈퇴 요청이 접수되면 데이터베이스에서 해당 정보를 삭제해 복구할 수 없게 합니다. 삭제는 서비스의 ‘내 정보 → 회원 탈퇴’에서 이용자가 직접 할 수 있습니다.
      </p>

      <h2 className={h2}>6. 이용자의 권리와 행사 방법</h2>
      <ul className={ul}>
        <li>
          <Link href="/profile" className="underline">내 정보</Link>에서 언제든 열람·수정하고, 회원 탈퇴로 삭제할 수 있습니다.
        </li>
        <li>그 밖의 열람·정정·삭제·처리정지 요구는 아래 문의처로 보내 주세요. 확인 후 지체 없이 처리합니다.</li>
        <li>만 14세 미만은 가입할 수 없습니다. 만 14세 미만의 정보가 수집된 사실을 알게 되면 즉시 삭제합니다.</li>
      </ul>

      <h2 className={h2}>7. 안전성 확보 조치</h2>
      <ul className={ul}>
        <li>접속 구간 암호화(HTTPS)</li>
        <li>데이터베이스 접근 규칙으로 다른 사람의 출발 지역과 개인 정보가 보이지 않게 제한</li>
        <li>추천 결과에는 개인별 출발지와 이동시간을 남기지 않음</li>
        <li>서비스 운영 키는 서버에서만 사용하고 이용자 화면에 노출하지 않음</li>
        <li>정보에 접근할 수 있는 사람을 서비스 운영자로 최소화</li>
      </ul>

      <h2 className={h2}>8. 쿠키 등 자동 수집 장치</h2>
      <p className={p}>
        로그인 상태를 유지하기 위한 쿠키를 사용하며, 광고나 이용자 추적에는 쓰지 않습니다. 브라우저 설정에서 쿠키를 거부할 수 있으나, 이 경우 로그인이 필요한 기능을 이용할 수 없습니다.
      </p>

      <h2 className={h2}>9. 개인정보 보호책임자와 문의처</h2>
      <ul className={ul}>
        <li>개인정보 보호책임자: {SERVICE_NAME} 운영자</li>
        <li>
          문의: <Contact />
        </li>
      </ul>

      <h2 className={h2}>10. 권익침해 구제 방법</h2>
      <p className={p}>개인정보 침해에 대한 신고나 상담은 아래 기관에 문의할 수 있습니다.</p>
      <ul className={`${ul} mt-1`}>
        <li>개인정보침해 신고센터: 국번 없이 118 (privacy.kisa.or.kr)</li>
        <li>개인정보분쟁조정위원회: kopico.go.kr</li>
        <li>대검찰청 사이버수사과: 국번 없이 1301</li>
        <li>경찰청 사이버수사국: 국번 없이 182</li>
      </ul>

      <p className="mt-8 text-center">
        <Link href="/" className="link-tap text-sm text-zinc-500 underline">홈으로</Link>
      </p>
    </main>
  );
}
