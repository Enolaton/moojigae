import assert from "node:assert/strict";
import { test } from "node:test";
import { airForecast, airItems, parseDailyAir, parseSeoulGrade, parseWeeklyAir } from "./air-forecast.ts";

const ok = (items: unknown[]) => ({ response: { header: { resultCode: "00" }, body: { items } } });

test("서울 등급 파싱: 쉼표와 콜론 사이 공백이 달라도 서울만 정확히 꺼낸다", () => {
  assert.equal(parseSeoulGrade("서울 : 좋음,제주 : 보통,경기북부 : 나쁨"), "좋음");
  assert.equal(parseSeoulGrade("인천 : 낮음, 서울 : 높음, 경기남부 : 낮음"), "높음");
  assert.equal(parseSeoulGrade("부산 : 좋음, 제주 : 보통"), null);
  assert.equal(parseSeoulGrade(null), null);
});

test("응답이 정상이 아니면 빈 목록", () => {
  assert.deepEqual(airItems({ response: { header: { resultCode: "03" }, body: { items: [] } } }), []);
  assert.deepEqual(airItems({ response: { header: { resultCode: "00" }, body: { items: null } } }), []);
  assert.deepEqual(airItems(null), []);
});

test("예보통보: 날짜별 최신 발표를 고르고 PM10·PM25 중 더 나쁜 등급을 낸다", () => {
  const items = [
    { informCode: "PM10", informData: "2026-12-28", dataTime: "2026-12-27 05시 발표", informGrade: "서울 : 나쁨,제주 : 좋음" },
    { informCode: "PM10", informData: "2026-12-28", dataTime: "2026-12-27 17시 발표", informGrade: "서울 : 보통,제주 : 좋음" },
    { informCode: "PM25", informData: "2026-12-28", dataTime: "2026-12-27 17시 발표", informGrade: "서울 : 나쁨,제주 : 좋음" },
    { informCode: "O3", informData: "2026-12-28", dataTime: "2026-12-27 17시 발표", informGrade: "서울 : 매우나쁨" },
  ];
  assert.deepEqual(parseDailyAir(items, "2026-12-28"), { grade: "나쁨", soft: false, source: "daily" });
  assert.equal(parseDailyAir(items, "2026-12-30"), null);

  // 한 자리 시각(5시)과 두 자리 시각(17시) 비교도 숫자로 처리한다.
  const mixed = [
    { informCode: "PM10", informData: "2026-12-28", dataTime: "2026-12-27 5시 발표", informGrade: "서울 : 매우나쁨" },
    { informCode: "PM10", informData: "2026-12-28", dataTime: "2026-12-27 17시 발표", informGrade: "서울 : 좋음" },
  ];
  assert.deepEqual(parseDailyAir(mixed, "2026-12-28"), { grade: "좋음", soft: false, source: "daily" });
});

test("주간예보: 4개 날짜 슬롯에서 해당 날짜의 서울 등급(낮음/높음)을 꺼내고 soft=true 다", () => {
  const items = [
    {
      presnatnDt: "2026-12-27",
      frcstOneDt: "2026-12-30",
      frcstOneCn: "서울 : 낮음, 인천 : 낮음",
      frcstTwoDt: "2026-12-31",
      frcstTwoCn: "서울 : 높음, 인천 : 높음",
      frcstThreeDt: "2027-01-01",
      frcstThreeCn: "서울 : 낮음, 인천 : 낮음",
      frcstFourDt: "2027-01-02",
      frcstFourCn: "서울 : 높음, 인천 : 낮음",
    },
  ];
  assert.deepEqual(parseWeeklyAir(items, "2026-12-30"), { grade: "낮음", soft: true, source: "weekly" });
  assert.deepEqual(parseWeeklyAir(items, "2026-12-31"), { grade: "높음", soft: true, source: "weekly" });
  assert.deepEqual(parseWeeklyAir(items, "2027-01-02"), { grade: "높음", soft: true, source: "weekly" });
  assert.equal(parseWeeklyAir(items, "2027-01-03"), null);
});

test("키가 없거나 오늘·7일 뒤 이후면 아무것도 부르지 않는다", async () => {
  let calls = 0;
  const now = new Date("2026-12-27T18:00:00+09:00");
  const get = async () => (calls++, ok([]));
  assert.equal(await airForecast("2026-12-28", { key: "", now, get }), null);
  assert.equal(await airForecast("2026-12-27", { key: "k", now, get }), null);
  assert.equal(await airForecast("2027-01-04", { key: "k", now, get }), null);
  assert.equal(calls, 0);
});

test("당일 발표 전이면 전날 searchDate 를 조회한다(예보통보·주간예보 모두)", async () => {
  const seen: string[] = [];
  const now = new Date("2026-12-27T04:00:00+09:00");

  const daily = await airForecast("2026-12-28", {
    key: "k",
    now,
    get: async (u) => {
      seen.push(u);
      if (u.includes("searchDate=2026-12-27")) return ok([]);
      return ok([
        { informCode: "PM10", informData: "2026-12-28", dataTime: "2026-12-26 23시 발표", informGrade: "서울 : 보통" },
        { informCode: "PM25", informData: "2026-12-28", dataTime: "2026-12-26 23시 발표", informGrade: "서울 : 매우나쁨" },
      ]);
    },
  });
  assert.deepEqual(daily, { grade: "매우나쁨", soft: false, source: "daily" });
  assert.ok(seen.some((u) => u.includes("searchDate=2026-12-27")));
  assert.ok(seen.some((u) => u.includes("searchDate=2026-12-26")));

  const weekUrls: string[] = [];
  const weekly = await airForecast("2026-12-30", {
    key: "k",
    now,
    get: async (u) => {
      weekUrls.push(u);
      if (u.includes("searchDate=2026-12-27")) return ok([]);
      return ok([{ presnatnDt: "2026-12-26", frcstTwoDt: "2026-12-30", frcstTwoCn: "서울 : 높음, 인천 : 낮음" }]);
    },
  });
  assert.deepEqual(weekly, { grade: "높음", soft: true, source: "weekly" });
  assert.ok(weekUrls.some((u) => u.includes("getMinuDustWeekFrcstDspth") && u.includes("searchDate=2026-12-26")));
});

test("모레 일정이 당일 17시 발표 전이라 예보통보에 없으면 전날 주간예보로 채운다", async () => {
  const now = new Date("2026-12-27T12:00:00+09:00");
  const out = await airForecast("2026-12-29", {
    key: "k",
    now,
    get: async (u) => {
      if (u.includes("getMinuDustFrcstDspth")) {
        return ok([{ informCode: "PM10", informData: "2026-12-28", dataTime: "2026-12-27 11시 발표", informGrade: "서울 : 좋음" }]);
      }
      if (u.includes("searchDate=2026-12-26")) {
        return ok([{ presnatnDt: "2026-12-26", frcstOneDt: "2026-12-29", frcstOneCn: "서울 : 높음" }]);
      }
      return ok([]);
    },
  });
  assert.deepEqual(out, { grade: "높음", soft: true, source: "weekly" });
});

test("오류 코드나 네트워크 실패는 일찍 멈추고 키·주소 없이 결과 코드만 남긴다", async (t) => {
  const logs: string[] = [];
  t.mock.method(console, "error", (m: string) => logs.push(m));
  const now = new Date("2026-12-27T18:00:00+09:00");

  const res = await airForecast("2026-12-28", {
    key: "secret-air-key",
    now,
    get: async () => ({ response: { header: { resultCode: "30" } } }),
  });
  assert.equal(res, null);
  assert.equal(logs.length, 1);
  assert.match(logs[0], /결과 코드 30/);
  assert.doesNotMatch(logs[0], /secret-air-key/);
  assert.doesNotMatch(logs[0], /apis\.data\.go\.kr/);
});
