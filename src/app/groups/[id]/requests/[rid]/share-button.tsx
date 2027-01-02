"use client";

import { useState } from "react";

/** 공유 링크(/r/[추천 id])를 복사하거나, 지원하는 기기에서는 공유 시트를 연다. */
export function ShareButton({ recommendationId }: { recommendationId: string }) {
  const [msg, setMsg] = useState("");

  async function share() {
    const url = `${window.location.origin}/r/${recommendationId}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: "무지개 추천 결과", url });
        return;
      }
      await navigator.clipboard.writeText(url);
      setMsg("링크를 복사했어요.");
    } catch (e) {
      if ((e as Error).name === "AbortError") return; // 사용자가 공유를 닫음
      setMsg(url); // 복사 권한이 없으면 주소를 그대로 보여 준다
    }
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <button type="button" onClick={share} className="btn-secondary min-h-[44px] rounded-lg px-3.5 py-2 text-[0.8125rem] font-semibold">
        결과 링크 공유
      </button>
      {msg && <p className="break-all text-xs text-ink-muted">{msg}</p>}
    </div>
  );
}
