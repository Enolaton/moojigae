"use client";

import { useEffect, useState } from "react";

/**
 * 그룹 나가기 직후 `/groups?left=...`로 이동했을 때 완료 안내를 한 번만 보여 준다.
 * 표시 직후 주소에서 ?left 쿼리를 지워 새로고침해도 남지 않게 하고,
 * 다른 화면으로 이동했다가 돌아올 때(Activity 복원 포함)도 다시 보이지 않게 닫는다.
 */
export function LeftGroupNotice() {
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.has("left")) {
      url.searchParams.delete("left");
      const next = url.pathname + (url.search ? url.search : "") + url.hash;
      window.history.replaceState(window.history.state, "", next);
    }

    return () => {
      // 개발 모드 StrictMode의 즉시 재실행에서는 경로가 /groups 그대로이므로 유지하고,
      // 실제로 다른 페이지로 이동(Activity 숨김)할 때만 닫는다.
      if (window.location.pathname !== "/groups") {
        setHidden(true);
      }
    };
  }, []);

  if (hidden) return null;

  return (
    <p
      role="status"
      className="w-full rounded-lg border border-zinc-300 bg-zinc-50 px-4 py-3 text-sm text-zinc-800 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
    >
      그룹에서 나갔어요.
    </p>
  );
}
