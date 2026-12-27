import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { invitePath, purposeLabel, type PublicMember } from "@/lib/groups";
import { createClient } from "@/lib/supabase/server";
import { LeaveGroupButton } from "./leave-group-button";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function GroupDetail({ params }: { params: PageProps<"/groups/[id]">["params"] }) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();

  const supabase = await createClient();
  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) redirect(`/login?next=/groups/${id}`);

  // 멤버가 아니면 RLS 때문에 행이 보이지 않는다.
  const { data: group } = await supabase
    .from("groups")
    .select("id, name, type, invite_code, max_members, owner_id")
    .eq("id", id)
    .maybeSingle();
  if (!group) notFound();

  // 집·회사 위치와 성별은 제외된 공개용 정보만 받는다.
  const { data } = await supabase.rpc("group_members_public", { p_group_id: id });
  const members = (data ?? []) as PublicMember[];

  // 일정 요청 목록(최근 순). 그룹 멤버라면 RLS 로 읽을 수 있다.
  const { data: requests } = await supabase
    .from("outing_requests")
    .select("id, target_date, status, request_participants(submitted_at)")
    .eq("group_id", id)
    .order("target_date", { ascending: false })
    .limit(10);

  return (
    <>
      <div className="text-center">
        <h1 className="text-2xl font-bold tracking-tight">{group.name}</h1>
        <p className="mt-1 text-sm text-zinc-500">
          {purposeLabel(group.type)} · {members.length}/{group.max_members}명
        </p>
      </div>

      {group.type !== "solo" && (
        <section className="w-full rounded-lg border border-zinc-300 p-4 text-left dark:border-zinc-700">
          <h2 className="text-base font-semibold">초대하기</h2>
          <p className="mt-2 break-all font-mono text-lg tracking-wider">{group.invite_code}</p>
          <p className="mt-1 break-all text-xs text-zinc-500">링크: {invitePath(group.invite_code)}</p>
          <p className="mt-2 text-xs text-zinc-500">코드나 링크를 받은 사람은 로그인 후 바로 참여할 수 있어요.</p>
        </section>
      )}

      <section className="w-full text-left">
        <h2 className="mb-2 text-base font-semibold">멤버</h2>
        <ul className="flex flex-col gap-2">
          {members.map((m) => (
            <li key={m.user_id} className="flex items-center justify-between rounded-lg border border-zinc-300 px-4 py-3 dark:border-zinc-700">
              <span>{m.nickname}</span>
              <span className="text-xs text-zinc-500">
                {m.role === "owner" ? "만든 사람" : "멤버"}
                {m.user_id === userData.user.id ? " · 나" : ""}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section className="w-full text-left">
        <h2 className="mb-2 text-base font-semibold">일정</h2>
        <Link
          href={`/groups/${id}/requests/new`}
          className="mb-3 block rounded-lg btn-primary px-4 py-3 text-center font-semibold"
        >
          새 일정 만들기
        </Link>
        {requests && requests.length > 0 ? (
          <ul className="flex flex-col gap-2">
            {requests.map((r) => {
              const total = r.request_participants.length;
              const submitted = r.request_participants.filter((p) => p.submitted_at).length;
              return (
                <li key={r.id}>
                  <Link
                    href={`/groups/${id}/requests/${r.id}`}
                    className="flex items-center justify-between rounded-lg border border-zinc-300 px-4 py-3 dark:border-zinc-700"
                  >
                    <span className="font-semibold">{r.target_date}</span>
                    <span className="text-sm text-zinc-500">입력 {submitted}/{total}명</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-sm text-zinc-500">아직 만든 일정이 없어요.</p>
        )}
      </section>

      <LeaveGroupButton
        groupId={id}
        groupName={group.name}
        isOwner={group.owner_id === userData.user.id}
        isLastMember={members.length <= 1}
      />
    </>
  );
}

export default function GroupPage({ params }: PageProps<"/groups/[id]">) {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-md flex-col items-center gap-6 px-4 py-10">
      <Suspense fallback={<p className="text-sm text-zinc-500">불러오는 중…</p>}>
        <GroupDetail params={params} />
      </Suspense>
      <Link href="/groups" className="link-tap text-sm text-zinc-500 underline">내 그룹으로 돌아가기</Link>
    </main>
  );
}
