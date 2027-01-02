"use client";

import { useRouter } from "next/navigation";
import { useMemo, useRef, useState } from "react";
import { cardNoticeFor, reactErrorMessage, type ItemKind, type Reaction } from "@/lib/itinerary";
import { createClient } from "@/lib/supabase/client";
import { CategoryLabel } from "@/components/category-label";

export interface DeckCardView {
  id: string;
  name: string;
  address: string | null;
  url: string | null;
  label: string | null;
  reason: string | null;
}

const BUTTONS: { value: Reaction; label: string; cls: string }[] = [
  { value: "like", label: "좋아요", cls: "react-like" },
  { value: "dislike", label: "싫어요", cls: "btn-secondary" },
  { value: "hold", label: "보류", cls: "btn-secondary" },
];

const REACTION_LABEL: Record<Reaction, string> = { like: "좋아요", dislike: "싫어요", hold: "보류" };

/**
 * 카드를 한 장씩 보여 주고 좋아요/싫어요/보류를 받는다. 반응은 바로 화면에 반영하고(낙관적) DB 함수(react_card)를
 * 브라우저에서 직접 불러 저장한다(서버를 거치면 요청이 한 줄로 서서 느리다). 권한은 DB 함수가 로그인한 사용자 기준으로 확인한다.
 * - 다른 카드의 저장은 동시에 보내고, 같은 카드를 바꿔 누르면 누른 순서대로 한 줄로 보낸다(순서가 뒤바뀌지 않게).
 * - 저장이 모두 끝나고 모든 카드에 반응했으면 화면을 새로 읽어 좋아요 수를 보여 준다.
 * 안 누른 카드를 먼저, 보류한 카드는 마지막에 다시 보여 준다.
 */
export function CardDeck({ cards, initial, kind }: { cards: DeckCardView[]; initial: Record<string, Reaction>; kind: ItemKind }) {
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);
  const [reactions, setReactions] = useState<Record<string, Reaction>>(initial);
  const [error, setError] = useState("");
  const [reviewing, setReviewing] = useState(false);
  const latest = useRef<Record<string, Reaction>>(initial); // 화면의 최신 반응(저장 대기 중인 것 포함)
  const saved = useRef<Record<string, Reaction>>({ ...initial }); // DB 에 저장된 것이 확인된 반응
  const lines = useRef(new Map<string, Promise<void>>()); // 카드별 저장 줄
  const versions = useRef(new Map<string, number>()); // 카드별 마지막 누른 번호
  const inflight = useRef(0);
  const failed = useRef(false); // 저장하지 못한 반응이 있었는지(마감·닫힘 때문일 수 있어 화면을 새로 읽는다)

  const unreacted = cards.filter((c) => !reactions[c.id]);
  const holds = cards.filter((c) => reactions[c.id] === "hold");
  const current = unreacted[0] ?? (reviewing ? holds[0] : undefined);
  const done = cards.length - unreacted.length;

  function show(next: Record<string, Reaction>) {
    latest.current = next;
    setReactions(next);
  }

  function react(card: DeckCardView, value: Reaction) {
    setError("");
    const mine = (versions.current.get(card.id) ?? 0) + 1;
    versions.current.set(card.id, mine);
    show({ ...latest.current, [card.id]: value });
    inflight.current += 1;

    const save = async () => {
      let message = "";
      try {
        const { error: err } = await supabase.rpc("react_card", { p_card_id: card.id, p_reaction: value });
        if (err) message = reactErrorMessage(err);
      } catch {
        message = reactErrorMessage({});
      }
      if (!message) {
        saved.current = { ...saved.current, [card.id]: value };
        return;
      }
      // 더 새로 누른 반응이 있으면 그쪽 결과가 화면을 정한다. 없을 때만 저장된 반응으로 되돌린다.
      if (versions.current.get(card.id) === mine) {
        const next = { ...latest.current };
        const before = saved.current[card.id];
        if (before) next[card.id] = before;
        else delete next[card.id];
        show(next);
      }
      failed.current = true;
      setError(message);
    };

    const job = (lines.current.get(card.id) ?? Promise.resolve()).then(save).finally(() => {
      inflight.current -= 1;
      // 저장이 모두 끝났고 모든 카드에 반응했으면 서버 화면을 새로 읽어 좋아요 수와 정하기 버튼을 보여 준다.
      if (inflight.current === 0 && (failed.current || cards.every((c) => latest.current[c.id]))) {
        failed.current = false;
        router.refresh();
      }
    });
    lines.current.set(card.id, job);
  }

  return (
    <div className="flex w-full flex-col gap-3">
      <p className="text-xs tabular-nums text-ink-muted" aria-live="polite">
        내 반응 {done}/{cards.length}장
      </p>
      {current ? (
        <div className="flex flex-col gap-2 rounded-xl border border-border-strong bg-surface-elevated p-4">
          <p className="text-xs tabular-nums text-ink-muted">{reviewing && reactions[current.id] === "hold" ? "보류했던 카드" : `${done + 1}번째 카드`}</p>
          <p className="text-[1.0625rem] font-bold tracking-tight text-ink-primary">{current.name}</p>
          <div className="flex flex-wrap items-center gap-1.5 text-[0.8125rem] text-ink-muted">
            <CategoryLabel label={current.label} />
            {current.address && <span>{current.address}</span>}
          </div>
          {current.url && (
            <a href={current.url} target="_blank" rel="noopener noreferrer" className="link-tap self-start text-xs text-ink-muted underline underline-offset-3 hover:text-ink-primary">
              카카오맵에서 보기
            </a>
          )}
          <div className="mt-1 grid grid-cols-3 gap-2">
            {BUTTONS.map((b) => (
              <button
                key={b.value}
                type="button"
                onClick={() => react(current, b.value)}
                className={`min-h-[44px] rounded-lg border px-3 py-2 text-[0.8125rem] font-semibold active:scale-[0.98] ${b.cls}`}
              >
                {b.label}
              </button>
            ))}
          </div>
          {/* 행사 카드는 카카오 장소가 아니라 링크가 없고 정보도 카카오가 준 것이 아니다. */}
          <p className="mt-0.5 text-xs text-ink-muted">{cardNoticeFor(kind, Boolean(current.url))}</p>
        </div>
      ) : (
        <div className="rounded-xl border border-border-subtle bg-surface-subtle px-4 py-3 text-sm text-ink-primary">
          <p className="font-medium">모든 카드에 반응했어요.</p>
          {holds.length > 0 && (
            <button type="button" onClick={() => setReviewing(true)} className="link-tap text-xs text-ink-muted underline underline-offset-3 hover:text-ink-primary">
              보류한 {holds.length}장 다시 보기
            </button>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="rounded-lg bg-danger-bg px-3 py-2 text-sm text-danger">
          {error}
        </p>
      )}
      <details className="text-xs text-ink-muted">
        <summary className="flex min-h-[44px] cursor-pointer items-center font-medium hover:text-ink-primary">내 반응 보기</summary>
        <ul className="mt-1 flex flex-col gap-1">
          {cards.map((c) => (
            <li key={c.id}>
              {c.name} · {reactions[c.id] ? REACTION_LABEL[reactions[c.id]] : "아직"}
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}
