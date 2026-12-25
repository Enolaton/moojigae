// 온보딩 프로필 입력 검증. 서버 액션과 테스트가 함께 쓰는 순수 함수라 Next 의존성이 없다.
// DB 제약(supabase/migrations/…init_schema.sql 의 profiles)과 같은 규칙을 한 번 더 확인해
// 사용자에게 한국어 오류 메시지를 보여 주기 위한 것이다. 최종 방어선은 DB 제약이다.

export const GENDERS = [
  { value: "female", label: "여성" },
  { value: "male", label: "남성" },
  { value: "other", label: "기타" },
] as const;

export const TRANSPORTS = [
  { value: "transit", label: "대중교통" },
  { value: "car", label: "자동차" },
  { value: "walk", label: "도보" },
] as const;

// 1인 기준 하루 예산대. 추천 점수식(예산 적합도)에서 쓴다.
export const BUDGET_BANDS = [
  { value: 1, label: "2만원 이하" },
  { value: 2, label: "2~4만원" },
  { value: 3, label: "4~7만원" },
  { value: 4, label: "7~10만원" },
  { value: 5, label: "10만원 이상" },
] as const;

// 장소 태그·행사 카테고리와 맞출 취향 목록.
export const INTERESTS = [
  "카페",
  "맛집",
  "전시·미술관",
  "공원·산책",
  "쇼핑",
  "영화·공연",
  "액티비티",
  "야경",
  "서점·도서관",
  "체험·공방",
] as const;

/** 만 14세 미만 가입 차단. DB 트리거와 동일하게 (현재 연도 − 15) 이하만 허용한다. */
export function maxBirthYear(now: Date = new Date()): number {
  return now.getFullYear() - 15;
}

export interface ProfileInput {
  nickname: string;
  birth_year: number;
  gender: "female" | "male" | "other" | null;
  home_dong: string | null;
  work_dong: string | null;
  budget_band: number | null;
  transport: "transit" | "car" | "walk" | null;
  likes: string[];
  dislikes: string[];
}

export type ParseResult =
  | { ok: true; value: ProfileInput }
  | { ok: false; errors: Record<string, string> };

const text = (v: FormDataEntryValue | null): string => (typeof v === "string" ? v.trim() : "");

function optionalOf<T extends string>(v: string, allowed: readonly T[]): T | null | undefined {
  if (v === "") return null;
  return (allowed as readonly string[]).includes(v) ? (v as T) : undefined;
}

export function parseProfileForm(form: FormData, now: Date = new Date(), opts: { requireConsent?: boolean } = {}): ParseResult {
  const errors: Record<string, string> = {};

  const nickname = text(form.get("nickname"));
  if (nickname.length < 1 || nickname.length > 20) errors.nickname = "닉네임은 1~20자로 입력해 주세요.";

  const birthRaw = text(form.get("birth_year"));
  const birth_year = Number(birthRaw);
  if (!/^\d{4}$/.test(birthRaw) || birth_year < 1900) {
    errors.birth_year = "출생연도를 4자리 숫자로 입력해 주세요.";
  } else if (birth_year > maxBirthYear(now)) {
    errors.birth_year = "만 14세 이상만 이용할 수 있어요.";
  }

  const gender = optionalOf(text(form.get("gender")), GENDERS.map((g) => g.value));
  if (gender === undefined) errors.gender = "성별 값이 올바르지 않아요.";

  const transport = optionalOf(text(form.get("transport")), TRANSPORTS.map((t) => t.value));
  if (transport === undefined) errors.transport = "이동수단 값이 올바르지 않아요.";

  const budgetRaw = text(form.get("budget_band"));
  let budget_band: number | null = null;
  if (budgetRaw !== "") {
    const n = Number(budgetRaw);
    if (!BUDGET_BANDS.some((b) => b.value === n)) errors.budget_band = "예산 값이 올바르지 않아요.";
    else budget_band = n;
  }

  const pick = (name: string): string[] => {
    const picked = form.getAll(name).filter((v): v is string => typeof v === "string");
    return [...new Set(picked)].filter((v) => (INTERESTS as readonly string[]).includes(v));
  };
  const likes = pick("likes");
  const dislikes = pick("dislikes");
  if (likes.some((l) => dislikes.includes(l))) {
    errors.dislikes = "좋아하는 것과 피하고 싶은 것에 같은 항목을 고를 수 없어요.";
  }

  // 상세 주소는 받지 않는다. 행정동(예: 성수동) 수준까지만 저장한다.
  const dong = (name: string): string | null => {
    const v = text(form.get(name));
    return v === "" ? null : v.slice(0, 30);
  };

  if ((opts.requireConsent ?? true) && form.get("consent") !== "on") errors.consent = "개인정보 수집·이용에 동의해 주세요.";

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    value: {
      nickname,
      birth_year,
      gender: gender ?? null,
      home_dong: dong("home_dong"),
      work_dong: dong("work_dong"),
      budget_band,
      transport: transport ?? null,
      likes,
      dislikes,
    },
  };
}

/** 로그인 후 이동할 경로. 같은 사이트 내부 경로만 허용해 오픈 리다이렉트를 막는다. */
export function safeNextPath(next: string | null | undefined, fallback = "/"): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.includes("\\")) return fallback;
  // URL 해석기는 탭·줄바꿈을 지우고 읽어서 "/<탭>/evil.com" 이 "//evil.com" 이 된다. 제어 문자는 통째로 거부한다.
  if (/[\u0000-\u001f\u007f]/.test(next)) return fallback;
  // 실제 해석 결과로도 확인한다. "/.//evil.com" 처럼 정리하면 "//…" 가 되는 경로를 막는다.
  const base = "http://internal.invalid";
  const url = new URL(next, base);
  if (url.origin !== base || url.pathname.startsWith("//")) return fallback;
  // 정리된 경로가 아니라 원래 문자열을 돌려준다(한글 경로 등이 바뀌지 않게).
  return next;
}
