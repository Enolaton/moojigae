// 서울시 citydata 의 시간별 예보(fcst24, 앞으로 24시간)에서 일정 시각 구간의 날씨를 뽑는다. 순수 함수다.

/** snapshots.fcst24 한 칸. dt 는 KST 기준 "2026-12-25T14:00:00+09:00" 형식이다. */
export interface ForecastHour {
  dt: string | null;
  temp: number | null;
  precpt_type: string | null;
}

export interface SlotWeather {
  /** 구간 평균 기온. 기온이 하나도 없으면 null. */
  temp: number | null;
  /** 구간에 비·눈 예보가 한 시간이라도 있으면 그 종류, 없으면 "없음". */
  precpt_type: string;
}

/**
 * 일정 날짜의 시각 구간 전체가 예보에 들어 있을 때만 값을 낸다.
 * 한 시간이라도 빠지면 null 이다(일부만 보고 판단하지 않는다).
 */
export function forecastWeather(fcst: unknown, date: string, hours: number[]): SlotWeather | null {
  if (!Array.isArray(fcst) || hours.length === 0) return null;
  const list = fcst as (ForecastHour | null)[];
  const slot: ForecastHour[] = [];
  for (const hour of hours) {
    const prefix = `${date}T${String(hour).padStart(2, "0")}:`;
    const found = list.find((f) => typeof f?.dt === "string" && f.dt.startsWith(prefix));
    if (!found) return null;
    slot.push(found);
  }
  const temps = slot.flatMap((f) => (typeof f.temp === "number" ? [f.temp] : []));
  const rain = slot.find((f) => f.precpt_type && f.precpt_type !== "없음");
  return {
    temp: temps.length ? temps.reduce((a, b) => a + b, 0) / temps.length : null,
    precpt_type: rain?.precpt_type ?? "없음",
  };
}
