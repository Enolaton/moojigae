import Link from "next/link";
import { CodeForm } from "./code-form";

// 로그인하지 않았으면 proxy 가 /login 으로 보낸다. 코드를 넣으면 /join/[code] 에서 성향을 고른다.
export default function JoinByCodePage() {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-md flex-col items-center justify-center gap-6 px-4 py-10 text-center">
      <h1 className="text-2xl font-bold tracking-tight">코드로 그룹 입장하기</h1>
      <p className="text-sm text-zinc-600 dark:text-zinc-300">친구에게 받은 초대 코드를 입력해 주세요.</p>
      <CodeForm />
      <Link href="/" className="link-tap text-sm text-zinc-500 underline">처음으로</Link>
    </main>
  );
}
