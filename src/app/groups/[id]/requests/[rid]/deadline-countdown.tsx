"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { remainingLabel } from "@/lib/itinerary";
import { createClient } from "@/lib/supabase/client";

/**
 * 투표 마감까지 남은 시간을 보여 준다. 마감 시각이 되면 DB 의 settle_outing_item 을 불러 항목을 닫고(결과가 하나이고 기준을
 * 넘으면 자동 확정) 화면을 새로 읽는다. 화면을 열어 둔 사람이 없어도 다음에 누가 열 때 서버가 같은 일을 한다.
 */
export function DeadlineCountdown({ itemId, deadlineAt }: { itemId: string; deadlineAt: string }) {
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);
  const end = Date.parse(deadlineAt);
  const [now, setNow] = useState(() => Date.now());
  const settling = useRef(false);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(id);
  }, []);

  const left = end - now;
  useEffect(() => {
    if (left > 0 || settling.current) return;
    settling.current = true;
    supabase.rpc("settle_outing_item", { p_item_id: itemId }).then(() => router.refresh());
  }, [left, itemId, supabase, router]);

  const at = new Date(end).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric", hour: "numeric", minute: "2-digit" });
  const label = remainingLabel(left);
  return (
    <p className="text-xs tabular-nums text-ink-muted" suppressHydrationWarning>
      {label ? (
        <>
          투표 마감까지 <strong className="font-mono text-ink-primary">{label}</strong> ({at})
        </>
      ) : (
        "투표가 마감됐어요. 결과를 확인하는 중이에요."
      )}
    </p>
  );
}
