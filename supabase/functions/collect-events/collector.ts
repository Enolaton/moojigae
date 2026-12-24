// 서울시 문화행사 정보를 페이지 단위로 받아 아직 끝나지 않은 행사만 events 에 저장한다.
// 네트워크·DB 접근은 deps 로 주입받는다 → Node 테스트에서 가짜로 바꿔 끼울 수 있다.

import { nearestArea, type PlaceGeo, type SavedEvent } from "../_shared/events.ts";
import { toEventRow, type EventPage, type EventRow } from "./parse.ts";

export { distanceM, nearestArea } from "../_shared/events.ts";
export type { PlaceGeo, SavedEvent };

export interface CollectEventsDeps {
  /** 1부터 시작하는 [start, end] 범위의 행사. 네트워크·API 오류는 throw. */
  fetchPage(start: number, end: number): Promise<EventPage>;
  loadPlaces(): Promise<PlaceGeo[]>;
  /** (source, source_id) 가 같으면 갱신해야 한다. */
  saveRows(rows: SavedEvent[]): Promise<void>;
  /** 오늘(KST) 날짜 YYYY-MM-DD. 이보다 먼저 끝난 행사는 저장하지 않는다. */
  today(): string;
  /** 이번 수집 시각. 저장하는 행사의 last_seen_at 이 된다(원본에서 사라진 행사를 가려내는 데 쓴다). */
  now(): Date;
}

export interface CollectEventsOptions {
  pageSize?: number;
  concurrency?: number;
  retries?: number;
  /** 행사 좌표에서 이 거리 안에 있는 가장 가까운 주요 장소(121곳)에 연결한다. */
  maxDistanceM?: number;
}

export interface CollectEventsResult {
  apiTotal: number;
  fetched: number;
  ended: number;
  invalid: number;
  saved: number;
  linked: number;
  failedPages: { start: number; error: string }[];
}

export async function collectEvents(
  deps: CollectEventsDeps,
  { pageSize = 1000, concurrency = 3, retries = 1, maxDistanceM = 1500 }: CollectEventsOptions = {},
): Promise<CollectEventsResult> {
  const today = deps.today();
  const seenAt = deps.now().toISOString();
  const result: CollectEventsResult = { apiTotal: 0, fetched: 0, ended: 0, invalid: 0, saved: 0, linked: 0, failedPages: [] };
  const byId = new Map<string, EventRow>();

  async function page(start: number): Promise<EventPage | null> {
    let lastError: unknown;
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        return await deps.fetchPage(start, start + pageSize - 1);
      } catch (e) {
        lastError = e;
      }
    }
    result.failedPages.push({ start, error: lastError instanceof Error ? lastError.message : String(lastError) });
    return null;
  }

  function take(p: EventPage): void {
    for (const raw of p.rows) {
      result.fetched++;
      const row = toEventRow(raw);
      if (!row) result.invalid++;
      else if (row.end_date < today) result.ended++;
      else byId.set(row.source_id, row); // 같은 행사가 겹쳐 오면 마지막 것을 쓴다(한 번의 upsert 에 중복 키가 있으면 실패하므로)
    }
  }

  const first = await page(1);
  if (first) {
    result.apiTotal = first.total;
    take(first);
    const starts: number[] = [];
    for (let s = 1 + pageSize; s <= first.total; s += pageSize) starts.push(s);
    // 작업자는 만들어지는 즉시 대기열에서 꺼내기 시작하므로, 개수는 만들기 전에 정하고 항상 끝까지 기다린다.
    const workerCount = Math.min(concurrency, starts.length);
    const workers = Array.from({ length: workerCount }, async () => {
      for (let s = starts.shift(); s !== undefined; s = starts.shift()) {
        const p = await page(s);
        if (p) take(p);
      }
    });
    await Promise.all(workers);
  }

  // 첫 페이지를 못 받았거나 일부 페이지가 실패해도, 받은 만큼은 저장한다(upsert 라 다음 회차에 이어서 채워진다).
  if (byId.size > 0) {
    const places = (await deps.loadPlaces()).filter((p) => p.lat !== null && p.lng !== null);
    const rows: SavedEvent[] = [...byId.values()].map((r) => ({ ...r, area_cd: nearestArea(r, places, maxDistanceM), last_seen_at: seenAt }));
    result.linked = rows.filter((r) => r.area_cd !== null).length;
    await deps.saveRows(rows);
    result.saved = rows.length;
  }
  return result;
}
