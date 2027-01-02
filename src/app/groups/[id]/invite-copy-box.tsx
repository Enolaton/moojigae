"use client";

import { useEffect, useRef, useState } from "react";

/** 초대 코드·링크 원탭 복사 박스. 복사 실패 시에도 사용자가 직접 복사할 수 있게 안내한다. */
export function InviteCopyBox({
  inviteCode,
  inviteHref,
}: {
  inviteCode: string;
  inviteHref: string;
}) {
  const [feedback, setFeedback] = useState<{ text: string; tone: "ok" | "muted" } | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  function announce(text: string, tone: "ok" | "muted") {
    if (timerRef.current) clearTimeout(timerRef.current);
    setFeedback({ text, tone });
    timerRef.current = setTimeout(() => setFeedback(null), 4000);
  }

  async function copy(kind: "code" | "link") {
    const value = kind === "code" ? inviteCode : `${window.location.origin}${inviteHref}`;
    try {
      await navigator.clipboard.writeText(value);
      announce(kind === "code" ? "초대 코드를 복사했어요." : "초대 링크를 복사했어요.", "ok");
    } catch {
      announce(
        kind === "code"
          ? `복사가 지원되지 않아 코드를 직접 선택해 주세요: ${inviteCode}`
          : `복사가 지원되지 않아 링크를 직접 선택해 주세요: ${value}`,
        "muted",
      );
    }
  }

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border-subtle bg-surface-subtle px-4 py-3.5">
        <div className="min-w-0">
          <p className="break-all font-mono text-[1.1875rem] font-bold tracking-[0.14em] text-ink-primary tabular-nums">
            {inviteCode}
          </p>
          <p className="mt-0.5 break-all font-mono text-xs text-ink-muted">링크: {inviteHref}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => copy("code")}
            className="btn-secondary inline-flex min-h-[44px] items-center justify-center rounded-lg px-3.5 py-2 text-[0.8125rem] font-semibold"
          >
            코드 복사
          </button>
          <button
            type="button"
            onClick={() => copy("link")}
            className="btn-secondary inline-flex min-h-[44px] items-center justify-center rounded-lg px-3.5 py-2 text-[0.8125rem] font-semibold"
          >
            링크 복사
          </button>
        </div>
      </div>
      <p className="mt-1.5 text-xs text-ink-muted">
        코드나 링크를 받은 사람은 로그인 후 바로 참여할 수 있어요.
      </p>
      <p
        role="status"
        aria-live="polite"
        className={`mt-1 min-h-[1.25rem] break-all text-[0.8125rem] font-semibold ${
          feedback?.tone === "ok" ? "text-success" : "text-ink-muted"
        }`}
      >
        {feedback?.text ?? ""}
      </p>
    </div>
  );
}
