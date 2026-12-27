import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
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
      <div className="text-center">
        <h1 className="text-2xl font-bold tracking-tight">새 일정 만들기</h1>
        <p className="mt-1 text-sm text-zinc-500">{group.name}</p>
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
      <Link href={`/groups/${id}`} className="link-tap text-sm text-zinc-500 underline">그룹으로 돌아가기</Link>
    </>
  );
}

export default function NewRequestPage({ params }: PageProps<"/groups/[id]/requests/new">) {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-md flex-col items-center gap-6 px-4 py-10">
      <Suspense fallback={<p className="text-sm text-zinc-500">불러오는 중…</p>}>
        <NewRequestContent params={params} />
      </Suspense>
    </main>
  );
}
