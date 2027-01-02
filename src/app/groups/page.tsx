import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { PastelAvatar } from "@/components/pastel-avatar";
import { StatusBadge } from "@/components/status-badge";
import { SkeletonBlock, SkeletonCard } from "@/components/ui-skeleton";
import { purposeLabel, type PublicMember } from "@/lib/groups";
import {
  formatMemberNames,
  formatShortDate,
  partitionGroups,
  type GroupCardData,
  type GroupOutingSummary,
} from "@/lib/group-list";
import { resolveOutingStage } from "@/lib/outing-stage";
import { todayKst } from "@/lib/outings";
import { currentUserId } from "@/lib/supabase/auth";
import { createClient } from "@/lib/supabase/server";
import { LeftGroupNotice } from "./left-group-notice";

interface RawGroupRow {
  id: string;
  name: string;
  type: string;
  max_members: number;
  owner_id: string;
  group_members: { user_id: string }[] | null;
  outing_requests: GroupOutingSummary[] | null;
}

interface GroupListCardData extends GroupCardData {
  memberNicknames: string[];
}

function confirmedPlaceName(outing: GroupOutingSummary): string | null {
  if (outing.status !== "confirmed") return null;
  const confirmedItems = outing.outing_items
    .filter((item) => item.status === "confirmed" && Boolean(item.name?.trim()))
    .sort((a, b) => a.position - b.position);
  const firstPlace = confirmedItems.find((item) => item.kind === "place") ?? confirmedItems[0];
  return firstPlace?.name?.trim() || null;
}

function GroupCard({
  group,
  upcoming,
  today,
}: {
  group: GroupListCardData;
  upcoming?: GroupOutingSummary;
  today: string;
}) {
  const isIdle = !upcoming;
  const avatarNames = group.memberNicknames.slice(0, 3);
  const totalCount = upcoming ? upcoming.request_participants.length : null;
  const submittedCount = upcoming
    ? upcoming.request_participants.filter((p) => Boolean(p.submitted_at)).length
    : null;
  const stageInfo = upcoming
    ? resolveOutingStage({
        status: upcoming.status,
        submittedCount,
        totalCount,
        targetDate: upcoming.target_date,
        today,
      })
    : null;
  const placeName = upcoming ? confirmedPlaceName(upcoming) : null;

  return (
    <li>
      <Link
        href={`/groups/${group.id}`}
        className={`flex h-full min-h-[44px] flex-col rounded-xl border p-4.5 transition-colors hover:opacity-100 ${
          isIdle
            ? "border-border-subtle bg-surface-subtle hover:border-border-strong hover:bg-surface"
            : "border-border-strong bg-surface hover:border-border-ink hover:bg-surface-elevated"
        }`}
      >
        <div className={upcoming ? "pb-3.5" : undefined}>
          <div className="flex items-center justify-between gap-2 text-[0.8125rem] tabular-nums text-ink-muted">
            <span>
              {purposeLabel(group.type)} · {group.memberCount}/{group.maxMembers}명
            </span>
            {group.isOwner && group.type !== "solo" && (
              <span
                className={`shrink-0 rounded-md px-2 py-0.5 text-xs font-semibold text-ink-secondary ${
                  isIdle ? "border border-border-subtle bg-surface" : "bg-surface-subtle"
                }`}
              >
                만든 사람
              </span>
            )}
          </div>

          <p className="mt-2 [overflow-wrap:anywhere] text-base font-bold leading-snug tracking-tight text-ink-primary">
            {group.name}
          </p>

          {group.memberNames && (
            <div className="mt-2.5 flex items-center gap-2">
              {avatarNames.length > 0 && (
                <div className="flex shrink-0 -space-x-1.5" aria-hidden="true">
                  {avatarNames.map((nickname, idx) => (
                    <PastelAvatar
                      key={`${nickname}-${idx}`}
                      name={nickname}
                      size="sm"
                      className={isIdle ? "ring-2 ring-surface-subtle" : "ring-2 ring-surface"}
                    />
                  ))}
                </div>
              )}
              <p className="min-w-0 truncate text-[0.8125rem] leading-snug text-ink-secondary">
                {group.memberNames}
              </p>
            </div>
          )}
        </div>

        {upcoming && stageInfo && (
          <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle pt-3 text-[0.8125rem] tabular-nums">
            <span className="shrink-0 font-semibold text-ink-primary">
              {formatShortDate(upcoming.target_date)}
              {placeName && <span className="font-medium text-ink-secondary"> · {placeName}</span>}
            </span>
            <StatusBadge
              stage={stageInfo.stage}
              submittedCount={submittedCount}
              totalCount={totalCount}
            />
          </div>
        )}
      </Link>
    </li>
  );
}

function GroupHeader({ subtitle }: { subtitle?: string }) {
  return (
    <div className="mb-6 flex flex-col gap-4 border-b border-border-subtle pb-5 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-ink-primary">내 그룹</h1>
        {subtitle && <p className="mt-1 text-sm text-ink-muted tabular-nums">{subtitle}</p>}
      </div>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <Link
          href="/join"
          className="btn-secondary inline-flex min-h-[44px] w-full items-center justify-center rounded-lg px-4 py-2.5 text-[0.9375rem] font-semibold sm:w-auto"
        >
          코드로 입장하기
        </Link>
        <Link
          href="/groups/new"
          className="btn-primary inline-flex min-h-[44px] w-full items-center justify-center rounded-lg px-4.5 py-2.5 text-[0.9375rem] font-semibold sm:w-auto"
        >
          새 그룹 만들기
        </Link>
      </div>
    </div>
  );
}

// 로그인·그룹 조회·완료 안내는 요청 시점 값(쿠키·searchParams)을 읽으므로 Suspense 안에서 한다.
async function GroupList({ searchParams }: { searchParams: PageProps<"/groups">["searchParams"] }) {
  const supabase = await createClient();
  const userId = await currentUserId(supabase);
  if (!userId) redirect("/login?next=/groups");

  const { left } = await searchParams;
  const leftToken = typeof left === "string" && left.length > 0 ? left : null;

  const today = todayKst();

  // RLS 가 내가 속한 그룹만 돌려준다. 예정된 일정(서울 기준 오늘 포함 이후)과 인원은 한 번에 읽는다.
  const { data: rawGroups, error: groupsError } = await supabase
    .from("groups")
    .select(
      "id, name, type, max_members, owner_id, group_members(user_id), outing_requests(id, target_date, status, created_at, request_participants(submitted_at), outing_items(position, kind, status, name))",
    )
    .gte("outing_requests.target_date", today)
    .order("created_at", { ascending: false });

  if (groupsError || !rawGroups) {
    return (
      <>
        <GroupHeader />
        {leftToken && (
          <div className="mb-6">
            <LeftGroupNotice key={leftToken} />
          </div>
        )}
        <p
          role="alert"
          className="rounded-xl border border-danger/30 bg-danger-bg px-4 py-4 text-sm font-medium text-danger"
        >
          그룹 목록을 불러오지 못했어요. 잠시 뒤 새로고침해 주세요.
        </p>
      </>
    );
  }

  const rows = rawGroups as unknown as RawGroupRow[];

  if (rows.length === 0) {
    return (
      <>
        <GroupHeader subtitle="참여 중인 그룹이 아직 없어요." />
        {leftToken && (
          <div className="mb-6">
            <LeftGroupNotice key={leftToken} />
          </div>
        )}
        <div className="flex flex-col items-center gap-4 rounded-xl border border-dashed border-border-strong bg-surface px-5 py-10 text-center">
          <p className="text-[0.9375rem] text-ink-secondary">
            아직 속한 그룹이 없어요. 첫 그룹을 만들거나 초대 코드로 들어가 보세요.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            <Link
              href="/groups/new"
              className="btn-primary inline-flex min-h-[44px] items-center justify-center rounded-lg px-5 py-2.5 text-[0.9375rem] font-semibold"
            >
              새 그룹 만들기
            </Link>
            <Link
              href="/join"
              className="btn-secondary inline-flex min-h-[44px] items-center justify-center rounded-lg px-5 py-2.5 text-[0.9375rem] font-semibold"
            >
              코드로 입장하기
            </Link>
          </div>
        </div>
      </>
    );
  }

  // 다른 멤버의 닉네임은 profiles RLS 때문에 group_members_public RPC 로 병렬 조회한다.
  // 일부 그룹의 닉네임 조회가 실패해도 목록과 인원은 그대로 보여 준다.
  const memberLists = await Promise.all(
    rows.map(async (g) => {
      try {
        const { data, error } = await supabase.rpc("group_members_public", { p_group_id: g.id });
        if (error || !Array.isArray(data)) return null;
        return data as PublicMember[];
      } catch {
        return null;
      }
    }),
  );

  const cards: GroupListCardData[] = rows.map((g, i) => {
    const members = memberLists[i];
    const nicknames = members ? members.map((m) => m.nickname.trim()).filter(Boolean) : [];
    const memberCount = members ? members.length : (g.group_members?.length ?? 0);
    const memberNames = formatMemberNames(nicknames);
    return {
      id: g.id,
      name: g.name,
      type: g.type,
      maxMembers: g.max_members,
      memberCount,
      isOwner: g.owner_id === userId,
      memberNames,
      memberNicknames: nicknames,
      outings: g.outing_requests ?? [],
    };
  });

  const { active, idle } = partitionGroups(cards, today);
  const subtitle =
    active.length > 0
      ? `총 ${cards.length}개 그룹 · 일정 진행 중 ${active.length}개`
      : `총 ${cards.length}개 그룹`;

  return (
    <>
      <GroupHeader subtitle={subtitle} />

      {leftToken && (
        <div className="mb-6">
          <LeftGroupNotice key={leftToken} />
        </div>
      )}

      {active.length > 0 && (
        <section aria-labelledby="groups-active">
          <div className="mb-3 flex items-baseline justify-between gap-2">
            <h2 id="groups-active" className="text-sm font-bold text-ink-secondary">
              일정이 진행 중인 그룹
            </h2>
            <span className="text-xs font-medium text-ink-muted tabular-nums">{active.length}개</span>
          </div>
          <ul className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            {active.map((g) => (
              <GroupCard key={g.id} group={g} upcoming={g.upcoming} today={today} />
            ))}
          </ul>
        </section>
      )}

      {idle.length > 0 && (
        <section className={active.length > 0 ? "mt-9" : undefined} aria-labelledby="groups-idle">
          <div className="mb-3 flex items-baseline justify-between gap-2">
            <h2 id="groups-idle" className="text-sm font-bold text-ink-secondary">
              예정된 일정이 없는 그룹
            </h2>
            <span className="text-xs font-medium text-ink-muted tabular-nums">{idle.length}개</span>
          </div>
          <ul className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            {idle.map((g) => (
              <GroupCard key={g.id} group={g} today={today} />
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

function GroupsFallback() {
  return (
    <div role="status" aria-label="그룹 목록을 불러오는 중이에요">
      <span className="sr-only">그룹 목록을 불러오는 중이에요</span>
      <div className="mb-6 flex flex-col gap-4 border-b border-border-subtle pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-ink-primary">내 그룹</h1>
          <SkeletonBlock className="mt-2 h-4 w-40" />
        </div>
        <SkeletonBlock className="h-11 w-full rounded-lg sm:w-36" />
      </div>
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
        <SkeletonCard lines={1} />
        <SkeletonCard lines={1} />
      </div>
    </div>
  );
}

export default function GroupsPage({ searchParams }: PageProps<"/groups">) {
  return (
    <main className="mx-auto flex w-full max-w-[1080px] flex-1 flex-col px-4 pb-14 pt-6 [word-break:keep-all] md:px-6 md:pb-16 md:pt-8">
      <div className="mb-2 flex items-center">
        <Link
          href="/"
          className="link-tap rounded-md text-sm text-ink-muted underline underline-offset-3 transition-colors hover:text-ink-primary"
        >
          홈으로
        </Link>
      </div>
      <Suspense fallback={<GroupsFallback />}>
        <GroupList searchParams={searchParams} />
      </Suspense>
    </main>
  );
}
