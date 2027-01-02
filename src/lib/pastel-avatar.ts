// 닉네임 기반 결정적 파스텔 아바타 색상·이니셜 순수 헬퍼.

export const PASTEL_AVATAR_TONES = ["coral", "sky", "teal", "butter", "green"] as const;

export type PastelAvatarTone = (typeof PASTEL_AVATAR_TONES)[number];

/** 닉네임 문자열에서 결정적(FNV-1a)으로 파스텔 팔레트 톤을 고른다. */
export function pickAvatarTone(name: string | null | undefined): PastelAvatarTone {
  const normalized = (name ?? "").trim();
  if (!normalized) return PASTEL_AVATAR_TONES[0];

  let hash = 0x811c9dc5;
  for (const ch of normalized) {
    hash ^= ch.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return PASTEL_AVATAR_TONES[hash % PASTEL_AVATAR_TONES.length];
}

/** 닉네임 첫 글자(ASCII 영문은 대문자)를 꺼낸다. 비어 있으면 "?". */
export function extractAvatarInitial(name: string | null | undefined): string {
  const normalized = (name ?? "").trim();
  if (!normalized) return "?";
  const [first] = [...normalized];
  if (!first) return "?";
  return /^[a-z]$/.test(first) ? first.toUpperCase() : first;
}
