"use server";

import { redirect, RedirectType } from "next/navigation";
import { normalizeInviteCode, parseGroupForm, parsePreferenceChoice, preferenceArgs } from "@/lib/groups";
import { isUuid } from "@/lib/outings";
import { createClient } from "@/lib/supabase/server";

export interface GroupFormState {
  errors: Record<string, string>;
  values: Record<string, string>;
}

export async function createGroup(_prev: GroupFormState, form: FormData): Promise<GroupFormState> {
  const values = {
    name: typeof form.get("name") === "string" ? (form.get("name") as string) : "",
    type: typeof form.get("type") === "string" ? (form.get("type") as string) : "",
  };
  const parsed = parseGroupForm(form);
  const pref = parsePreferenceChoice(form);
  if (!parsed.ok) return { errors: parsed.errors, values };
  if (!pref.ok) return { errors: { form: pref.error }, values };

  const supabase = await createClient();
  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) redirect("/login?next=/groups/new");

  const { data, error } = await supabase
    .from("groups")
    .insert({ ...parsed.value, owner_id: userData.user.id })
    .select("id")
    .single();

  if (error || !data) {
    // 23503: 프로필(외래 키)이 없음 → 온보딩부터. 그 밖의 오류는 상세를 노출하지 않는다.
    if (error?.code === "23503") redirect("/onboarding?next=/groups/new");
    return { errors: { form: "그룹을 만들지 못했어요. 잠시 후 다시 시도해 주세요." }, values };
  }

  // 새로 체크한 경우에만 이 그룹의 취향을 따로 저장한다. 저장된 성향을 쓰면 아무것도 하지 않는다.
  if (pref.value.mode === "new") {
    const { error: prefError } = await supabase.rpc("set_member_preferences", {
      p_group_id: data.id,
      ...preferenceArgs(pref.value),
    });
    // 그룹은 이미 만들어졌으므로 실패해도 상세 화면으로 보낸다(저장된 성향이 쓰인다).
    if (prefError) console.error("set_member_preferences failed:", prefError.code);
  }

  redirect(`/groups/${data.id}`);
}

export interface JoinState {
  error?: string;
}

/** 초대 코드로 참여한다. 코드 확인과 정원 검사는 DB 함수(join_group)가 한 트랜잭션으로 처리한다. */
export async function joinGroup(_prev: JoinState, form: FormData): Promise<JoinState> {
  const rawCode = form.get("code");
  const code = typeof rawCode === "string" ? normalizeInviteCode(rawCode) : null;
  if (!code) return { error: "초대 코드가 올바르지 않아요." };

  const pref = parsePreferenceChoice(form);
  if (!pref.ok) return { error: pref.error };

  const supabase = await createClient();
  const { data: userData } = await supabase.auth.getUser();
  const here = `/join/${code}`;
  if (!userData.user) redirect(`/login?next=${encodeURIComponent(here)}`);

  const { data, error } = await supabase.rpc("join_group", { p_code: code, ...preferenceArgs(pref.value) });
  if (error) {
    // 28000: 로그인 필요. P0001·P0002 는 DB 가 사용자용 문구로 던진 예외다. 그 밖의 오류는 상세를 숨긴다.
    if (error.code === "28000") redirect(`/login?next=${encodeURIComponent(here)}`);
    if (error.code === "P0001" && error.message.includes("온보딩")) redirect(`/onboarding?next=${encodeURIComponent(here)}`);
    if (error.code === "P0001" || error.code === "P0002") return { error: error.message };
    return { error: "참여하지 못했어요. 잠시 후 다시 시도해 주세요." };
  }

  redirect(`/groups/${data}`);
}

export interface CodeState {
  error?: string;
  code?: string;
}

/** 코드 입력 화면: 형식만 확인하고 /join/[code] 로 보낸다. 코드가 실제로 있는지는 참여 시점에 DB 가 확인한다. */
export async function enterInviteCode(_prev: CodeState, form: FormData): Promise<CodeState> {
  const raw = form.get("code");
  const value = typeof raw === "string" ? raw : "";
  const code = normalizeInviteCode(value);
  if (!code) return { error: "초대 코드를 입력해 주세요. 영문 대문자와 숫자만 쓸 수 있어요.", code: value };
  redirect(`/join/${code}`);
}

export interface LeaveGroupState {
  error?: string;
}

/** 그룹 나가기. 그룹장이면 DB 함수가 다른 멤버에게 넘긴다. */
export async function leaveGroup(
  groupId: string,
  _prev: LeaveGroupState,
  _form: FormData,
): Promise<LeaveGroupState> {
  void _prev;
  void _form;
  if (!isUuid(groupId)) return { error: "그룹 정보를 확인할 수 없어요." };
  const supabase = await createClient();
  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) redirect(`/login?next=${encodeURIComponent(`/groups/${groupId}`)}`);

  const { error } = await supabase.rpc("leave_group", { p_group_id: groupId });
  if (error) {
    if (error.code === "28000") redirect(`/login?next=${encodeURIComponent(`/groups/${groupId}`)}`);
    if (error.code === "P0002") return { error: "이미 나간 그룹이거나 이 그룹의 멤버가 아니에요." };
    console.error("leave_group failed:", error.code);
    return { error: "그룹에서 나가지 못했어요. 잠시 후 다시 시도해 주세요." };
  }

  redirect(`/groups?left=${Date.now().toString(36)}`, RedirectType.replace);
}
