import { test } from "node:test";
import assert from "node:assert/strict";
import { kmaItems, kmaWeather, midIssueTime, parseMid, parseShort, shortBaseTime, toGrid } from "./kma.ts";

const ok = (item: unknown[]) => ({ response: { header: { resultCode: "00" }, body: { items: { item } } } });
const hour = (h: number, tmp: string, pty: string) => [
  { category: "TMP", fcstDate: "20261227", fcstTime: `${h}00`, fcstValue: tmp },
  { category: "PTY", fcstDate: "20261227", fcstTime: `${h}00`, fcstValue: pty },
];

test("격자 변환: 서울시청은 (60, 127)", () => {
  assert.deepEqual(toGrid(37.5665, 126.978), { nx: 60, ny: 127 });
});

test("발표 시각: 단기는 3시간마다, 중기는 18시 한 번(발표 30분 뒤부터)", () => {
  assert.deepEqual(shortBaseTime(new Date("2026-12-25T05:29:00+09:00")), { base_date: "20261225", base_time: "0200" });
  assert.deepEqual(shortBaseTime(new Date("2026-12-25T05:30:00+09:00")), { base_date: "20261225", base_time: "0500" });
  assert.deepEqual(shortBaseTime(new Date("2026-12-25T01:00:00+09:00")), { base_date: "20261224", base_time: "2300" });
  assert.equal(midIssueTime(new Date("2026-12-25T12:00:00+09:00")), "202612241800");
  assert.equal(midIssueTime(new Date("2026-12-25T18:30:00+09:00")), "202612251800");
});

test("응답이 정상이 아니면 빈 목록", () => {
  assert.deepEqual(kmaItems({ response: { header: { resultCode: "03" } } }), []);
  assert.deepEqual(kmaItems(null), []);
});

test("단기예보: 시각 전체가 있어야 하고, 한 시간이라도 비면 그 종류를 쓴다", () => {
  const items = [...hour(14, "2", "0"), ...hour(15, "4", "3")];
  assert.deepEqual(parseShort(items, "2026-12-27", [14, 15]), { temp: 3, precpt_type: "눈", soft: false });
  assert.equal(parseShort(items, "2026-12-27", [14, 15, 16]), null);
});

test("중기예보: 4~10일 뒤만, 8일부터는 하루 한 값, 늘 참고용(soft)", () => {
  const land = [{ wf4Am: "맑음", wf4Pm: "흐리고 비", wf8: "구름많음" }];
  const temps = [{ taMin4: -2, taMax4: 6, taMin8: 0, taMax8: 10 }];
  assert.deepEqual(parseMid(land, temps, "202612241800", "2026-12-28", [14]), { temp: 2, precpt_type: "비", soft: true });
  assert.deepEqual(parseMid(land, temps, "202612241800", "2026-12-28", [10]), { temp: 2, precpt_type: "없음", soft: true });
  assert.deepEqual(parseMid(land, temps, "202612241800", "2027-01-01", [14]), { temp: 5, precpt_type: "없음", soft: true });
  assert.equal(parseMid(land, temps, "202612241800", "2026-12-27", [14]), null);
});

test("키가 없으면 아무것도 부르지 않는다", async () => {
  let calls = 0;
  const out = await kmaWeather([{ id: 1, lat: 37.5665, lng: 126.978 }], "2026-12-27", [14], { key: "", get: async () => (calls++, ok([])) });
  assert.equal(out.size, 0);
  assert.equal(calls, 0);
});

test("같은 격자는 한 번만 부르고, 단기에 없으면 중기를 쓴다", async () => {
  const urls: string[] = [];
  const places = [{ id: 1, lat: 37.5665, lng: 126.978 }, { id: 2, lat: 37.5666, lng: 126.9781 }];
  const now = new Date("2026-12-25T12:00:00+09:00");
  const short = await kmaWeather(places, "2026-12-27", [14], { key: "k", now, get: async (u) => (urls.push(u), ok(hour(14, "1", "0"))) });
  assert.equal(urls.length, 1);
  assert.equal(short.get(2)?.temp, 1);
  const mid = await kmaWeather(places, "2026-12-30", [14], {
    key: "k",
    now,
    get: async (u) => ok(u.includes("getMidLandFcst") ? [{ wf6Pm: "눈" }] : u.includes("getMidTa") ? [{ taMin6: -4, taMax6: 2 }] : []),
  });
  assert.deepEqual(mid.get(1), { temp: -1, precpt_type: "눈", soft: true });
});

test("호출이 계속 실패하면 그만두고 빈 결과를 낸다", async () => {
  let calls = 0;
  const places = Array.from({ length: 30 }, (_, i) => ({ id: i, lat: 37.4 + i * 0.05, lng: 126.9 }));
  const out = await kmaWeather(places, "2026-12-27", [14], { key: "k", get: async () => { calls++; throw new Error("x"); } });
  assert.equal(out.size, 0);
  assert.ok(calls < 12);
});
