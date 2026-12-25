// 기상청 단기·중기예보(공공데이터포털). 서울시 24시간 예보보다 먼 날짜의 날씨를 채운다. 서버에서만 쓴다.
// 주소·발표 시각·필드 이름은 공공데이터포털 15084084(단기)·15059468(중기) 안내를 따른다. 격자 상수와 코드값은
// 활용가이드 첨부가 아니라 공개 구현들로 확인했다. 실제 응답으로는 아직 확인하지 못했다.
// 인증키(KMA_API_KEY)가 없으면 아무것도 부르지 않는다. 가짜 값을 만들지 않는다.
import type { SlotWeather } from "./forecast.ts";

const HOST = "https://apis.data.go.kr/1360000";
const MID_LAND_REG = "11B00000"; // 서울·인천·경기
const MID_TEMP_REG = "11B10101"; // 서울
const PTY: Record<string, string> = { "1": "비", "2": "비/눈", "3": "눈", "4": "소나기" };
const TIMEOUT_MS = 4000;
/** 단기예보를 불러 보는 가장 먼 날(오늘부터). */
const SHORT_MAX_DAYS = 4;
/** 발표 직후에는 자료가 없을 수 있어(공개 지연 시간은 안내에 없다) 이만큼 지난 발표만 쓴다. */
const RELEASE_MARGIN_MS = 30 * 60_000;

export interface KmaWeather extends SlotWeather {
  /** 중기예보처럼 거친 값이면 true. 야외 장소를 빼지 않고 점수만 낮춘다. */
  soft: boolean;
}

/** 위경도 → 단기예보 5km 격자(Lambert 정각원추도법). */
export function toGrid(lat: number, lng: number): { nx: number; ny: number } {
  const RE = 6371.00877 / 5.0;
  const rad = Math.PI / 180;
  const slat1 = 30 * rad;
  const slat2 = 60 * rad;
  const olon = 126 * rad;
  const olat = 38 * rad;
  const tanq = (x: number) => Math.tan(Math.PI * 0.25 + x * 0.5);
  const sn = Math.log(Math.cos(slat1) / Math.cos(slat2)) / Math.log(tanq(slat2) / tanq(slat1));
  const sf = (tanq(slat1) ** sn * Math.cos(slat1)) / sn;
  const ro = (RE * sf) / tanq(olat) ** sn;
  const ra = (RE * sf) / tanq(lat * rad) ** sn;
  let theta = lng * rad - olon;
  if (theta > Math.PI) theta -= 2 * Math.PI;
  if (theta < -Math.PI) theta += 2 * Math.PI;
  theta *= sn;
  return { nx: Math.floor(ra * Math.sin(theta) + 43 + 0.5), ny: Math.floor(ro - ra * Math.cos(theta) + 136 + 0.5) };
}

/** KST 로 본 "yyyymmdd" 와 시. */
function kst(ms: number): { ymd: string; hour: number } {
  const iso = new Date(ms + 9 * 3_600_000).toISOString();
  return { ymd: iso.slice(0, 10).replaceAll("-", ""), hour: Number(iso.slice(11, 13)) };
}

/** 단기예보의 가장 최근 발표(02·05·…·23시). */
export function shortBaseTime(now: Date): { base_date: string; base_time: string } {
  const at = kst(now.getTime() - RELEASE_MARGIN_MS);
  if (at.hour < 2) return { base_date: kst(now.getTime() - RELEASE_MARGIN_MS - 86_400_000).ymd, base_time: "2300" };
  const hour = at.hour - ((at.hour - 2) % 3);
  return { base_date: at.ymd, base_time: `${String(hour).padStart(2, "0")}00` };
}

/** 중기예보의 가장 최근 18시 발표. 2026-11-26 부터 하루 한 번(18시)이고 최근 24시간 자료만 준다. */
export function midIssueTime(now: Date): string {
  const at = now.getTime() - RELEASE_MARGIN_MS;
  const { ymd, hour } = kst(at);
  return `${hour >= 18 ? ymd : kst(at - 86_400_000).ymd}1800`;
}

/** 공공데이터포털 응답의 항목 목록. 정상이 아니면 빈 목록. */
export function kmaItems(json: unknown): Record<string, unknown>[] {
  const res = (json as { response?: { header?: { resultCode?: unknown }; body?: { items?: { item?: unknown } } } } | null)?.response;
  if (res?.header?.resultCode !== "00") return [];
  const item = res.body?.items?.item;
  return Array.isArray(item) ? (item as Record<string, unknown>[]) : [];
}

/** 일정 시각 전체의 기온·강수형태가 있을 때만 값을 낸다. */
export function parseShort(items: Record<string, unknown>[], date: string, hours: number[]): KmaWeather | null {
  if (hours.length === 0) return null;
  const ymd = date.replaceAll("-", "");
  const value = (category: string, hour: number) =>
    items.find((i) => i.category === category && i.fcstDate === ymd && i.fcstTime === `${String(hour).padStart(2, "0")}00`)?.fcstValue;
  const temps: number[] = [];
  let rain = "없음";
  for (const hour of hours) {
    // 먼 날은 3시간 간격일 수 있어, 앞 2시간 안의 가장 가까운 값을 쓴다.
    const slot = [hour, hour - 1, hour - 2].find((h) => h >= 0 && value("TMP", h) !== undefined && value("PTY", h) !== undefined);
    if (slot === undefined) return null;
    const tmp = Number(value("TMP", slot));
    const pty = value("PTY", slot);
    if (!Number.isFinite(tmp)) return null;
    temps.push(tmp);
    if (rain === "없음") rain = PTY[String(pty)] ?? "없음";
  }
  return { temp: temps.reduce((a, b) => a + b, 0) / temps.length, precpt_type: rain, soft: false };
}

/** 중기예보에서 일정 날짜의 값. 발표일로부터 4~10일 뒤만 있다. */
export function parseMid(land: Record<string, unknown>[], temps: Record<string, unknown>[], issued: string, date: string, hours: number[]): KmaWeather | null {
  const issuedDay = Date.parse(`${issued.slice(0, 4)}-${issued.slice(4, 6)}-${issued.slice(6, 8)}`);
  const offset = Math.round((Date.parse(date) - issuedDay) / 86_400_000);
  const l = land[0];
  const t = temps[0];
  if (!l || !t || !(offset >= 4 && offset <= 10)) return null;
  // 4~7일은 오전·오후가 따로, 8일부터는 하루 한 값이다.
  const halves = offset <= 7 ? [...new Set(hours.map((h) => (h < 12 ? "Am" : "Pm")))] : [""];
  const sky = halves.map((h) => l[`wf${offset}${h}`]).filter((v): v is string => typeof v === "string" && v !== "");
  if (sky.length === 0) return null;
  const min = Number(t[`taMin${offset}`] ?? NaN);
  const max = Number(t[`taMax${offset}`] ?? NaN);
  const word = sky.find((s) => /비|눈|소나기/.test(s));
  return {
    temp: Number.isFinite(min) && Number.isFinite(max) ? (min + max) / 2 : null,
    precpt_type: !word ? "없음" : /비\/눈/.test(word) ? "비/눈" : /눈/.test(word) ? "눈" : "비",
    soft: true,
  };
}

type Fetcher = (url: string) => Promise<unknown>;

const fetchJson: Fetcher = async (url) => {
  const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
};

/**
 * 장소별 예보. 4일 뒤까지는 단기예보를 격자마다 한 번 부르고 거기 없으면 중기예보(서울 한 값)를 쓴다.
 * 5일 뒤부터는 중기예보만 부른다(단기에 없는 날짜를 격자마다 부르지 않는다).
 * 키가 없거나 실패하면 빈 Map 이다. 오류 문구에는 주소(키 포함)를 남기지 않는다.
 */
export async function kmaWeather(
  places: { id: number; lat: number; lng: number }[],
  date: string,
  hours: number[],
  { key = process.env.KMA_API_KEY, now = new Date(), get = fetchJson }: { key?: string; now?: Date; get?: Fetcher } = {},
): Promise<Map<number, KmaWeather>> {
  const out = new Map<number, KmaWeather>();
  if (!key || places.length === 0) return out;
  let failures = 0;
  const codes = new Set<string>();
  const call = async (path: string, params: Record<string, string>) => {
    // 공공데이터포털 키는 인코딩본과 디코딩본이 있다. 이미 인코딩됐으면 그대로 붙인다.
    const serviceKey = key.includes("%") ? key : encodeURIComponent(key);
    try {
      const json = await get(`${HOST}/${path}?serviceKey=${serviceKey}&${new URLSearchParams({ dataType: "JSON", pageNo: "1", ...params })}`);
      // 00 정상, 03 자료 없음. 그 밖(키 오류·한도 초과 등)은 HTTP 200 이어도 실패다. 주소에는 키가 있어 코드만 남긴다.
      const code = String((json as { response?: { header?: { resultCode?: unknown } } } | null)?.response?.header?.resultCode ?? "none").slice(0, 8);
      if (code !== "00" && code !== "03") {
        failures++;
        codes.add(code);
      }
      return kmaItems(json);
    } catch {
      failures++;
      return [];
    }
  };

  const grids = new Map<string, { nx: number; ny: number; ids: number[] }>();
  for (const p of places) {
    const g = toGrid(p.lat, p.lng);
    const k = `${g.nx},${g.ny}`;
    if (!grids.has(k)) grids.set(k, { ...g, ids: [] });
    grids.get(k)!.ids.push(p.id);
  }
  const base = shortBaseTime(now);
  const daysAhead = Math.round((Date.parse(date) - Date.parse(new Date(now.getTime() + 9 * 3_600_000).toISOString().slice(0, 10))) / 86_400_000);
  const queue = daysAhead > SHORT_MAX_DAYS ? [] : [...grids.values()];
  await Promise.all(
    Array.from({ length: 6 }, async () => {
      for (let g = queue.pop(); g; g = queue.pop()) {
        if (failures >= 3) return; // 계속 실패하면 추천을 붙잡지 않는다
        const items = await call("VilageFcstInfoService_2.0/getVilageFcst", { ...base, numOfRows: "1200", nx: String(g.nx), ny: String(g.ny) });
        const w = parseShort(items, date, hours);
        if (w) for (const id of g.ids) out.set(id, w);
      }
    }),
  );

  if (out.size === 0 && failures < 3) {
    const tmFc = midIssueTime(now);
    const [land, temps] = await Promise.all([
      call("MidFcstInfoService/getMidLandFcst", { regId: MID_LAND_REG, tmFc, numOfRows: "10" }),
      call("MidFcstInfoService/getMidTa", { regId: MID_TEMP_REG, tmFc, numOfRows: "10" }),
    ]);
    const w = parseMid(land, temps, tmFc, date, hours);
    if (w) for (const p of places) out.set(p.id, w);
  }
  if (failures > 0) console.error(`기상청 예보 호출 ${failures}건 실패${codes.size ? ` (결과 코드 ${[...codes].join(", ")})` : ""}`);
  return out;
}
