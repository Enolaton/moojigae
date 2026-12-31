"use client";

import { useActionState, useState } from "react";
import { confirmFirstPlaceAction, type ItemActionState } from "../actions";

interface Candidate {
  place_id: number;
  name: string;
}

/**
 * 요청을 만든 사람이 추천 3곳 중 첫 장소를 확정한다. 투표가 가장 많은 곳이 처음에 골라져 있다.
 * 확정한 뒤에도 담은 항목이 없으면 다시 바꿀 수 있다(그 뒤에는 마지막 항목부터 빼야 한다).
 */
export function FirstPlaceForm({
  groupId,
  requestId,
  candidates,
  defaultPlaceId,
  confirmedPlaceId,
}: {
  groupId: string;
  requestId: string;
  candidates: Candidate[];
  defaultPlaceId: number;
  /** 이미 확정된 첫 장소(있으면 그 곳을 바꾸는 폼이 된다) */
  confirmedPlaceId: number | null;
}) {
  const [placeId, setPlaceId] = useState(confirmedPlaceId ?? defaultPlaceId);
  const [state, action, pending] = useActionState<ItemActionState, FormData>(confirmFirstPlaceAction, {});
  const changing = confirmedPlaceId !== null;

  return (
    <form action={action} className="flex w-full flex-col gap-3">
      <input type="hidden" name="group_id" value={groupId} />
      <input type="hidden" name="request_id" value={requestId} />
      <input type="hidden" name="place_id" value={placeId} />
      <fieldset className="flex flex-col gap-1">
        <legend className="sr-only">첫 장소</legend>
        {candidates.map((c) => (
          <label key={c.place_id} className="flex items-center gap-2 text-sm">
            <input type="radio" name="place_preview" checked={placeId === c.place_id} onChange={() => setPlaceId(c.place_id)} />
            {c.name}
          </label>
        ))}
      </fieldset>
      {state.error && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {state.error}
        </p>
      )}
      <button
        type="submit"
        disabled={pending || (changing && placeId === confirmedPlaceId)}
        className="rounded-lg btn-primary px-4 py-3 font-semibold"
      >
        {pending ? "확정하는 중…" : changing ? "첫 장소 바꾸기" : "첫 장소 확정하기"}
      </button>
    </form>
  );
}
