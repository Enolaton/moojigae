"use client";

import { useEffect, useState } from "react";

/** 처음에는 숨겼다가 ms 뒤에 보여 준다. 정상이라면 그 전에 화면이 바뀌어 사라진다. */
export function LateReveal({ ms, children }: { ms: number; children: React.ReactNode }) {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setShown(true), ms);
    return () => clearTimeout(timer);
  }, [ms]);
  return shown ? <>{children}</> : null;
}
