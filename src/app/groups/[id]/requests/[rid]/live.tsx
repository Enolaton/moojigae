"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { createClient } from "@/lib/supabase/client";
import { liveSignature } from "@/lib/live-signature";

/** 실시간 연결이 끊긴 동안 화면을 새로 읽는 간격(ms). */
const FALLBACK_POLL_MS = 15_000;
/** 연결이 멀쩡해 보여도 알림을 놓쳤을 때를 대비해, 화면이 보이는 동안 이 간격으로 한 번씩 새로 읽는다(ms). */
const SAFETY_POLL_MS = 60_000;
/** 짧은 새로 읽기(이 값 미만)를 이 시간 넘게 이어 가면 느린 간격으로 바꾼다(ms). */
const SLOW_AFTER_MS = 90_000;
const SLOW_AFTER_MIN_MS = 5_000;
/** 탭이 이 시간 넘게 숨어 있다 돌아오면 바로 새로 읽는다(ms). */
const HIDDEN_REFRESH_MS = 5_000;

/** 화면에 보이는 진행 상황의 요약. 하나라도 읽지 못하면 null(그때는 화면을 새로 읽는다). */
async function readSignature(supabase: ReturnType<typeof createClient>, requestId: string): Promise<string | null> {
  const [requests, participants, recommendations, items, voters] = await Promise.all([
    supabase.from("outing_requests").select("status").eq("id", requestId),
    supabase.from("request_participants").select("user_id, submitted_at").eq("request_id", requestId),
    supabase.from("recommendations").select("id").eq("request_id", requestId),
    supabase.from("outing_items").select("id, status, name, deadline_at").eq("request_id", requestId),
    supabase.from("item_voters").select("item_id, user_id, reacted, outing_items!inner(request_id)").eq("outing_items.request_id", requestId),
  ]);
  const ids = (recommendations.data ?? []).map((r) => r.id);
  const votes = ids.length ? await supabase.from("votes").select("user_id, choice, rating").in("recommendation_id", ids) : { data: [], error: null };
  if ([requests, participants, recommendations, items, voters, votes].some((r) => r.error)) return null;
  return liveSignature({
    requests: requests.data ?? [],
    participants: participants.data ?? [],
    recommendations: recommendations.data ?? [],
    votes: votes.data ?? [],
    items: items.data ?? [],
    voters: voters.data ?? [],
  });
}

/**
 * 같은 요청의 참여자가 조건을 입력하거나, 추천에 투표하거나, 항목이 열리고 정해지거나, 카드 반응 수가 바뀌면 화면을 새로 읽는다.
 * 이 컴포넌트는 아무것도 그리지 않는다. 변경 알림은 RLS 를 따르므로 그룹 멤버에게만 간다.
 *
 * 실시간 알림은 오래 열어 둔 화면에서 조용히 끊기는 일이 있어(2026-12-12 두 계정 확인에서 만든 사람 화면이 갱신을 놓침),
 * 알림에만 기대지 않고 보조 장치를 둔다: 탭으로 돌아올 때·인터넷이 돌아올 때·연결이 복구될 때 새로 읽고,
 * 연결이 끊겨 있으면 짧은 간격으로, 멀쩡해 보여도 느슨한 간격으로 새로 읽는다.
 */
export function RequestLive({ requestId, myId, pollMs }: { requestId: string; myId: string; pollMs?: number }) {
  const router = useRouter();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // 실시간 알림과 별개로, 다른 사람의 진행을 곧 보여 줘야 하는 상태에서는 화면이 보이는 동안 이 간격으로 확인한다.
  // 확인은 브라우저가 Supabase 를 직접 읽고, 화면 전체를 다시 읽는 것은 바뀌었을 때와 아래의 60초 보조 새로 읽기뿐이다.
  // 실시간 알림이 늦거나 놓칠 수 있어(2026-12-20 운영에서 한 번 10초 넘게 걸림, 같은 시각 직접 구독은 1초 만에 받음.
  // 12-21 재측정에서는 몇 분 열어 둔 화면도 4~6초 안에 반영돼 원인은 못 찾음) 알림에만 기대지 않는다.
  // 간격이 5초 미만이면 추천 계산을 기다리는 짧은 새로 읽기라, 90초가 지나면 15초 간격으로 늦춘다.
  useEffect(() => {
    if (!pollMs) return;
    const supabase = createClient();
    const started = Date.now();
    let stop = false;
    let id: ReturnType<typeof setTimeout>;
    let last: string | null = null;
    // 화면을 연 직후의 상태를 기준으로 잡는다. 이후에는 요약이 달라졌을 때만 서버에서 다시 그린다.
    void readSignature(supabase, requestId)
      .then((s) => (last ??= s))
      .catch(() => {});
    const tick = async () => {
      if (stop) return;
      if (document.visibilityState === "visible") {
        const sig = await readSignature(supabase, requestId).catch(() => null);
        if (stop) return;
        if (sig === null || sig !== last) router.refresh();
        last = sig;
      }
      const slow = pollMs < SLOW_AFTER_MIN_MS && Date.now() - started > SLOW_AFTER_MS;
      id = setTimeout(tick, slow ? FALLBACK_POLL_MS : pollMs);
    };
    id = setTimeout(tick, pollMs);
    return () => {
      stop = true;
      clearTimeout(id);
    };
  }, [pollMs, requestId, router]);

  useEffect(() => {
    const supabase = createClient();
    let disposed = false;
    let connected = false;
    let wasDown = false;
    let hiddenAt: number | null = null;
    let poll: ReturnType<typeof setInterval> | null = null;

    const visible = () => document.visibilityState === "visible";
    // 변경이 몰려 와도 화면은 한 번만 새로 읽는다(카드 반응마다 모두의 화면을 읽으면 느려진다).
    const refresh = () => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => router.refresh(), 1500);
    };
    const refreshNow = () => {
      if (timer.current) clearTimeout(timer.current);
      router.refresh();
    };
    // 보조 새로 읽기: 연결이 끊겨 있으면 짧게, 아니면 느슨하게. 숨은 탭은 건너뛴다(돌아올 때 읽는다).
    const startPoll = (ms: number) => {
      if (poll) clearInterval(poll);
      poll = setInterval(() => {
        if (visible()) router.refresh();
      }, ms);
    };

    const channel = supabase
      .channel(`request:${requestId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "request_participants", filter: `request_id=eq.${requestId}` }, refresh)
      // 요청 상태(추천 완료·확정)가 바뀌면 모두의 화면이 바뀐다.
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "outing_requests", filter: `id=eq.${requestId}` }, refresh)
      // 첫 장소 추천 투표. 행에 요청 번호가 없어 거르지 못하므로 내 투표가 아닌 변경만 따르고, 다른 요청의 변경은 화면에서 걸러진다.
      .on("postgres_changes", { event: "*", schema: "public", table: "votes" }, (payload) => {
        const row = (payload.new ?? payload.old) as { user_id?: string } | null;
        if (row?.user_id !== myId) refresh();
      })
      // 항목이 열리거나 정해지면(상태 변화) 모두의 화면이 바뀐다.
      .on("postgres_changes", { event: "*", schema: "public", table: "outing_items", filter: `request_id=eq.${requestId}` }, refresh)
      // 투표자별 반응 수(진행 상황). 행은 RLS 로 그룹원에게만 오고, 다른 요청의 변경은 화면에서 걸러진다.
      // 내 반응은 카드 화면이 저장을 마친 뒤 직접 새로 읽으므로 여기서는 다른 사람의 변경만 따른다.
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "item_voters" }, (payload) => {
        if ((payload.new as { user_id?: string } | null)?.user_id !== myId) refresh();
      })
      .subscribe((status) => {
        if (disposed) return;
        if (status === "SUBSCRIBED") {
          connected = true;
          startPoll(SAFETY_POLL_MS);
          // 끊겼다 복구되면 그 사이 놓친 변경을 한 번에 따라잡는다.
          if (wasDown) refreshNow();
          wasDown = false;
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
          connected = false;
          wasDown = true;
          startPoll(FALLBACK_POLL_MS);
        }
      });

    const onVisibility = () => {
      if (!visible()) {
        hiddenAt = Date.now();
        return;
      }
      // 숨어 있던 탭으로 돌아오면(휴대폰 잠금 해제 포함) 그동안의 변경을 바로 읽는다.
      if (hiddenAt !== null && Date.now() - hiddenAt > HIDDEN_REFRESH_MS) refreshNow();
      hiddenAt = null;
    };
    const onOnline = () => {
      if (!connected) wasDown = true;
      refreshNow();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("online", onOnline);

    return () => {
      disposed = true;
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("online", onOnline);
      if (timer.current) clearTimeout(timer.current);
      if (poll) clearInterval(poll);
      void supabase.removeChannel(channel);
    };
  }, [requestId, myId, router]);

  return null;
}
