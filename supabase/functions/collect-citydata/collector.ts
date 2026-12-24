// 장소 목록을 돌며 citydata 를 호출하고 snapshots 행을 만든다.
// 네트워크·DB 접근은 deps 로 주입받는다 → Node 테스트에서 가짜로 바꿔 끼울 수 있다.

import { CityDataError, parseCityData, type SnapshotFields } from "./parse.ts";

export interface Place {
  id: number;
  area_cd: string;
}

export interface SnapshotRow extends SnapshotFields {
  place_id: number;
  collected_at: string;
  raw: null;
}

export interface CollectDeps {
  /** 장소 1곳의 응답 XML. 네트워크 오류는 throw. */
  fetchXml(areaCd: string): Promise<string>;
  /** 한 번에 저장. (place_id, collected_at) 중복은 무시해야 한다. */
  saveRows(rows: SnapshotRow[]): Promise<void>;
  now(): Date;
}

export interface CollectOptions {
  /** 동시 호출 수. 서울시 API 부담과 Edge Function 제한 시간을 함께 고려한 값. */
  concurrency?: number;
  /** 첫 시도 외 재시도 횟수. 네트워크 오류와 서울시 API 의 일시 오류에만 쓴다. */
  retries?: number;
  /** 이만큼 모이면 바로 저장한다. 함수가 중간에 끊겨도 앞에서 받은 것은 남는다. */
  batchSize?: number;
  /**
   * 새 호출을 시작하지 않는 시점(ms). Edge Function 은 150초에, 호출하는 pg_net 은 120초에 끊는다.
   * 진행 중인 호출(최대 15초)과 저장이 끝날 여유를 남긴다.
   */
  deadlineMs?: number;
}

export interface CollectResult {
  collectedAt: string;
  total: number;
  saved: number;
  failed: { area_cd: string; error: string }[];
}

/** 다시 부르면 나아질 수 있는 응답. 실측에서 BAD_FORMAT 과 ERROR-500 이 간헐적으로 섞여 왔다. */
const TRANSIENT = /^(EMPTY|BAD_XML|BAD_FORMAT|ERROR-[56]\d\d)$/;

export async function collect(
  places: Place[],
  deps: CollectDeps,
  { concurrency = 5, retries = 1, batchSize = 20, deadlineMs = 100_000 }: CollectOptions = {},
): Promise<CollectResult> {
  // 한 회차의 모든 행이 같은 시각을 쓴다. unique(place_id, collected_at) 덕에 같은 회차를 다시 실행해도 중복되지 않는다.
  const started = deps.now();
  const collectedAt = started.toISOString();
  const timeUp = () => deps.now().getTime() - started.getTime() >= deadlineMs;
  let pending: SnapshotRow[] = [];
  let saved = 0;
  let saveError: unknown;
  const failed: CollectResult["failed"] = [];

  async function flush(): Promise<void> {
    if (pending.length === 0) return;
    const batch = pending;
    pending = [];
    try {
      await deps.saveRows(batch);
      saved += batch.length;
    } catch (e) {
      // 한 묶음이 실패해도 나머지는 계속 받고, 끝에서 알린다.
      saveError ??= e;
    }
  }

  // 실패한 곳은 바로 다시 부르지 않고 맨 뒤로 보낸다. 실측에서 실패가 회차 앞쪽 장소에 몰려, 곧바로 부르면 같은 상황을 만난다.
  interface Job {
    place: Place;
    attempt: number;
    lastError?: unknown;
  }
  const queue: Job[] = places.map((place) => ({ place, attempt: 0 }));
  const fail = (job: Job) =>
    failed.push({
      area_cd: job.place.area_cd,
      error: message(job.lastError ?? new Error("TIME_LIMIT: 시간 제한으로 호출하지 못했습니다.")),
    });

  async function run(job: Job): Promise<void> {
    const { place } = job;
    try {
      const parsed = parseCityData(await deps.fetchXml(place.area_cd));
      // 샘플 키는 어떤 요청에도 POI009 를 돌려준다. 다른 장소의 데이터가 섞여 들어가지 않게 막는다.
      if (parsed.areaCd !== place.area_cd) {
        throw new CityDataError("AREA_MISMATCH", `요청 ${place.area_cd} ≠ 응답 ${parsed.areaCd}`);
      }
      pending.push({ place_id: place.id, collected_at: collectedAt, ...parsed.snapshot, raw: null });
      if (pending.length >= batchSize) await flush();
    } catch (e) {
      const next = { place, attempt: job.attempt + 1, lastError: e };
      // 형식은 맞는데 없는 장소·다른 장소인 경우는 다시 불러도 같다.
      const transient = !(e instanceof CityDataError) || TRANSIENT.test(e.code);
      if (transient && next.attempt <= retries) queue.push(next);
      else fail(next);
    }
  }

  const workers = Array.from({ length: Math.max(1, Math.min(concurrency, queue.length)) }, async () => {
    for (let job = queue.shift(); job; job = queue.shift()) {
      if (timeUp()) fail(job);
      else await run(job);
    }
  });
  await Promise.all(workers);
  await flush();

  if (saveError !== undefined) throw saveError;
  return { collectedAt, total: places.length, saved, failed };
}

/** 서울시 API 오류 문구에는 인증키가 든 요청 주소가 섞여 올 수 있어 가린다. */
export function redactKey(text: string): string {
  return text.replace(/(openapi\.seoul\.go\.kr(?::\d+)?\/)[^/\s"']+/g, "$1***");
}

function message(e: unknown): string {
  return redactKey(e instanceof Error ? e.message : String(e));
}
