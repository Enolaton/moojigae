// 요청 화면이 "바뀐 것이 있는지"만 가볍게 확인하는 요약 문자열. 바뀌었을 때만 화면 전체를 서버에서 다시 그린다
// (Vercel 서버 CPU 를 아낀다). 모임원이 RLS 로 읽을 수 있는 행만 쓴다.

type Row = Record<string, unknown>;

export interface LiveRows {
  requests: Row[];
  participants: Row[];
  recommendations: Row[];
  votes: Row[];
  items: Row[];
  voters: Row[];
}

/** 행 순서는 달라져도 되므로 정렬해 비교한다. 마감이 지난 것은 DB 변화가 없어도 화면이 달라져서 함께 넣는다. */
export function liveSignature(rows: LiveRows, now: number = Date.now()): string {
  const part = (list: Row[]) => list.map((r) => JSON.stringify(r)).sort().join(";");
  const overdue = rows.items.filter((i) => i.status === "reacting" && typeof i.deadline_at === "string" && Date.parse(i.deadline_at) <= now).length;
  return [rows.requests, rows.participants, rows.recommendations, rows.votes, rows.items, rows.voters].map(part).concat(String(overdue)).join("|");
}

/**
 * 읽은 결과로 서버에서 다시 그릴지 정한다. 요약을 못 만들었거나(null) 직전 값과 다르면 다시 그린다.
 * 첫 확인은 직전 값이 없어 늘 다시 그린다. 화면을 그린 뒤에 읽은 값을 기준으로 삼으면 그 사이의 변화를 놓친다.
 */
export const shouldRefresh = (previous: string | null, current: string | null): boolean => current === null || current !== previous;
