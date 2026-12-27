// 한국환경공단 에어코리아 대기오염정보(공공데이터포털). 오늘이 아닌 날짜의 서울 미세먼지 예보를 채운다. 서버에서만 쓴다.
// 실제 응답 확인(2026-12-27): returnType=json, response.header.resultCode === "00", response.body.items(배열).
// 인증키는 기상청 예보와 같은 KMA_API_KEY 를 쓴다. 키가 없으면 아무것도 부르지 않고 가짜 값을 만들지 않는다.

const HOST = "https://apis.data.go.kr/B552584/ArpltnInforInqireSvc";
const TIMEOUT_MS = 4000;
/** 예보통보(오늘·내일·모레)를 먼저 조회하는 최대 일수. */
const DAILY_MAX_DAYS = 2;
/** 주간예보까지 닿을 수 있는 최대 일수(발표 전 전날 기준 포함). */
const WEEKLY_MAX_DAYS = 7;

export type AirSource = "daily" | "weekly" | "off";

export interface AirForecast {
  /** 서울 등급: 예보통보는 "좋음"|"보통"|"나쁨"|"매우나쁨", 주간예보는 "낮음"|"높음". */
  grade: string;
  /** 주간예보처럼 거친 값이면 true. 야외 장소를 빼지 않고 점수만 낮춘다. */
  soft: boolean;
  source: "daily" | "weekly";
}

const DAILY_RANK: Record<string, number> = { 좋음: 0, 보통: 1, 나쁨: 2, 매우나쁨: 3 };

/** 공공데이터포털 에어코리아 응답의 항목 목록. 정상이 아니면 빈 목록. */
export function airItems(json: unknown): Record<string, unknown>[] {
  const res = (json as { response?: { header?: { resultCode?: unknown }; body?: { items?: unknown } } } | null)?.response;
  if (res?.header?.resultCode !== "00") return [];
  const items = res.body?.items;
  return Array.isArray(items) ? (items as Record<string, unknown>[]) : [];
}

/** "서울 : 좋음, 제주 : 보통, ..." 문자열에서 서울 등급을 꺼낸다. */
export function parseSeoulGrade(text: unknown): string | null {
  if (typeof text !== "string") return null;
  for (const part of text.split(",")) {
    const idx = part.indexOf(":");
    if (idx === -1) continue;
    const region = part.slice(0, idx).trim();
    const grade = part.slice(idx + 1).trim();
    if (region === "서울" && grade) return grade;
  }
  return null;
}

/** "2026-12-27 17시 발표" → 비교용 시각(ms). 형식이 다르면 -1. */
function releaseMs(dataTime: unknown): number {
  if (typeof dataTime !== "string") return -1;
  const m = dataTime.match(/(\d{4})-(\d{2})-(\d{2})\s+(\d{1,2})시/);
  if (!m) return -1;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]));
}

function normalizeDailyGrade(raw: string): string | null {
  const compact = raw.replace(/\s+/g, "");
  return compact in DAILY_RANK ? compact : null;
}

/**
 * 대기질 예보통보(getMinuDustFrcstDspth)에서 해당 날짜의 서울 PM10·PM25 최신 발표를 골라 더 나쁜 등급을 낸다.
 * InformCode 를 지정해도 PM10·PM25 가 섞여 올 수 있으므로 informCode 로 거른다.
 */
export function parseDailyAir(items: Record<string, unknown>[], date: string): AirForecast | null {
  let worst: string | null = null;
  for (const code of ["PM10", "PM25"] as const) {
    let bestTime = -2;
    let grade: string | null = null;
    for (const item of items) {
      if (item.informCode !== code || item.informData !== date) continue;
      const g = parseSeoulGrade(item.informGrade);
      const norm = g ? normalizeDailyGrade(g) : null;
      if (!norm) continue;
      const t = releaseMs(item.dataTime);
      if (t >= bestTime) {
        bestTime = t;
        grade = norm;
      }
    }
    if (grade && (!worst || DAILY_RANK[grade] > DAILY_RANK[worst])) worst = grade;
  }
  return worst ? { grade: worst, soft: false, source: "daily" } : null;
}

const WEEK_SLOTS = [
  ["frcstOneDt", "frcstOneCn"],
  ["frcstTwoDt", "frcstTwoCn"],
  ["frcstThreeDt", "frcstThreeCn"],
  ["frcstFourDt", "frcstFourCn"],
] as const;

/**
 * 초미세먼지 주간예보(getMinuDustWeekFrcstDspth)에서 해당 날짜의 서울 등급("낮음"|"높음")을 꺼낸다.
 * 여러 건이면 가장 최근 발표(presnatnDt)를 쓴다.
 */
export function parseWeeklyAir(items: Record<string, unknown>[], date: string): AirForecast | null {
  let bestIssued = -2;
  let grade: string | null = null;
  for (const item of items) {
    const issued = typeof item.presnatnDt === "string" ? Date.parse(item.presnatnDt) : -1;
    const issuedVal = Number.isFinite(issued) ? issued : -1;
    if (issuedVal < bestIssued) continue;
    for (const [dtKey, cnKey] of WEEK_SLOTS) {
      if (item[dtKey] !== date) continue;
      const g = parseSeoulGrade(item[cnKey]);
      if (g === "낮음" || g === "높음") {
        bestIssued = issuedVal;
        grade = g;
      }
    }
  }
  return grade ? { grade, soft: true, source: "weekly" } : null;
}

function kstDate(ms: number): string {
  return new Date(ms + 9 * 3_600_000).toISOString().slice(0, 10);
}

type Fetcher = (url: string) => Promise<unknown>;

const fetchJson: Fetcher = async (url) => {
  const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
};

/**
 * 오늘이 아닌 일정 날짜의 서울 미세먼지 예보.
 * - 내일~모레: 예보통보(PM10·PM25) 조회. 당일 발표 전이면 전날 searchDate 를 조회하고, 모레가 아직 없으면 주간예보를 확인한다.
 * - 3~7일 뒤: 주간예보(PM25, 낮음/높음) 조회. 당일 발표 전이면 전날 searchDate 를 조회한다.
 * - 오늘이거나 7일 뒤 이후, 키 없음, 실패면 null. 로그에 키·주소는 남기지 않는다.
 */
export async function airForecast(
  date: string,
  { key = process.env.KMA_API_KEY, now = new Date(), get = fetchJson }: { key?: string; now?: Date; get?: Fetcher } = {},
): Promise<AirForecast | null> {
  if (!key) return null;
  const todayStr = kstDate(now.getTime());
  const daysAhead = Math.round((Date.parse(date) - Date.parse(todayStr)) / 86_400_000);
  if (!(daysAhead >= 1 && daysAhead <= WEEKLY_MAX_DAYS)) return null;

  const yesterdayStr = kstDate(now.getTime() - 86_400_000);
  let failures = 0;
  const codes = new Set<string>();

  const call = async (path: string, params: Record<string, string>) => {
    const serviceKey = key.includes("%") ? key : encodeURIComponent(key);
    try {
      const json = await get(
        `${HOST}/${path}?serviceKey=${serviceKey}&${new URLSearchParams({ returnType: "json", pageNo: "1", ...params })}`,
      );
      const code = String((json as { response?: { header?: { resultCode?: unknown } } } | null)?.response?.header?.resultCode ?? "none").slice(0, 8);
      if (code !== "00" && code !== "03") {
        failures++;
        codes.add(code);
      }
      return airItems(json);
    } catch {
      failures++;
      return [];
    }
  };

  const tryDaily = async (searchDate: string) => {
    const [pm10, pm25] = await Promise.all([
      call("getMinuDustFrcstDspth", { searchDate, InformCode: "PM10", numOfRows: "100" }),
      call("getMinuDustFrcstDspth", { searchDate, InformCode: "PM25", numOfRows: "100" }),
    ]);
    return parseDailyAir([...pm10, ...pm25], date);
  };

  const tryWeekly = async (searchDate: string) => {
    const items = await call("getMinuDustWeekFrcstDspth", { searchDate, numOfRows: "10" });
    return parseWeeklyAir(items, date);
  };

  let out: AirForecast | null = null;
  if (daysAhead <= DAILY_MAX_DAYS) {
    out = await tryDaily(todayStr);
    if (!out && failures < 3) out = await tryDaily(yesterdayStr);
    if (!out && daysAhead === DAILY_MAX_DAYS && failures < 3) {
      out = await tryWeekly(todayStr);
      if (!out && failures < 3) out = await tryWeekly(yesterdayStr);
    }
  } else {
    out = await tryWeekly(todayStr);
    if (!out && failures < 3) out = await tryWeekly(yesterdayStr);
  }

  if (failures > 0) console.error(`대기오염 예보 호출 ${failures}건 실패${codes.size ? ` (결과 코드 ${[...codes].join(", ")})` : ""}`);
  return out;
}
