import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { purposeLabel } from "@/lib/groups";
import { createClient } from "@/lib/supabase/server";
import { LeftGroupNotice } from "./left-group-notice";

// 로그인·그룹 조회·완료 안내는 요청 시점 값(쿠키·searchParams)을 읽으므로 Suspense 안에서 한다.
async function GroupList({ searchParams }: { searchParams: PageProps<"/groups">["searchParams"] }) {
  const supabase = await createClient();
  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) redirect("/login?next=/groups");

  const { left } = await searchParams;
  const leftToken = typeof left === "string" && left.length > 0 ? left : null;

  // RLS 가 내가 속한 그룹만 돌려준다.
  const { data: groups } = await supabase
    .from("groups")
    .select("id, name, type, max_members")
    .order("created_at", { ascending: false });

  return (
    <>
      {leftToken && <LeftGroupNotice key={leftToken} />}
      {!groups || groups.length === 0 ? (
        <p className="text-sm text-zinc-500">아직 속한 그룹이 없어요. 첫 그룹을 만들어 보세요.</p>
      ) : (
        <ul className="flex w-full flex-col gap-2">
          {groups.map((g) => (
            <li key={g.id}>
              <Link
                href={`/groups/${g.id}`}
                className="flex items-center justify-between gap-3 rounded-lg border border-zinc-300 px-4 py-3 hover:bg-zinc-50 dark:border-zinc-700 dark:hover:bg-zinc-900"
              >
                <span className="font-semibold">{g.name}</span>
                <span className="text-sm text-zinc-500">{purposeLabel(g.type)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export default function GroupsPage({ searchParams }: PageProps<"/groups">) {
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col items-center gap-6 px-4 py-10">
      <h1 className="text-2xl font-bold tracking-tight">내 그룹</h1>
      <Suspense fallback={<p className="text-sm text-zinc-500">불러오는 중…</p>}>
        <GroupList searchParams={searchParams} />
      </Suspense>
      <Link
        href="/groups/new"
        className="rounded-lg btn-primary px-5 py-3 font-semibold"
      >
        새 그룹 만들기
      </Link>
      <Link href="/" className="link-tap text-sm text-zinc-500 underline">홈으로</Link>
    </main>
  );
}
