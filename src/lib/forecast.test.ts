import assert from "node:assert/strict";
import { test } from "node:test";
import { forecastWeather } from "./forecast.ts";

const hour = (h: number, temp: number | null, precpt_type = "없음") => ({
  dt: `2026-12-25T${String(h).padStart(2, "0")}:00:00+09:00`,
  temp,
  precpt_type,
});

test("구간 전체가 예보에 있으면 평균 기온과 비·눈 여부를 낸다", () => {
  const fcst = [hour(13, 2), hour(14, 4), hour(15, 6)];
  assert.deepEqual(forecastWeather(fcst, "2026-12-25", [14, 15]), { temp: 5, precpt_type: "없음" });
  assert.deepEqual(forecastWeather([hour(14, null), hour(15, null, "눈")], "2026-12-25", [14, 15]), { temp: null, precpt_type: "눈" });
});

test("한 시간이라도 빠지거나 다른 날짜면 쓰지 않는다", () => {
  const fcst = [hour(14, 4)];
  assert.equal(forecastWeather(fcst, "2026-12-25", [14, 15]), null);
  assert.equal(forecastWeather(fcst, "2026-12-26", [14]), null);
  assert.equal(forecastWeather(null, "2026-12-25", [14]), null);
  assert.equal(forecastWeather(fcst, "2026-12-25", []), null);
});
