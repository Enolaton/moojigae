import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { PastelAvatar } from "@/components/pastel-avatar";
import { StatusBadge } from "@/components/status-badge";
import { SkeletonBlock, SkeletonList } from "@/components/ui-skeleton";
import { invitePath, purposeLabel, type PublicMember } from "@/lib/groups";
import { resolveOutingStage } from "@/lib/outing-stage";
import { budgetLabel, purposesLabel, todayKst } from "@/lib/outings";
import { createClient } from "@/lib/supabase/server";
import { windowLabel } from "@/lib/time-window";
import { InviteCopyBox } from "./invite-copy-box";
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
  const [{ data: memberData }, { data: requests }] = await Promise.all([
    supabase.rpc("group_members_public", { p_group_id: id }),
    supabase
      .from("outing_requests")
      .select("id, target_date, start_hour, end_hour, budget_band, purposes, status, request_participants(submitted_at)")
      .eq("group_id", id)
      .order("target_date", { ascending: false })
      .limit(10),
  ]);
  const members = (memberData ?? []) as PublicMember[];
  const ownerName = members.find((m) => m.role === "owner")?.nickname;
  const today = todayKst();
  const outingRows = requests ?? [];

  return (
    <div className="rounded-xl border border-border-subtle bg-surface p-5 md:p-7">
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3 border-b border-border-subtle pb-4.5">
        <div className="min-w-0">
          <h1 className="[overflow-wrap:anywhere] text-[1.375rem] font-bold tracking-tight text-ink-primary">
            {group.name}
          </h1>
          <p className="mt-1 text-sm tabular-nums text-ink-muted">
            {purposeLabel(group.type)} · {members.length}/{group.max_members}명
            {ownerName && group.type !== "solo" ? ` · 만든 사람 ${ownerName}` : ""}
          </p>
        </div>
        <Link
          href={`/groups/${id}/requests/new`}
          className="btn-primary inline-flex min-h-[44px] items-center justify-center rounded-lg px-4 py-2 text-[0.875rem] font-semibold"
        >
          새 일정 만들기
        </Link>
      </div>

      <div className="grid grid-cols-1 gap-7 md:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)] md:gap-8">
        <div className="flex flex-col gap-6">
          {group.type !== "solo" && (
            <section aria-labelledby="group-invite-heading">
              <h2 id="group-invite-heading" className="mb-3 text-[0.9375rem] font-bold text-ink-primary">
                초대하기
              </h2>
              <InviteCopyBox inviteCode={group.invite_code} inviteHref={invitePath(group.invite_code)} />
            </section>
          )}

          <section aria-labelledby="group-members-heading">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h2 id="group-members-heading" className="text-[0.9375rem] font-bold text-ink-primary">
                멤버
              </h2>
              <span className="text-[0.8125rem] font-medium tabular-nums text-ink-muted">
                {members.length}/{group.max_members}명
              </span>
            </div>
            <ul className="divide-y divide-border-subtle">
              {members.map((m) => (
                <li key={m.user_id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <PastelAvatar name={m.nickname} size="md" />
                    <div className="min-w-0">
                      <p className="truncate text-ink-primary">
                        <strong className="font-semibold">{m.nickname}</strong>{" "}
                        <span className="text-xs text-ink-muted">
                          {m.age_band > 0 ? `${m.age_band}대 · ` : ""}
                          {m.role === "owner" ? "만든 사람" : "멤버"}
                          {m.user_id === userData.user.id ? " · 나" : ""}
                        </span>
                      </p>
                      {m.likes.length > 0 && (
                        <p className="truncate text-xs text-ink-muted">좋아함: {m.likes.join(", ")}</p>
                      )}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-xs text-ink-muted">
              닉네임·연령대·취향 태그만 공개되며, 집·회사 동네·성별·출발 지역은 비공개(RLS)로 보호돼요.
            </p>
            <div className="mt-2">
              <LeaveGroupButton
                groupId={id}
                groupName={group.name}
                isOwner={group.owner_id === userData.user.id}
                isLastMember={members.length <= 1}
              />
            </div>
          </section>
        </div>

        <section aria-labelledby="group-schedules-heading" className="flex flex-col">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 id="group-schedules-heading" className="text-[0.9375rem] font-bold text-ink-primary">
              일정 목록
            </h2>
            <span className="text-[0.8125rem] font-medium tabular-nums text-ink-muted">{outingRows.length}건</span>
          </div>

          {outingRows.length > 0 ? (
            <ul className="flex flex-col gap-2">
              {outingRows.map((r) => {
                const total = r.request_participants.length;
                const submitted = r.request_participants.filter((p) => p.submitted_at).length;
                const stageInfo = resolveOutingStage({
                  status: r.status,
                  submittedCount: submitted,
                  totalCount: total,
                  targetDate: r.target_date,
                  today,
                });
                const isActive = stageInfo.stage !== "done";
                return (
                  <li key={r.id}>
                    <Link
                      href={`/groups/${id}/requests/${r.id}`}
                      className={`flex min-h-[44px] flex-wrap items-center justify-between gap-2.5 rounded-lg border px-3.5 py-3 text-sm tabular-nums transition-colors hover:opacity-100 ${
                        isActive
                          ? "border-border-strong bg-surface-elevated hover:border-border-ink"
                          : "border-border-subtle bg-surface hover:border-border-strong hover:bg-surface-subtle"
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-ink-primary">{r.target_date}</p>
                        <p className="mt-0.5 text-xs text-ink-muted">
                          {windowLabel(r.start_hour, r.end_hour)} · {purposesLabel(r.purposes)} · 1인{" "}
                          {budgetLabel(r.budget_band)}
                        </p>
                      </div>
                      <StatusBadge stage={stageInfo.stage} submittedCount={submitted} totalCount={total} />
                    </Link>
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-border-strong bg-surface-subtle px-5 py-9 text-center">
              <p className="text-sm text-ink-secondary">아직 만든 일정이 없어요.</p>
              <Link
                href={`/groups/${id}/requests/new`}
                className="btn-primary inline-flex min-h-[44px] items-center justify-center rounded-lg px-4 py-2 text-sm font-semibold"
              >
                첫 일정 만들기
              </Link>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

function GroupDetailFallback() {
  return (
    <div
      role="status"
      aria-label="그룹 정보를 불러오는 중이에요"
      className="rounded-xl border border-border-subtle bg-surface p-5 md:p-7"
    >
      <span className="sr-only">그룹 정보를 불러오는 중이에요</span>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3 border-b border-border-subtle pb-4.5">
        <div className="flex flex-col gap-2">
          <SkeletonBlock className="h-7 w-44" />
          <SkeletonBlock className="h-4 w-32" />
        </div>
        <SkeletonBlock className="h-11 w-32 rounded-lg" />
      </div>
      <div className="grid grid-cols-1 gap-7 md:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)] md:gap-8">
        <div className="flex flex-col gap-5">
          <SkeletonBlock className="h-24 w-full rounded-lg" />
          <SkeletonList rows={3} label="멤버 목록을 불러오는 중이에요" />
        </div>
        <SkeletonList rows={3} label="일정 목록을 불러오는 중이에요" />
      </div>
    </div>
  );
}

export default function GroupPage({ params }: PageProps<"/groups/[id]">) {
  return (
    <main className="mx-auto flex w-full max-w-[1080px] flex-1 flex-col px-4 pb-14 pt-6 [word-break:keep-all] md:px-6 md:pb-16 md:pt-8">
      <div className="mb-2 flex items-center">
        <Link
          href="/groups"
          className="link-tap rounded-md text-sm text-ink-muted underline underline-offset-3 transition-colors hover:text-ink-primary"
        >
          내 그룹으로 돌아가기
        </Link>
      </div>
      <Suspense fallback={<GroupDetailFallback />}>
        <GroupDetail params={params} />
      </Suspense>
    </main>
  );
}
