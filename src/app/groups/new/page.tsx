import Link from "next/link";
import { Suspense } from "react";
import { requireSavedPreferences } from "../saved-preferences";
import { GroupForm } from "./form";

async function NewGroupContent() {
  const saved = await requireSavedPreferences("/groups/new");
  return <GroupForm savedLikes={saved.likes} savedDislikes={saved.dislikes} />;
}

export default function NewGroupPage() {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-md flex-col items-center gap-6 px-4 py-10">
      <div className="text-center">
        <h1 className="text-2xl font-bold tracking-tight">새 그룹 만들기</h1>
        <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-300">
          목적에 맞춰 추천 기준이 달라져요. 최대 8명까지 함께할 수 있어요.
        </p>
      </div>
      <Suspense fallback={<p className="text-sm text-zinc-500">불러오는 중…</p>}>
        <NewGroupContent />
      </Suspense>
      <Link href="/groups" className="link-tap text-sm text-zinc-500 underline">내 그룹으로 돌아가기</Link>
    </main>
  );
}
