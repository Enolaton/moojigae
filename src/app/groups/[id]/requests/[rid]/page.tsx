import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import type { PublicMember } from "@/lib/groups";
import { budgetLabel, isUuid, moodLabel, purposesLabel, todayKst } from "@/lib/outings";
import { deadlineLimit, deadlinePassed, everyoneReacted, KIND_LABELS, likesNeeded, MAX_CARDS_PER_ITEM, MAX_ITEMS, untilStartLabel, type ItemKind, type Reaction } from "@/lib/itinerary";
import { LateReveal } from "@/components/late-reveal";
import { PendingButton } from "@/components/pending-button";
import { SHARE_ENABLED } from "@/lib/site";
import { RecommendationCards, type RecommendationResult } from "@/components/recommendation-cards";
import { currentUserId } from "@/lib/supabase/auth";
import { createClient } from "@/lib/supabase/server";
import { windowLabel } from "@/lib/time-window";
import { toleranceLabel } from "@/lib/travel";
import { AddItemPanel } from "./add-item-panel";
import { CardDeck } from "./card-deck";
import { ConditionForm } from "./condition-form";
import { FirstPlaceForm } from "./first-place-form";
import { DeadlineCountdown } from "./deadline-countdown";
import { CancelItemButton, ConfirmCardButton, ReselectForm } from "./item-controls";
import { RemoveLastButton } from "./remove-last-button";
import { livePollMs } from "@/lib/live-poll";
import { RequestLive } from "./live";
import { ShareButton } from "./share-button";
import { rateAction, retryRecommendation, voteAction } from "../actions";

const STATUS_LABEL: Record<string, string> = {
  collecting: "조건을 받는 중",
  recommended: "추천 완료",
  confirmed: "확정",
};

async function RequestDetail({
  params,
  searchParams,
}: {
  params: PageProps<"/groups/[id]/requests/[rid]">["params"];
  searchParams: PageProps<"/groups/[id]/requests/[rid]">["searchParams"];
}) {
  const { id, rid } = await params;
  const recParam = (await searchParams).rec;
  const recFailed = recParam === "failed";
  if (!isUuid(id) || !isUuid(rid)) notFound();
  const here = `/groups/${id}/requests/${rid}`;

  const supabase = await createClient();
  const myId = await currentUserId(supabase);
  if (!myId) redirect(`/login?next=${encodeURIComponent(here)}`);

  // 멤버가 아니면 RLS 때문에 행이 보이지 않는다.
  const { data: request } = await supabase
    .from("outing_requests")
    .select("id, group_id, created_by, target_date, start_hour, end_hour, budget_band, purposes, status")
    .eq("id", rid)
    .eq("group_id", id)
    .maybeSingle();
  if (!request) notFound();

  // 요청을 읽은 뒤에는 서로 기다릴 필요 없는 조회를 한꺼번에 보낸다(DB 가 멀어서 왕복마다 시간이 든다).
  // 카드·투표자·반응은 "이 요청에서 반응 중인 항목"으로 걸러 읽어서 항목 id 를 먼저 알 필요가 없다.
  const collecting = request.status === "collecting";
  const confirmed = request.status === "confirmed";
  const [
    { data: participants },
    { data: memberData },
    { data: myInput },
    { data: rec },
    { data: itemRows },
    { data: openItem },
    { data: cardRows },
    { data: voterRows },
    { data: reactionRows },
  ] = await Promise.all([
    supabase.from("request_participants").select("user_id, submitted_at").eq("request_id", rid),
    supabase.rpc("group_members_public", { p_group_id: id }),
    // 출발 지역은 본인 행만 읽을 수 있다(RLS).
    supabase
      .from("request_inputs")
      .select("start_label, start_lat, start_lng, mood, travel_tolerance")
      .eq("request_id", rid)
      .eq("user_id", myId)
      .maybeSingle(),
    // 그룹원이면 추천 결과를 읽을 수 있다(RLS). 가장 최근 것이 현재 추천이다.
    supabase
      .from("recommendations")
      .select("id, result")
      .eq("request_id", rid)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    confirmed
      ? supabase
          .from("outing_items")
          .select("position, kind, place_id, name, address, url, confirm_how, final_likes")
          .eq("request_id", rid)
          .eq("status", "confirmed")
          .order("position")
      : Promise.resolve({ data: [] }),
    // 카드에 반응하는 중인 항목(있으면 하나뿐이다)
    confirmed
      ? supabase
          .from("outing_items")
          .select("id, kind, status, deadline_at, close_reason")
          .eq("request_id", rid)
          .in("status", ["reacting", "closed"])
          .maybeSingle()
      : Promise.resolve({ data: null }),
    confirmed
      ? supabase
          .from("item_cards")
          .select("id, name, address, url, label, reason, outing_items!inner(request_id, status)")
          .eq("outing_items.request_id", rid)
          .in("outing_items.status", ["reacting", "closed"])
          .order("ord")
      : Promise.resolve({ data: [] }),
    confirmed
      ? supabase
          .from("item_voters")
          .select("user_id, reacted, outing_items!inner(request_id, status)")
          .eq("outing_items.request_id", rid)
          .in("outing_items.status", ["reacting", "closed"])
      : Promise.resolve({ data: [] }),
    // 반응은 본인 행만 읽을 수 있다(RLS).
    confirmed
      ? supabase
          .from("item_reactions")
          .select("card_id, reaction, item_cards!inner(outing_items!inner(request_id, status))")
          .eq("item_cards.outing_items.request_id", rid)
          .in("item_cards.outing_items.status", ["reacting", "closed"])
      : Promise.resolve({ data: [] }),
  ]);

  const names = new Map(((memberData ?? []) as PublicMember[]).map((m) => [m.user_id, m.nickname]));
  const rows = participants ?? [];
  const done = rows.filter((p) => p.submitted_at).length;
  const iAmParticipant = rows.some((p) => p.user_id === myId);
  const allDone = rows.length > 0 && done === rows.length;
  const recResult = rec?.result as RecommendationResult | undefined;

  // 마감이 지났는데 아직 안 닫힌 항목이면 지금 닫는다(주기 작업이 없어 읽을 때 판정한다). 닫히면 결과 화면으로 다시 읽는다.
  // 반응을 안 한 투표자가 탈퇴해 남은 사람이 모두 반응한 상태가 된 항목도 여기서 닫는다(DB 함수가 조건을 다시 확인한다).
  // 닫지 못하면(오류) 무한히 되돌아가지 않도록 그대로 보여 준다.
  if (openItem?.status === "reacting" && (deadlinePassed(openItem.deadline_at) || everyoneReacted(voterRows ?? [], (cardRows ?? []).length))) {
    const { data: settled, error: settleError } = await supabase.rpc("settle_outing_item", { p_item_id: openItem.id });
    if (!settleError && settled && settled !== "reacting") redirect(here);
  }

  // 추천 id·항목 id 를 알아야 읽을 수 있는 것만 두 번째로 함께 읽는다.
  const [{ data: voteRows }, { data: tallyData }] = await Promise.all([
    rec ? supabase.from("votes").select("user_id, choice, rating").eq("recommendation_id", rec.id) : Promise.resolve({ data: [] }),
    openItem ? supabase.rpc("item_tally", { p_item_id: openItem.id }) : Promise.resolve({ data: null }),
  ]);
  const deckCards = cardRows ?? [];
  const deckVoters = voterRows ?? [];
  const cardIds = new Set(deckCards.map((c) => c.id));
  const myReactions: Record<string, Reaction> = {};
  for (const r of reactionRows ?? []) if (cardIds.has(r.card_id)) myReactions[r.card_id] = r.reaction as Reaction;
  const tally = (tallyData ?? null) as { mine_done: boolean; cards: { id: string; likes: number }[] | null } | null;
  const likesOf = new Map((tally?.cards ?? []).map((c) => [c.id, c.likes]));
  const maxLikes = Math.max(0, ...likesOf.values());
  const amVoter = deckVoters.some((v) => v.user_id === myId);
  const counts = new Map<number, number>();
  for (const v of voteRows ?? []) if (v.choice) counts.set(v.choice, (counts.get(v.choice) ?? 0) + 1);
  const myVote = (voteRows ?? []).find((v) => v.user_id === myId)?.choice ?? null;
  const ratingOf = (v: number) => (voteRows ?? []).filter((r) => r.rating === v).length;
  const myRating = (voteRows ?? []).find((v) => v.user_id === myId)?.rating ?? null;
  // 서울 기준 오늘이 일정 날짜 이후이고 코스가 확정됐으면 평가할 수 있다.
  const canRate = Boolean(rec) && iAmParticipant && request.status === "confirmed" && request.target_date <= todayKst();
  const deadlineMax = deadlineLimit(request.target_date, request.start_hour);
  const until = untilStartLabel(request.target_date, request.start_hour);
  const closedItem = openItem?.status === "closed";
  const needed = likesNeeded(deckVoters.length);
  const topCards = maxLikes > 0 ? deckCards.filter((c) => (likesOf.get(c.id) ?? 0) === maxLikes) : [];
  const canVote = Boolean(rec) && iAmParticipant && request.status === "recommended";
  const isCreator = request.created_by === myId;
  // 추천을 계산하는 동안은 상태만 먼저 '추천 완료'가 되고 카드는 10~20초 뒤에 저장된다. 그 사이에는 계산 중으로 보이고, 저장되면 바로 읽어 온다.
  // 장소가 있는 추천이 아직 없으면 계산 중이다. 맞는 곳이 없으면 요청이 '입력 중'으로 돌아간다.
  const hasPlaces = (recResult?.places.length ?? 0) > 0;
  const computing = request.status === "recommended" && !hasPlaces;
  // 다른 사람의 입력·투표·반응을 기다리는 동안에는 알림이 안 와도 15초 안에 따라잡는다.
  const pollMs = livePollMs(request.status, hasPlaces, openItem?.status) ?? undefined;
  const items = itemRows ?? [];
  const candidates = (recResult?.places ?? []).map((p) => ({ place_id: p.place_id, name: p.name }));
  const leader = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] ?? 1;

  const defaults = {
    start_label: myInput?.start_label ?? "",
    start_lat: myInput?.start_lat != null ? String(myInput.start_lat) : "",
    start_lng: myInput?.start_lng != null ? String(myInput.start_lng) : "",
    mood: myInput?.mood ?? "",
    travel_tolerance: myInput?.travel_tolerance ?? "",
  };

  return (
    <>
      <RequestLive requestId={rid} myId={myId} pollMs={pollMs} />
      <div className="text-center">
        <h1 className="text-2xl font-bold tracking-tight">{request.target_date}</h1>
        <p className="mt-1 text-sm text-zinc-500">
          {computing ? "추천 계산 중" : (STATUS_LABEL[request.status] ?? request.status)} · 입력 {done}/{rows.length}명
        </p>
        <p className="mt-1 text-xs text-zinc-500">
          {windowLabel(request.start_hour, request.end_hour)} · {purposesLabel(request.purposes)} · 1인 {budgetLabel(request.budget_band)}
        </p>
      </div>

      {request.status === "confirmed" && items.length > 0 && (
        <section className="w-full text-left">
          <h2 className="mb-2 text-base font-semibold">확정된 코스</h2>
          <ol className="flex flex-col gap-2">
            {items.map((it) => (
              <li key={it.position} className="rounded-lg border border-zinc-300 px-4 py-3 dark:border-zinc-700">
                <span className="text-xs text-zinc-500">
                  {it.position}. {KIND_LABELS[it.kind as ItemKind] ?? ""}
                </span>
                <p className="font-medium">{it.name}</p>
                {it.address && <p className="text-xs text-zinc-500">{it.address}</p>}
                {it.url && (
                  <a href={it.url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center text-xs underline">
                    카카오맵에서 보기
                  </a>
                )}
                {it.confirm_how === "auto" && (
                  <p className="mt-1 text-xs text-green-700 dark:text-green-400">투표 결과로 정해졌어요 · 좋아요 {it.final_likes ?? 0}표</p>
                )}
                {isCreator && !openItem && it.position === items.length && items.length > 1 && (
                  <RemoveLastButton groupId={id} requestId={rid} name={it.name ?? ""} />
                )}
              </li>
            ))}
          </ol>
        </section>
      )}

      {openItem && (
        <section className="w-full text-left">
          <h2 className="sr-only">
            {closedItem ? "투표 결과" : "함께 고르기"} · {KIND_LABELS[openItem.kind as ItemKind] ?? ""}
          </h2>
          {closedItem ? (
            <p className="mb-3 rounded-lg bg-zinc-100 px-3 py-2 text-sm dark:bg-zinc-900" role="status">
              {openItem.close_reason === "all_reacted" ? "모두 반응해서 투표를 닫았어요." : "투표 시간이 끝났어요."}{" "}
              {maxLikes === 0
                ? "좋아요를 받은 카드가 없어요."
                : topCards.length > 1
                  ? "좋아요 수가 같은 카드가 여러 곳이에요."
                  : maxLikes < needed
                    ? `좋아요가 기준(${needed}표)에 못 미쳤어요.`
                    : ""}
            </p>
          ) : (
            openItem.deadline_at && (
              <div className="mb-2">
                <DeadlineCountdown itemId={openItem.id} deadlineAt={openItem.deadline_at} />
              </div>
            )
          )}
          {!closedItem &&
            (amVoter ? (
              <CardDeck
                key={openItem.id + ":" + deckCards.length}
                cards={deckCards.map((c) => ({ id: c.id, name: c.name, address: c.address, url: c.url, label: c.label, reason: c.reason }))}
                initial={myReactions}
                kind={openItem.kind as ItemKind}
              />
            ) : (
              <p className="text-sm text-zinc-500">이번 항목에는 반응하지 않아요. 항목이 열린 뒤에 합류했다면 다음 항목부터 함께해요.</p>
            ))}

          <ul className="mt-3 flex flex-col gap-1 text-xs text-zinc-500">
            {deckVoters.map((v) => (
              <li key={v.user_id}>
                {names.get(v.user_id) ?? "멤버"}
                {v.user_id === myId ? " · 나" : ""}: {v.reacted >= deckCards.length ? "모두 반응했어요" : `${v.reacted}/${deckCards.length}장`}
              </li>
            ))}
          </ul>

          {tally?.mine_done && tally.cards && (
            <div className="mt-4">
              <h3 className="text-sm font-medium">{closedItem ? "카드별 좋아요" : "지금까지 좋아요"}</h3>
              <p className="mt-0.5 text-xs text-zinc-500">
                기준은 투표자 {deckVoters.length}명의 절반 이상({needed}표)이에요.
                {closedItem ? "" : " 아직 반응하지 않은 사람이 있으면 숫자가 더 늘 수 있어요."}
              </p>
              <ul className="mt-2 flex flex-col gap-2">
                {deckCards.map((c) => {
                  const likes = likesOf.get(c.id) ?? 0;
                  const top = maxLikes > 0 && likes === maxLikes;
                  return (
                    <li key={c.id} className="flex items-center justify-between gap-2 rounded-lg border border-zinc-200 px-3 py-2 text-sm dark:border-zinc-800">
                      <span className="min-w-0">
                        <span className="block truncate">{c.name}</span>
                        <span className="block text-xs text-zinc-500">
                          좋아요 {likes}
                          {likes >= needed && likes > 0 ? " · 기준 통과" : ""}
                          {top ? " · 최다" : ""}
                        </span>
                      </span>
                      {isCreator && top && (
                        <ConfirmCardButton
                          groupId={id}
                          requestId={rid}
                          itemId={openItem.id}
                          cardId={c.id}
                          name={c.name}
                          label={closedItem && maxLikes < needed ? "최다 좋아요로 정하기" : "여기로 정하기"}
                        />
                      )}
                    </li>
                  );
                })}
              </ul>
              {maxLikes === 0 && <p className="mt-2 text-xs text-zinc-500">아직 좋아요를 받은 카드가 없어요.</p>}
              {topCards.length > 1 && (
                <p className="mt-2 text-xs text-zinc-500">좋아요 수가 같은 카드가 여러 곳이에요. {isCreator ? "그중 하나를 정해 주세요." : "만든 사람이 그중 하나를 정해요."}</p>
              )}
              {!isCreator && topCards.length === 1 && <p className="mt-2 text-xs text-zinc-500">최다 좋아요 카드로 만든 사람이 정해요.</p>}
            </div>
          )}
          {isCreator && closedItem && maxLikes < needed && (
            deckCards.length + 10 <= MAX_CARDS_PER_ITEM ? (
              <ReselectForm groupId={id} requestId={rid} itemId={openItem.id} deadlineMax={deadlineMax} until={until} />
            ) : (
              <p className="mt-3 text-xs text-zinc-500">더 받을 후보가 없어요. 최다 좋아요로 정하거나 항목을 취소해 주세요.</p>
            )
          )}
          {!isCreator && closedItem && <p className="mt-3 text-xs text-zinc-500">만든 사람이 정하거나 다시 고르고 있어요.</p>}
          {isCreator && <CancelItemButton groupId={id} requestId={rid} />}
        </section>
      )}

      {isCreator && request.status === "confirmed" && !openItem && items.length > 0 && items.length < MAX_ITEMS && (
        <section className="w-full text-left">
          <h2 className="mb-2 text-base font-semibold">일정 추가하기</h2>
          <AddItemPanel key={items.length} groupId={id} requestId={rid} lastName={items[items.length - 1].name ?? ""} deadlineMax={deadlineMax} until={until} purposes={request.purposes} />
        </section>
      )}

      {request.status === "confirmed" ? (
        <details className="w-full text-left">
          <summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium">함께 가는 사람 ({rows.length}명)</summary>
          <div className="mt-2">
        <ul className="flex flex-col gap-2">
          {rows.map((p) => (
            <li key={p.user_id} className="flex items-center justify-between rounded-lg border border-zinc-300 px-4 py-3 dark:border-zinc-700">
              <span>
                {names.get(p.user_id) ?? "멤버"}
                {p.user_id === myId ? " · 나" : ""}
              </span>
              <span className={p.submitted_at ? "text-sm text-green-700 dark:text-green-400" : "text-sm text-zinc-500"}>
                {p.submitted_at ? "입력 완료" : "입력 전"}
              </span>
            </li>
          ))}
        </ul>
          </div>
        </details>
      ) : (
      <section className="w-full text-left">
        <h2 className="mb-2 text-base font-semibold">함께 가는 사람</h2>
        <ul className="flex flex-col gap-2">
          {rows.map((p) => (
            <li key={p.user_id} className="flex items-center justify-between rounded-lg border border-zinc-300 px-4 py-3 dark:border-zinc-700">
              <span>
                {names.get(p.user_id) ?? "멤버"}
                {p.user_id === myId ? " · 나" : ""}
              </span>
              <span className={p.submitted_at ? "text-sm text-green-700 dark:text-green-400" : "text-sm text-zinc-500"}>
                {p.submitted_at ? "입력 완료" : "입력 전"}
              </span>
            </li>
          ))}
        </ul>
      </section>
      )}

      {iAmParticipant && collecting && (
        <section className="w-full text-left">
          <h2 className="mb-2 text-base font-semibold">내 조건</h2>
          {myInput && (
            <p className="mb-3 text-xs text-zinc-500">
              저장됨: {myInput.start_label} · {moodLabel(myInput.mood)} · 이동 {toleranceLabel(myInput.travel_tolerance)}
            </p>
          )}
          <ConditionForm
            groupId={id}
            requestId={rid}
            defaults={defaults}
            saved={Boolean(myInput)}
          />
        </section>
      )}

      {!iAmParticipant && <p className="text-sm text-zinc-500">이번 일정에는 참여하지 않아요.</p>}
      {collecting && !allDone && rows.length > 0 && (
        <p className="text-sm text-zinc-500">
          아직 입력하지 않은 사람: {rows.filter((p) => !p.submitted_at).map((p) => names.get(p.user_id) ?? "멤버").join(", ")}
        </p>
      )}

      {rec && !computing && (!collecting || !hasPlaces) && (request.status === "confirmed" ? (
        <details className="w-full text-left">
          <summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium">추천 장소 다시 보기</summary>
          <div className="mt-2">
          {SHARE_ENABLED && (
            <div className="mb-2 flex items-start justify-between gap-2">
              <ShareButton recommendationId={rec.id} />
            </div>
          )}
          <RecommendationCards
            headcount={rows.length}
            result={rec.result as RecommendationResult}
            votes={{
              counts,
              mine: myVote,
              onVote: (choice) => (canVote ? voteAction.bind(null, rec.id, choice, id, rid) : undefined),
            }}
          />
          </div>
        </details>
      ) : (
        <section className="w-full text-left">
          <div className="mb-2 flex items-start justify-between gap-2">
            <h2 className="text-base font-semibold">추천 장소</h2>
            {SHARE_ENABLED && hasPlaces && <ShareButton recommendationId={rec.id} />}
          </div>
          {!hasPlaces && collecting && iAmParticipant && (
            <p className="mb-2 text-sm text-zinc-600 dark:text-zinc-400">위의 ‘내 조건’에서 출발 지역이나 이동 조건을 바꾸면 다시 추천해요.</p>
          )}
          <RecommendationCards
            headcount={rows.length}
            result={rec.result as RecommendationResult}
            votes={{
              counts,
              mine: myVote,
              onVote: (choice) => (canVote ? voteAction.bind(null, rec.id, choice, id, rid) : undefined),
            }}
          />
        </section>
      ))}

      {rec && canRate && (
        <section className="w-full text-left">
          <h2 className="mb-2 text-base font-semibold">다녀오셨나요?</h2>
          <div className="flex items-center gap-2">
            {([[1, "좋았어요"], [-1, "별로예요"]] as const).map(([value, label]) => (
              <form key={value} action={rateAction.bind(null, rec.id, value, id, rid)}>
                <PendingButton
                  pendingText="저장하는 중…"
                  className={`rounded-md border px-3 py-1.5 text-sm ${myRating === value ? "border-(--primary) btn-primary" : "border-zinc-300 dark:border-zinc-700"}`}
                >
                  {label}
                  {myRating === value ? " ✓" : ""}
                </PendingButton>
              </form>
            ))}
          </div>
          {(ratingOf(1) > 0 || ratingOf(-1) > 0) && (
            <p className="mt-2 text-xs text-zinc-500">
              좋았어요 {ratingOf(1)} · 별로예요 {ratingOf(-1)}
            </p>
          )}
        </section>
      )}

      {isCreator && recResult && recResult.places.length > 0 && request.status === "recommended" && (
        <section className="w-full text-left">
          <h2 className="mb-2 text-base font-semibold">첫 장소 확정하기</h2>
          <FirstPlaceForm
            groupId={id}
            requestId={rid}
            candidates={candidates}
            defaultPlaceId={candidates[Math.min(leader, candidates.length) - 1].place_id}
            confirmedPlaceId={null}
          />
        </section>
      )}

      {isCreator && !openItem && recResult && recResult.places.length > 0 && request.status === "confirmed" && items.length === 1 && (
        <section className="w-full text-left">
          <h2 className="mb-2 text-base font-semibold">첫 장소 바꾸기</h2>
          <FirstPlaceForm
            groupId={id}
            requestId={rid}
            candidates={candidates}
            defaultPlaceId={candidates[0].place_id}
            confirmedPlaceId={items[0].place_id}
          />
        </section>
      )}

      {iAmParticipant && allDone && computing && (
        <LateReveal ms={90_000}>
          <form action={retryRecommendation.bind(null, rid, id)} className="w-full">
            <p className="mb-2 text-center text-sm text-zinc-600 dark:text-zinc-400">추천 계산이 평소보다 오래 걸려요.</p>
            <PendingButton
              pendingText="추천을 계산하는 중…"
              hint="이동시간을 조회해서 10~20초 걸려요. 잠시만 기다려 주세요."
              className="w-full rounded-lg border border-zinc-300 px-4 py-3 text-sm dark:border-zinc-700"
            >
              다시 계산하기
            </PendingButton>
          </form>
        </LateReveal>
      )}

      {iAmParticipant && allDone && !computing && (collecting || request.status === "recommended") && (
        <form action={retryRecommendation.bind(null, rid, id)} className="w-full">
          {recParam === "empty" && (
            <p role="alert" className="mb-2 text-center text-sm text-zinc-600 dark:text-zinc-400">
              새로 맞는 곳을 찾지 못해 지금 추천을 그대로 두었어요.
            </p>
          )}
          {recFailed && (
            <p role="alert" className="mb-2 text-center text-sm text-red-600 dark:text-red-400">
              추천을 만들지 못했어요. 잠시 후 아래 버튼을 다시 눌러 주세요.
            </p>
          )}
          <PendingButton
            pendingText="추천을 계산하는 중…"
            hint="이동시간을 조회해서 10~20초 걸려요. 잠시만 기다려 주세요."
            className="w-full rounded-lg border border-zinc-300 px-4 py-3 text-sm dark:border-zinc-700"
          >
            {collecting ? "추천 받기" : "다시 추천받기"}
          </PendingButton>
          {!collecting && <p className="mt-1 text-center text-xs text-zinc-500">지금까지 추천한 곳은 빼고 다시 골라요.</p>}
        </form>
      )}
      <Link href={`/groups/${id}`} className="link-tap text-sm text-zinc-500 underline">그룹으로 돌아가기</Link>
    </>
  );
}

export default function RequestPage({ params, searchParams }: PageProps<"/groups/[id]/requests/[rid]">) {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-md flex-col items-center gap-6 px-4 py-10">
      <Suspense fallback={<p className="text-sm text-zinc-500">불러오는 중…</p>}>
        <RequestDetail params={params} searchParams={searchParams} />
      </Suspense>
    </main>
  );
}
