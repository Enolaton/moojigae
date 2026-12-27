"use client";

import Link from "next/link";
import { useEffect } from "react";

// 예상하지 못한 오류가 나면 영어 기본 화면 대신 보여 준다. 오류 내용은 화면에 내지 않는다.
export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-md flex-col items-center justify-center gap-4 px-4 py-10 text-center">
      <h1 className="text-2xl font-bold tracking-tight">잠시 문제가 생겼어요</h1>
      <p className="text-sm text-zinc-600 dark:text-zinc-300">다시 시도해도 안 되면 잠시 뒤에 들어와 주세요.</p>
      <button type="button" onClick={() => retry()} className="min-h-11 w-full rounded-lg border border-zinc-300 px-4 py-2 text-sm active:scale-[0.98] dark:border-zinc-700">
        다시 시도
      </button>
      <Link href="/" className="inline-flex min-h-11 items-center text-sm underline">
        처음 화면으로
      </Link>
    </main>
  );
}
