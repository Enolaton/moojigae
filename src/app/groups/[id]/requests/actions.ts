"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { isUuid, parseConditionForm, parseRequestForm } from "@/lib/outings";
import type { PublicMember } from "@/lib/groups";
import {
  ADDABLE_KINDS,
  DECK_SIZE,
  manualCard,
  MANUAL_QUERY_MAX,
  MIN_CANDIDATES,
  placeKey,
  deadlineLimit,
  KIND_SEARCH,
  MAX_CARDS_PER_ITEM,
  parseDeadlineHours,
  firstDeck,
  nearReasonFor,
  pickNextDeck,
  type GroupTally,
  type ItemKind,
  withoutPlaces,
} from "@/lib/itinerary";
import { findKindCandidates } from "@/lib/culture-events";
import { searchByName, searchStations } from "@/lib/kakao-local";
import type { Region } from "@/lib/regions";
import { runRecommendation } from "@/lib/recommend-run";
import { currentUserId } from "@/lib/supabase/auth";
import { createClient } from "@/lib/supabase/server";

export interface RequestFormState {
  errors: Record<string, string>;
  values: Record<string, string | string[]>;
}

function rawValues(form: FormData): RequestFormState["values"] {
  const values: RequestFormState["values"] = {};
  for (const key of new Set(form.keys())) {
    const all = form.getAll(key).filter((v): v is string => typeof v === "string");
    values[key] = key === "member_ids" ? all : (all[0] ?? "");
  }
  return values;
}

const GENERIC = "잠시 후 다시 시도해 주세요.";

/** 일정(요청)을 만든다. 날짜·인원·멤버 소속 검증은 DB 함수(create_outing_request)가 다시 한다. */
export async function createRequest(_prev: RequestFormState, form: FormData): Promise<RequestFormState> {
  const values = rawValues(form);
  const groupId = typeof form.get("group_id") === "string" ? (form.get("group_id") as string) : "";
  if (!isUuid(groupId)) return { errors: { form: "그룹을 찾을 수 없어요." }, values };

  const supabase = await createClient();
  const userId = await currentUserId(supabase);
  if (!userId) redirect(`/login?next=${encodeURIComponent(`/groups/${groupId}/requests/new`)}`);

  const { data: group } = await supabase.from("groups").select("id").eq("id", groupId).maybeSingle();
  if (!group) return { errors: { form: "그룹을 찾을 수 없어요." }, values };
  const { data: members } = await supabase.rpc("group_members_public", { p_group_id: groupId });
  const memberIds = ((members ?? []) as PublicMember[]).map((m) => m.user_id);

  const parsed = parseRequestForm(form, memberIds, userId);
  if (!parsed.ok) return { errors: parsed.errors, values };

  const { data: requestId, error } = await supabase.rpc("create_outing_request", {
    p_group_id: groupId,
    p_target_date: parsed.value.target_date,
    p_start_hour: parsed.value.start_hour,
    p_end_hour: parsed.value.end_hour,
    p_budget_band: parsed.value.budget_band,
    p_purposes: parsed.value.purposes,
    p_member_ids: parsed.value.member_ids,
  });
  if (error) {
    if (error.code === "28000") redirect(`/login?next=${encodeURIComponent(`/groups/${groupId}/requests/new`)}`);
    // P0001·P0002 는 DB 가 사용자용 문구로 던진 예외다. 그 밖의 오류는 상세를 숨긴다.
    if (error.code === "P0001" || error.code === "P0002") return { errors: { form: error.message }, values };
    console.error("create_outing_request failed:", error.code);
    return { errors: { form: `요청을 만들지 못했어요. ${GENERIC}` }, values };
  }

  redirect(`/groups/${groupId}/requests/${requestId}`);
}

export type RegionSearchState = { regions: Region[]; error?: string };

/** 출발 지하철역 검색. 로그인한 사용자만 쓸 수 있어 카카오 쿼터를 아낀다. */
export async function searchStationsAction(query: string): Promise<RegionSearchState> {
  const q = query.trim().slice(0, 40);
  if (q.length < 1) return { regions: [] };

  const supabase = await createClient();
  const userId = await currentUserId(supabase);
  if (!userId) return { regions: [], error: "로그인이 필요해요." };

  const regions = await searchStations(q);
  if (regions === null) return { regions: [], error: `검색하지 못했어요. ${GENERIC}` };
  return { regions };
}

/** 내 그날 조건을 저장한다(처음 입력과 수정). 출발 지역 이름과 좌표는 검색 결과에서 고른 값이다. */
export async function saveCondition(_prev: RequestFormState, form: FormData): Promise<RequestFormState> {
  const values = rawValues(form);
  const groupId = typeof form.get("group_id") === "string" ? (form.get("group_id") as string) : "";
  const requestId = typeof form.get("request_id") === "string" ? (form.get("request_id") as string) : "";
  if (!isUuid(groupId) || !isUuid(requestId)) return { errors: { form: "요청을 찾을 수 없어요." }, values };

  const here = `/groups/${groupId}/requests/${requestId}`;
  const parsed = parseConditionForm(form);
  if (!parsed.ok) return { errors: parsed.errors, values };

  const supabase = await createClient();
  const userId = await currentUserId(supabase);
  if (!userId) redirect(`/login?next=${encodeURIComponent(here)}`);

  const { error } = await supabase.rpc("submit_request_input", {
    p_request_id: requestId,
    p_start_label: parsed.value.start_label,
    p_start_lat: parsed.value.start_lat,
    p_start_lng: parsed.value.start_lng,
    p_mood: parsed.value.mood,
    p_travel_tolerance: parsed.value.travel_tolerance,
  });
  if (error) {
    if (error.code === "28000") redirect(`/login?next=${encodeURIComponent(here)}`);
    if (error.code === "P0001" || error.code === "P0002") return { errors: { form: error.message }, values };
    console.error("submit_request_input failed:", error.code);
    return { errors: { form: `저장하지 못했어요. ${GENERIC}` }, values };
  }

  // 마지막 사람이 입력을 마쳤으면 바로 추천한다. 실패해도 조건 저장은 그대로이고, 화면에서 다시 시도할 수 있다.
  const { data: rows } = await supabase.from("request_participants").select("submitted_at").eq("request_id", requestId);
  if (rows && rows.length > 0 && rows.every((r) => r.submitted_at)) {
    const run = await runRecommendation(requestId);
    // 계산에 실패하면 화면이 아무 말 없이 입력 상태로 남아 모두가 기다리게 된다. 알리고 다시 누르게 한다.
    if (!run.ok && run.reason === "failed") redirect(`${here}?rec=failed`);
  }

  redirect(here);
}

/** 추천을 (다시) 계산한다. 요청의 참여자만 할 수 있다. */
export async function retryRecommendation(requestId: string, groupId: string): Promise<void> {
  if (!isUuid(requestId) || !isUuid(groupId)) return;
  const here = `/groups/${groupId}/requests/${requestId}`;
  const supabase = await createClient();
  const userId = await currentUserId(supabase);
  if (!userId) redirect(`/login?next=${encodeURIComponent(here)}`);

  const { data: me } = await supabase
    .from("request_participants")
    .select("user_id")
    .eq("request_id", requestId)
    .eq("user_id", userId)
    .maybeSingle();
  const { data: request } = await supabase.from("outing_requests").select("status").eq("id", requestId).maybeSingle();
  if (!me || !request) redirect(here);

  const run = await runRecommendation(requestId, { force: request.status === "recommended" });
  redirect(run.ok || (run.reason !== "failed" && run.reason !== "empty") ? here : `${here}?rec=${run.reason}`);
}

/** 추천 3곳 중 하나에 투표한다(바꿀 수 있다). 참여자만 할 수 있고, 검증은 DB 함수가 한다. */
export async function voteAction(recommendationId: string, choice: number, groupId: string, requestId: string): Promise<void> {
  if (!isUuid(recommendationId) || !isUuid(groupId) || !isUuid(requestId)) return;
  const here = `/groups/${groupId}/requests/${requestId}`;
  const supabase = await createClient();
  const userId = await currentUserId(supabase);
  if (!userId) redirect(`/login?next=${encodeURIComponent(here)}`);
  const { error } = await supabase.rpc("cast_vote", { p_recommendation_id: recommendationId, p_choice: choice });
  if (error && error.code !== "P0001" && error.code !== "P0002") console.error("cast_vote failed:", error.code);
  redirect(here);
}

/** 다녀온 뒤 평가(1 좋았어요, -1 별로예요). 바꿀 수 있다. 참여자·확정·날짜 검증은 DB 함수가 한다. */
export async function rateAction(recommendationId: string, rating: number, groupId: string, requestId: string): Promise<void> {
  if (!isUuid(recommendationId) || !isUuid(groupId) || !isUuid(requestId) || (rating !== 1 && rating !== -1)) return;
  const here = `/groups/${groupId}/requests/${requestId}`;
  const supabase = await createClient();
  const userId = await currentUserId(supabase);
  if (!userId) redirect(`/login?next=${encodeURIComponent(here)}`);
  const { error } = await supabase.rpc("rate_outing", { p_recommendation_id: recommendationId, p_rating: rating });
  if (error && error.code !== "P0001" && error.code !== "P0002") console.error("rate_outing failed:", error.code);
  redirect(here);
}

/** 코스에 확정된 항목을 제외 목록(이름·좌표)으로 바꾼다. 좌표가 없는 항목은 비교할 수 없어 뺀다. */
function coursePlaces(course: { name: string | null; lat: number | string | null; lng: number | string | null }[] | null) {
  return (course ?? []).flatMap((c) =>
    c.name !== null && c.lat !== null && c.lng !== null ? [{ name: c.name, lat: Number(c.lat), lng: Number(c.lng) }] : [],
  );
}

/** 카드 묶음을 고를 후보 풀 크기(카카오에서 이만큼 모아 그중 10장을 고른다). */
const SEARCH_POOL = 30;
/** "다시 선택"은 앞서 보여 준 카드를 뺀 나머지에서 고르므로 카카오가 줄 수 있는 만큼(15곳 × 3쪽) 넓게 찾는다. */
const RESELECT_POOL = 45;
/** 한 번에 이어 받는 카드 수 */
const RESELECT_SIZE = 10;

export interface ItemActionState {
  error?: string;
  /** 후보가 3곳 미만이라 만든 사람이 이름으로 직접 찾는 상태 */
  shortage?: { kind: ItemKind; found: number; q: string; hours: string; results?: { key: string; name: string; address: string }[] };
}

function ids(form: FormData) {
  const groupId = typeof form.get("group_id") === "string" ? (form.get("group_id") as string) : "";
  const requestId = typeof form.get("request_id") === "string" ? (form.get("request_id") as string) : "";
  return isUuid(groupId) && isUuid(requestId) ? { groupId, requestId, here: `/groups/${groupId}/requests/${requestId}` } : null;
}

/** DB 함수가 사용자용 문구로 던진 예외(P0001·P0002)는 그대로 보여 주고, 그 밖의 오류는 상세를 숨긴다. */
function itemError(name: string, error: { code?: string; message: string }, here: string, fallback: string): ItemActionState {
  if (error.code === "28000") redirect(`/login?next=${encodeURIComponent(here)}`);
  if (error.code === "P0001" || error.code === "P0002") return { error: error.message };
  console.error(`${name} failed:`, error.code);
  return { error: `${fallback} ${GENERIC}` };
}

/** 추천 3곳 중 하나를 첫 장소로 확정한다(요청을 만든 사람만, DB 함수가 확인). 담은 항목이 없을 때만 바꿀 수 있다. */
export async function confirmFirstPlaceAction(_prev: ItemActionState, form: FormData): Promise<ItemActionState> {
  const where = ids(form);
  if (!where) return { error: "요청을 찾을 수 없어요." };
  const placeId = Number(form.get("place_id"));
  if (!Number.isInteger(placeId) || placeId < 1) return { error: "첫 장소를 골라 주세요." };

  const supabase = await createClient();
  const userId = await currentUserId(supabase);
  if (!userId) redirect(`/login?next=${encodeURIComponent(where.here)}`);

  const { error } = await supabase.rpc("confirm_first_place", { p_request_id: where.requestId, p_place_id: placeId });
  if (error) return itemError("confirm_first_place", error, where.here, "확정하지 못했어요.");
  redirect(where.here);
}

/**
 * 항목을 열고 후보 카드 묶음을 만든다(요청을 만든 사람만). 직전 확정 항목 근처의 후보를 카카오에서 찾아
 * 처음 3장은 서로 다른 분류로 섞고 10장까지 카드로 저장한다. 투표자 명단은 DB 함수가 이 시점의 참여자로 고정한다.
 */
export async function openItemAction(_prev: ItemActionState, form: FormData): Promise<ItemActionState> {
  const where = ids(form);
  if (!where) return { error: "요청을 찾을 수 없어요." };
  const kind = form.get("kind");
  const category = typeof kind === "string" ? KIND_SEARCH[kind as ItemKind] : undefined;
  if (typeof kind !== "string" || !ADDABLE_KINDS.includes(kind as ItemKind) || !category) return { error: "고를 수 없는 종류예요." };

  const supabase = await createClient();
  const userId = await currentUserId(supabase);
  if (!userId) redirect(`/login?next=${encodeURIComponent(where.here)}`);

  const { data: request } = await supabase
    .from("outing_requests")
    .select("id, created_by, status, target_date, start_hour")
    .eq("id", where.requestId)
    .maybeSingle();
  if (!request || request.created_by !== userId) return { error: "요청을 찾을 수 없어요." };
  const deadline = parseDeadlineHours(form.get("deadline_hours"), deadlineLimit(request.target_date, request.start_hour));
  if (!deadline.ok) return { error: deadline.error };
  const { data: course } = await supabase
    .from("outing_items")
    .select("name, lat, lng")
    .eq("request_id", where.requestId)
    .eq("status", "confirmed")
    .order("position", { ascending: false });
  const last = course?.[0];
  if (!last || last.lat === null || last.lng === null) return { error: "먼저 첫 장소를 확정해 주세요." };

  const searched = await findKindCandidates(supabase, { lat: last.lat, lng: last.lng }, kind as ItemKind, request.target_date, SEARCH_POOL);
  if (searched === null) return { error: `후보를 찾지 못했어요. ${GENERIC}` };
  // 이미 코스에 정한 가게는 후보에서 뺀다(식당을 두 번 담거나, 술 항목에 식당으로 정한 곳이 나오는 일을 막는다).
  const found = withoutPlaces(searched, coursePlaces(course));
  let deck = firstDeck(kind as ItemKind, found, last.name ?? "앞 장소");
  // 후보가 부족하면 바로 열지 않고, 만든 사람이 이름으로 찾아 넣거나 찾은 곳만으로 진행하게 한다.
  // 직접 고른 곳이 오면 이번 검색의 후보가 몇 곳이든 그 곳을 넣는다(다시 검색해 3곳 이상이 돼도 선택을 버리지 않는다).
  const pick = form.get("place_pick");
  if (typeof pick === "string" || (found.length < MIN_CANDIDATES && !(form.get("proceed") === "1" && found.length > 0))) {
    const q = String(form.get("place_q") ?? "").trim().slice(0, MANUAL_QUERY_MAX);
    // 고른 마감 시간은 돌려줘서 다음 폼에도 남게 한다(폼 동작 뒤에는 입력이 초기값으로 돌아간다).
    const shortage = { kind: kind as ItemKind, found: found.length, q, hours: String(form.get("deadline_hours") ?? "") };
    if (!q || (form.get("place_search") === null && typeof pick !== "string")) return { shortage };
    const named = await searchByName({ lat: last.lat, lng: last.lng }, q);
    if (named === null) return { shortage, error: `장소를 찾지 못했어요. ${GENERIC}` };
    const results = withoutPlaces(named, coursePlaces(course));
    if (typeof pick !== "string") return { shortage: { ...shortage, results: results.map((n) => ({ key: placeKey(n), name: n.name, address: n.address })) } };
    const chosen = results.find((n) => placeKey(n) === pick);
    if (!chosen) return { shortage, error: "고른 장소를 다시 찾지 못했어요. 한 번 더 찾아 주세요." };
    deck = [manualCard(chosen), ...deck.filter((c) => placeKey(c) !== placeKey(chosen))].slice(0, DECK_SIZE);
  }

  const { error } = await supabase.rpc("open_outing_item", {
    p_request_id: where.requestId,
    p_kind: kind,
    p_cards: deck,
    p_deadline_hours: deadline.hours,
  });
  if (error) return itemError("open_outing_item", error, where.here, "항목을 열지 못했어요.");
  revalidatePath(where.here);
  return {};
}

/** 좋아요가 가장 많은 카드 중 하나로 항목을 확정한다(요청을 만든 사람만, 규칙은 DB 함수가 확인). */
/**
 * 닫힌 항목(동률·기준 미달)에서 "다시 선택": 이전 반응을 그대로 두고 새 카드 10장을 이어 받는다.
 * 카드 순서는 모임의 분류별 반응(좋아요·싫어요)으로 정한다. 이미 보여 준 카드는 다시 내지 않는다.
 */
export async function reselectItemAction(_prev: ItemActionState, form: FormData): Promise<ItemActionState> {
  const where = ids(form);
  const itemId = form.get("item_id");
  if (!where || typeof itemId !== "string" || !isUuid(itemId)) return { error: "다시 고를 수 없는 항목이에요." };

  const supabase = await createClient();
  const userId = await currentUserId(supabase);
  if (!userId) redirect(`/login?next=${encodeURIComponent(where.here)}`);

  const { data: request } = await supabase
    .from("outing_requests")
    .select("id, created_by, target_date, start_hour")
    .eq("id", where.requestId)
    .maybeSingle();
  if (!request || request.created_by !== userId) return { error: "요청을 찾을 수 없어요." };
  const deadline = parseDeadlineHours(form.get("deadline_hours"), deadlineLimit(request.target_date, request.start_hour));
  if (!deadline.ok) return { error: deadline.error };

  const [{ data: item }, { data: shown }, { data: scores }, { data: course }] = await Promise.all([
    supabase.from("outing_items").select("id, kind, status").eq("id", itemId).eq("request_id", where.requestId).maybeSingle(),
    supabase.from("item_cards").select("name, lat, lng").eq("item_id", itemId),
    supabase.rpc("item_group_scores", { p_item_id: itemId }),
    supabase
      .from("outing_items")
      .select("name, lat, lng")
      .eq("request_id", where.requestId)
      .eq("status", "confirmed")
      .order("position", { ascending: false }),
  ]);
  const kind = item?.kind as ItemKind | undefined;
  const category = kind ? KIND_SEARCH[kind] : undefined;
  if (!item || item.status !== "closed" || !kind || !category) return { error: "투표가 닫힌 항목에서만 다시 고를 수 있어요." };
  const last = course?.[0];
  if (!last || last.lat === null || last.lng === null) return { error: "먼저 첫 장소를 확정해 주세요." };
  const already = shown ?? [];
  if (already.length + RESELECT_SIZE > MAX_CARDS_PER_ITEM) {
    return { error: "더 받을 후보가 없어요. 지금까지의 최다 좋아요로 정하거나 항목을 취소해 주세요." };
  }

  const found = await findKindCandidates(supabase, { lat: last.lat, lng: last.lng }, kind, request.target_date, RESELECT_POOL);
  if (found === null) return { error: `후보를 찾지 못했어요. ${GENERIC}` };
  const deck = pickNextDeck(
    withoutPlaces(found, coursePlaces(course)),
    last.name ?? "앞 장소",
    already.map((c) => ({ name: c.name, lat: Number(c.lat), lng: Number(c.lng) })),
    (Array.isArray(scores) ? scores : []) as GroupTally[],
    RESELECT_SIZE,
    nearReasonFor(kind as ItemKind, last.name ?? "앞 장소"),
  );
  if (deck.length === 0) return { error: "더 받을 후보가 없어요. 지금까지의 최다 좋아요로 정하거나 항목을 취소해 주세요." };

  const { error } = await supabase.rpc("reselect_outing_item", { p_item_id: itemId, p_cards: deck, p_deadline_hours: deadline.hours });
  if (error) return itemError("reselect_outing_item", error, where.here, "다시 고르지 못했어요.");
  revalidatePath(where.here);
  return {};
}

export async function confirmItemAction(_prev: ItemActionState, form: FormData): Promise<ItemActionState> {
  const where = ids(form);
  const itemId = form.get("item_id");
  const cardId = form.get("card_id");
  if (!where || typeof itemId !== "string" || typeof cardId !== "string" || !isUuid(itemId) || !isUuid(cardId)) return { error: "고를 수 없는 카드예요." };

  const supabase = await createClient();
  const userId = await currentUserId(supabase);
  if (!userId) redirect(`/login?next=${encodeURIComponent(where.here)}`);

  const { error } = await supabase.rpc("confirm_outing_item", { p_item_id: itemId, p_card_id: cardId });
  if (error) return itemError("confirm_outing_item", error, where.here, "정하지 못했어요.");
  revalidatePath(where.here);
  return {};
}

/** 투표 중인 항목을 취소한다(카드와 반응도 함께 지워진다). 요청을 만든 사람만. */
export async function cancelItemAction(_prev: ItemActionState, form: FormData): Promise<ItemActionState> {
  const where = ids(form);
  if (!where) return { error: "요청을 찾을 수 없어요." };

  const supabase = await createClient();
  const userId = await currentUserId(supabase);
  if (!userId) redirect(`/login?next=${encodeURIComponent(where.here)}`);

  const { error } = await supabase.rpc("cancel_outing_item", { p_request_id: where.requestId });
  if (error) return itemError("cancel_outing_item", error, where.here, "취소하지 못했어요.");
  revalidatePath(where.here);
  return {};
}

/** 마지막 항목을 뺀다(첫 장소는 뺄 수 없다). */
export async function removeLastItemAction(_prev: ItemActionState, form: FormData): Promise<ItemActionState> {
  const where = ids(form);
  if (!where) return { error: "요청을 찾을 수 없어요." };

  const supabase = await createClient();
  const userId = await currentUserId(supabase);
  if (!userId) redirect(`/login?next=${encodeURIComponent(where.here)}`);

  const { error } = await supabase.rpc("remove_outing_item", { p_request_id: where.requestId });
  if (error) return itemError("remove_outing_item", error, where.here, "빼지 못했어요.");
  revalidatePath(where.here);
  return {};
}
