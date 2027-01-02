import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { SkeletonBlock } from "@/components/ui-skeleton";
import type { PublicMember } from "@/lib/groups";
import { addDays, isUuid, MAX_DAYS_AHEAD, todayKst } from "@/lib/outings";
import { nowHourKst } from "@/lib/time-window";
import { createClient } from "@/lib/supabase/server";
import { RequestForm } from "./form";

async function NewRequestContent({ params }: { params: PageProps<"/groups/[id]/requests/new">["params"] }) {
  const { id } = await params;
  if (!isUuid(id)) notFound();

  const supabase = await createClient();
  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) redirect(`/login?next=${encodeURIComponent(`/groups/${id}/requests/new`)}`);

  const [{ data: group }, { data }, { data: profile }] = await Promise.all([
    supabase.from("groups").select("id, name").eq("id", id).maybeSingle(),
    supabase.rpc("group_members_public", { p_group_id: id }),
    supabase.from("profiles").select("budget_band").eq("id", userData.user.id).maybeSingle(),
  ]);
  if (!group) notFound();
  const members = (data ?? []) as PublicMember[];

  // 날짜 계산은 요청 시점 값이라 쿠키를 읽은 뒤에 한다.
  const today = todayKst();

  return (
    <>
      <div className="mb-2 flex items-center">
        <Link
          href={`/groups/${id}`}
          className="link-tap rounded-md text-sm text-ink-muted underline underline-offset-3 transition-colors hover:text-ink-primary"
        >
          그룹으로 돌아가기
        </Link>
      </div>
      <div className="rounded-xl border border-border-subtle bg-surface p-5 md:p-7">
        <div className="mb-6 border-b border-border-subtle pb-4">
          <h1 className="text-[1.375rem] font-bold tracking-tight text-ink-primary">새 일정 만들기</h1>
          <p className="mt-1 text-sm text-ink-muted">{group.name}</p>
        </div>
        <RequestForm
          groupId={id}
          members={members}
          myId={userData.user.id}
          minDate={today}
          maxDate={addDays(today, MAX_DAYS_AHEAD)}
          nowHour={nowHourKst()}
          defaultBudget={profile?.budget_band ? String(profile.budget_band) : ""}
        />
      </div>
    </>
  );
}

function NewRequestFallback() {
  return (
    <div
      role="status"
      aria-label="새 일정 입력 화면을 불러오는 중이에요"
      className="mt-11 rounded-xl border border-border-subtle bg-surface p-5 md:p-7"
    >
      <span className="sr-only">새 일정 입력 화면을 불러오는 중이에요</span>
      <div className="mb-6 flex flex-col gap-2 border-b border-border-subtle pb-4">
        <SkeletonBlock className="h-7 w-40" />
        <SkeletonBlock className="h-4 w-28" />
      </div>
      <div className="flex flex-col gap-5">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <SkeletonBlock className="h-11 w-full rounded-lg" />
          <SkeletonBlock className="h-11 w-full rounded-lg" />
        </div>
        <SkeletonBlock className="h-11 w-full rounded-lg" />
        <SkeletonBlock className="h-24 w-full rounded-lg" />
        <SkeletonBlock className="h-11 w-full rounded-lg" />
      </div>
    </div>
  );
}

export default function NewRequestPage({ params }: PageProps<"/groups/[id]/requests/new">) {
  return (
    <main className="mx-auto flex w-full max-w-[840px] flex-1 flex-col px-4 pb-14 pt-6 [word-break:keep-all] md:px-6 md:pb-16 md:pt-8">
      <Suspense fallback={<NewRequestFallback />}>
        <NewRequestContent params={params} />
      </Suspense>
    </main>
  );
}
