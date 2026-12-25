// 추천 계산이 끝난 뒤 요청 상태를 어떻게 할지 정한다. 계산은 recommend-run.ts 가 한다.

export type RunOutcome = "places" | "empty" | "failed";

/**
 * keep    결과를 저장하고 '추천 완료'로 둔다.
 * reopen  '입력 중'으로 되돌린다(빈 결과면 저장도 한다). 조건을 고쳐 다시 받을 수 있게 한다.
 * discard 빈 결과를 버린다. 이미 보여 주던 추천과 투표를 지키기 위해서다.
 * stay    아무것도 바꾸지 않는다. 이전 추천이 그대로 보인다.
 */
export type RunStep = "keep" | "reopen" | "discard" | "stay";

/** hadPlaces: 가장 최근에 저장된 추천에 장소가 있는지. */
export function afterRun(outcome: RunOutcome, hadPlaces: boolean): RunStep {
  if (outcome === "places") return "keep";
  if (outcome === "empty") return hadPlaces ? "discard" : "reopen";
  return hadPlaces ? "stay" : "reopen";
}
