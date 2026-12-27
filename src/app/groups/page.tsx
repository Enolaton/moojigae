import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { purposeLabel, type PublicMember } from "@/lib/groups";
import {
  formatMemberNames,
  formatOutingStatus,
  formatShortDate,
  partitionGroups,
  type GroupCardData,
  type GroupOutingSummary,
} from "@/lib/group-list";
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

function GroupCard({ group, upcoming }: { group: GroupCardData; upcoming?: GroupOutingSummary }) {
  const isIdle = !upcoming;
  return (
    <li>
      <Link
        href={`/groups/${group.id}`}
        className={`flex h-full min-h-11 flex-col rounded-lg border px-4.5 pb-4 pt-4.5 transition-colors hover:opacity-100 ${
          isIdle
            ? "border-zinc-200 bg-zinc-50 hover:bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-900/60 dark:hover:bg-zinc-900"
            : "border-zinc-300 bg-white hover:bg-zinc-50 dark:border-zinc-700 dark:bg-transparent dark:hover:bg-zinc-900"
        }`}
      >
        <div className={upcoming ? "pb-3.5" : undefined}>
          <div className="flex items-baseline justify-between gap-2 text-[0.8125rem] tabular-nums text-zinc-500">
            <span>
              {purposeLabel(group.type)} · {group.memberCount}/{group.maxMembers}명
            </span>
            {group.isOwner && group.type !== "solo" && (
              <span className="shrink-0 font-medium text-zinc-600 dark:text-zinc-300">만든 사람</span>
            )}
          </div>
          <p className="mt-2 [overflow-wrap:anywhere] text-base font-bold leading-snug tracking-tight text-zinc-900 dark:text-zinc-100">
            {group.name}
          </p>
          {group.memberNames && (
            <p className="mt-1.5 text-[0.8125rem] leading-snug text-zinc-600 dark:text-zinc-400">
              {group.memberNames}
            </p>
          )}
        </div>
        {upcoming && (
          <div className="mt-auto flex items-baseline justify-between gap-2.5 border-t border-zinc-200 pt-3 text-[0.8125rem] tabular-nums dark:border-zinc-800">
            <span className="shrink-0 font-semibold text-zinc-900 dark:text-zinc-100">
              {formatShortDate(upcoming.target_date)}
            </span>
            <span className="text-right text-zinc-600 dark:text-zinc-400">
              {formatOutingStatus(upcoming)}
            </span>
          </div>
        )}
      </Link>
    </li>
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
        <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <h1 className="text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-100">내 그룹</h1>
          <Link
            href="/groups/new"
            className="btn-primary inline-flex min-h-11 w-full items-center justify-center rounded-lg px-4.5 py-2.5 text-[0.9375rem] font-semibold sm:w-auto"
          >
            새 그룹 만들기
          </Link>
        </div>
        {leftToken && (
          <div className="mb-6">
            <LeftGroupNotice key={leftToken} />
          </div>
        )}
        <p
          role="alert"
          className="rounded-lg border border-zinc-300 bg-zinc-50 px-4 py-4 text-sm text-zinc-700 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300"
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
        <h1 className="text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-100">내 그룹</h1>
        {leftToken && (
          <div className="mt-6">
            <LeftGroupNotice key={leftToken} />
          </div>
        )}
        <div className="mt-5 flex flex-col items-center gap-4 rounded-lg border border-dashed border-zinc-300 px-5 py-9 text-center dark:border-zinc-700">
          <p className="text-[0.9375rem] text-zinc-600 dark:text-zinc-400">
            아직 속한 그룹이 없어요. 첫 그룹을 만들어 보세요.
          </p>
          <Link
            href="/groups/new"
            className="btn-primary inline-flex min-h-11 items-center justify-center rounded-lg px-5 py-2.5 text-[0.9375rem] font-semibold"
          >
            새 그룹 만들기
          </Link>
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

  const cards: GroupCardData[] = rows.map((g, i) => {
    const members = memberLists[i];
    const memberCount = members ? members.length : (g.group_members?.length ?? 0);
    const memberNames = members ? formatMemberNames(members.map((m) => m.nickname)) : "";
    return {
      id: g.id,
      name: g.name,
      type: g.type,
      maxMembers: g.max_members,
      memberCount,
      isOwner: g.owner_id === userId,
      memberNames,
      outings: g.outing_requests ?? [],
    };
  });

  const { active, idle } = partitionGroups(cards, today);

  return (
    <>
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <h1 className="text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-100">내 그룹</h1>
        <Link
          href="/groups/new"
          className="btn-primary inline-flex min-h-11 w-full items-center justify-center rounded-lg px-4.5 py-2.5 text-[0.9375rem] font-semibold sm:w-auto"
        >
          새 그룹 만들기
        </Link>
      </div>

      {leftToken && (
        <div className="mb-6">
          <LeftGroupNotice key={leftToken} />
        </div>
      )}

      {active.length > 0 && (
        <section aria-labelledby="groups-active">
          <h2 id="groups-active" className="mb-3 text-sm font-semibold text-zinc-600 dark:text-zinc-400">
            일정이 진행 중인 그룹
          </h2>
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-3.5">
            {active.map((g) => (
              <GroupCard key={g.id} group={g} upcoming={g.upcoming} />
            ))}
          </ul>
        </section>
      )}

      {idle.length > 0 && (
        <section className={active.length > 0 ? "mt-8" : undefined} aria-labelledby="groups-idle">
          <h2 id="groups-idle" className="mb-3 text-sm font-semibold text-zinc-600 dark:text-zinc-400">
            예정된 일정이 없는 그룹
          </h2>
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-3.5">
            {idle.map((g) => (
              <GroupCard key={g.id} group={g} />
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

export default function GroupsPage({ searchParams }: PageProps<"/groups">) {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col px-5 pb-14 pt-9 [word-break:keep-all] md:px-6 md:pb-16 md:pt-12">
      <div className="mb-3 flex items-center">
        <Link
          href="/"
          className="link-tap rounded text-sm text-zinc-500 underline underline-offset-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current"
        >
          홈으로
        </Link>
      </div>
      <Suspense
        fallback={
          <>
            <h1 className="text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-100">내 그룹</h1>
            <p className="mt-6 text-sm text-zinc-500">불러오는 중…</p>
          </>
        }
      >
        <GroupList searchParams={searchParams} />
      </Suspense>
    </main>
  );
}
