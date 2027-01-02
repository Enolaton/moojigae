import { extractAvatarInitial, pickAvatarTone, type PastelAvatarTone } from "@/lib/pastel-avatar";

const SIZE_CLASS = {
  sm: "h-6 w-6 text-[0.6875rem]",
  md: "h-8 w-8 text-xs",
  lg: "h-10 w-10 text-sm",
} as const;

export interface PastelAvatarProps {
  name: string;
  size?: keyof typeof SIZE_CLASS;
  tone?: PastelAvatarTone;
  /** 옆에 닉네임 텍스트가 함께 보이면 true(기본값)로 스크린리더 중복 낭독을 막는다. */
  decorative?: boolean;
  className?: string;
}

/** 닉네임 기반 결정적 파스텔 이니셜 아바타. 라이트·코코아 다크 모두 AA 5.5:1+ 대비를 유지한다. */
export function PastelAvatar({
  name,
  size = "md",
  tone,
  decorative = true,
  className,
}: PastelAvatarProps) {
  const resolvedTone = tone ?? pickAvatarTone(name);
  const initial = extractAvatarInitial(name);

  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded-full font-bold select-none cat-${resolvedTone} ${SIZE_CLASS[size]} ${className ?? ""}`}
      aria-hidden={decorative ? true : undefined}
      role={decorative ? undefined : "img"}
      aria-label={decorative ? undefined : name}
    >
      {initial}
    </span>
  );
}
