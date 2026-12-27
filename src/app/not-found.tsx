import type { Metadata } from "next";
import Link from "next/link";
import { SERVICE_NAME } from "@/lib/site";

export const metadata: Metadata = {
  title: `페이지를 찾을 수 없어요 · ${SERVICE_NAME}`,
};

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-md flex-col items-center justify-center gap-4 px-4 py-10 text-center">
      <h1 className="text-2xl font-bold tracking-tight">페이지를 찾을 수 없어요</h1>
      <p className="text-sm text-zinc-600 dark:text-zinc-300">주소가 바뀌었거나, 볼 수 없는 페이지예요.</p>
      <Link href="/" className="w-full rounded-lg border border-zinc-300 px-4 py-3 text-sm dark:border-zinc-700">
        처음 화면으로
      </Link>
    </main>
  );
}
