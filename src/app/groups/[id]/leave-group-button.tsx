"use client";

import { useActionState, useId, useLayoutEffect, useRef, useState } from "react";
import { PendingButton } from "@/components/pending-button";
import { leaveGroup, type LeaveGroupState } from "../actions";

/**
 * 그룹 나가기 확인 창.
 * 네이티브 <dialog>를 showModal()로 열어 포커스 이동·트랩과 Esc 닫기를 지원하고,
 * 닫힐 때 원래 버튼으로 포커스를 돌려준다. 처리 중에는 닫기와 중복 제출을 막는다.
 */
export function LeaveGroupButton({
  groupId,
  groupName,
  isOwner,
  isLastMember,
}: {
  groupId: string;
  groupName: string;
  isOwner: boolean;
  isLastMember: boolean;
}) {
  const [state, action, pending] = useActionState<LeaveGroupState, FormData>(
    leaveGroup.bind(null, groupId),
    {},
  );
  const [submittedInSession, setSubmittedInSession] = useState(false);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const hidingRef = useRef(false);

  const titleId = useId();
  const descId = useId();

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    return () => {
      // Activity로 화면이 숨겨질 때 열려 있던 확인 창을 닫아 두고 포커스 복원은 건너뛴다.
      hidingRef.current = true;
      if (dialog?.open) dialog.close();
      hidingRef.current = false;
    };
  }, []);

  function openDialog() {
    setSubmittedInSession(false);
    const dialog = dialogRef.current;
    if (!dialog || dialog.open) return;
    dialog.showModal();
    cancelRef.current?.focus();
  }

  function closeDialog() {
    if (pending) return;
    dialogRef.current?.close();
  }

  const consequences = isLastMember
    ? ["마지막 멤버라서 그룹과 일정이 모두 사라져요."]
    : [
        "확정되지 않은 일정의 내 조건과 참여가 지워져요.",
        ...(isOwner ? ["그룹장은 가장 오래된 다른 멤버에게 넘어가요."] : []),
      ];

  const errorMessage = submittedInSession ? state.error : undefined;

  return (
    <div className="w-full text-left">
      <button
        ref={triggerRef}
        type="button"
        onClick={openDialog}
        className="link-tap rounded-md text-sm text-ink-muted underline underline-offset-3 transition-colors hover:text-ink-primary"
      >
        그룹 나가기
      </button>

      <dialog
        ref={dialogRef}
        aria-labelledby={titleId}
        aria-describedby={descId}
        onCancel={(e) => {
          if (pending) e.preventDefault();
        }}
        onClose={() => {
          if (!hidingRef.current) triggerRef.current?.focus();
        }}
        onClick={(e) => {
          if (e.target === dialogRef.current && !pending) {
            dialogRef.current.close();
          }
        }}
        className="m-auto w-[calc(100%-2rem)] max-w-sm rounded-xl border border-border-strong bg-surface p-5 text-left text-ink-primary shadow-lg backdrop:bg-black/50"
      >
        <h2 id={titleId} className="text-base font-bold text-ink-primary">
          그룹에서 나갈까요?
        </h2>
        <div id={descId} className="mt-2 space-y-2 text-sm leading-relaxed text-ink-secondary">
          <p className="break-words">
            ‘{groupName}’ 그룹에서 나가면 되돌릴 수 없어요.
          </p>
          <ul className="list-disc space-y-1 pl-5">
            {consequences.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>

        <form
          action={action}
          onSubmit={(e) => {
            if (pending) {
              e.preventDefault();
              return;
            }
            setSubmittedInSession(true);
          }}
          className="mt-5 flex flex-col gap-3"
        >
          {errorMessage && (
            <p role="alert" className="rounded-lg bg-danger-bg px-3 py-2 text-sm font-medium text-danger">
              {errorMessage}
            </p>
          )}
          <div className="flex gap-2">
            <button
              ref={cancelRef}
              type="button"
              disabled={pending}
              onClick={closeDialog}
              className="btn-secondary min-h-[44px] flex-1 rounded-lg px-4 py-2.5 text-sm font-semibold disabled:opacity-60"
            >
              취소
            </button>
            <PendingButton
              pendingText="나가는 중…"
              className="min-h-[44px] flex-1 rounded-lg border border-danger bg-surface px-4 py-2.5 text-sm font-semibold text-danger hover:bg-danger-bg"
            >
              나가기
            </PendingButton>
          </div>
        </form>
      </dialog>
    </div>
  );
}
