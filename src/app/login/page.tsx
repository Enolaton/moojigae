import type { Metadata } from "next";
import { Suspense } from "react";
import { SOCIAL_PROVIDERS } from "@/lib/auth";
import { signInWithProvider } from "./actions";
import { EmailForm } from "./email-form";

export const metadata: Metadata = {
  // 주소에 초대 코드(next)가 담길 수 있어 검색에 노출하지 않는다.
  robots: { index: false, follow: false },
};

const ERRORS: Record<string, string> = {
  start: "로그인을 시작하지 못했어요. 잠시 후 다시 시도해 주세요.",
  callback: "로그인에 실패했어요. 다시 시도해 주세요.",
};

// 제공자별 버튼 색. 각 서비스의 브랜드 가이드에 맞는지는 배포 전에 확인한다.
const STYLE: Record<string, string> = {
  kakao: "bg-[#FEE500] text-[#191919]",
  google: "border border-zinc-300 bg-white text-zinc-800 dark:border-[#8E918F] dark:bg-[#131314] dark:text-[#E3E3E3]",
};

// searchParams 는 요청 시점 값이라 Suspense 안에서 읽는다.
async function LoginContent({ searchParams }: { searchParams: PageProps<"/login">["searchParams"] }) {
  const params = await searchParams;
  const error = typeof params.error === "string" ? ERRORS[params.error] : undefined;
  const next = typeof params.next === "string" ? params.next : "/";

  return (
    <>
      {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}
      <div className="flex w-full flex-col gap-2">
        {SOCIAL_PROVIDERS.map((p) => (
          <form key={p.id} action={signInWithProvider}>
            <input type="hidden" name="provider" value={p.id} />
            <input type="hidden" name="next" value={next} />
            <button type="submit" className={`w-full rounded-lg px-4 py-3 font-semibold hover:brightness-95 ${STYLE[p.id]}`}>
              {p.label}
            </button>
          </form>
        ))}
      </div>
      <div className="flex w-full items-center gap-3 text-xs text-zinc-400" aria-hidden>
        <span className="h-px flex-1 bg-zinc-200 dark:bg-zinc-700" />
        또는
        <span className="h-px flex-1 bg-zinc-200 dark:bg-zinc-700" />
      </div>
      <EmailForm next={next} />
    </>
  );
}

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center gap-5 px-4 py-10 text-center">
      <h1 className="text-3xl font-bold tracking-tight">무지개</h1>
      <p className="text-zinc-600 dark:text-zinc-300">
        로그인하고 친구·연인·가족과 함께 오늘 갈 곳을 정해 보세요.
      </p>
      <Suspense fallback={<div className="h-48 w-full" aria-hidden />}>
        <LoginContent searchParams={searchParams} />
      </Suspense>
      <p className="text-xs text-zinc-500">
        처음 가입한 방식으로 로그인해 주세요. 방식이 다르면 별도의 계정이 만들어져요.
        <br />
        만 14세 이상만 이용할 수 있어요.
      </p>
    </main>
  );
}
