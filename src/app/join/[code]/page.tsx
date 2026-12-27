import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { requireSavedPreferences } from "@/app/groups/saved-preferences";
import { JoinForm } from "./form";

export const metadata: Metadata = {
  // 초대 링크는 받은 사람만 보는 페이지라 검색에 노출하지 않는다.
  robots: { index: false, follow: false },
};

// 초대 코드는 영문 대문자·숫자만 쓴다. 형식이 다르면 DB 에 묻지 않고 404 로 처리한다.
// 로그인과 성향 체크(프로필)가 끝나지 않았으면 각각 로그인·온보딩을 거쳐 이 화면으로 돌아온다.
async function JoinContent({ params }: { params: PageProps<"/join/[code]">["params"] }) {
  const { code } = await params;
  if (!/^[A-Za-z0-9]{1,32}$/.test(code)) notFound();
  const saved = await requireSavedPreferences(`/join/${code}`);
  return <JoinForm code={code} savedLikes={saved.likes} savedDislikes={saved.dislikes} />;
}

export default function JoinPage({ params }: PageProps<"/join/[code]">) {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-md flex-col items-center justify-center gap-6 px-4 py-10 text-center">
      <h1 className="text-2xl font-bold tracking-tight">그룹에 참여하기</h1>
      <p className="text-sm text-zinc-600 dark:text-zinc-300">
        참여하면 이 그룹의 멤버에게 닉네임과 연령대, 취향 태그가 보여요. 집·회사 동네와 성별은 보이지 않아요.
      </p>
      <Suspense fallback={<div className="h-12 w-full" aria-hidden />}>
        <JoinContent params={params} />
      </Suspense>
      <Link href="/" className="link-tap text-sm text-zinc-500 underline">처음으로</Link>
    </main>
  );
}
