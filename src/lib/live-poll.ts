// 요청 화면이 알림과 별개로 새로 읽는 간격. 실시간 알림이 오지 않는 계정이 있어 알림에만 기대지 않는다.

/** 추천 계산을 기다리는 간격(ms). 카드는 10~20초 뒤에 저장된다. */
export const COMPUTING_POLL_MS = 3_000;
/** 다른 사람의 입력·투표·반응을 기다리는 간격(ms). */
export const WAITING_POLL_MS = 15_000;

/**
 * 화면을 몇 ms마다 새로 읽을지. 기다릴 일이 없으면(확정되어 반응 중인 항목도 없으면) null.
 * - 추천 상태인데 추천 결과가 아직 없으면 계산 중이라 짧게.
 * - 조건을 받는 중·추천 완료·카드 반응 중이면 다른 사람의 진행을 기다리므로 15초.
 */
export function livePollMs(status: string, hasRecommendation: boolean, openItemStatus: string | null | undefined): number | null {
  if (status === "recommended" && !hasRecommendation) return COMPUTING_POLL_MS;
  if (status !== "confirmed" || openItemStatus === "reacting") return WAITING_POLL_MS;
  return null;
}
