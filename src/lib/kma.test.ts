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
  assert.equal(parseShort(items, "2026-12-27", [14, 15, 18]), null);
  assert.equal(parseShort(items, "2026-12-27", [13, 14]), null);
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

test("일정이 며칠 뒤든: 가까운 날은 단기, 먼 날은 중기만 부른다(자료가 없는 날은 비운다)", async () => {
  const ymd = (d: number) => `202612${25 + d}`;
  const iso = (d: number) => new Date(Date.parse("2026-12-25") + d * 86_400_000).toISOString().slice(0, 10);
  // 가정: 단기는 +1·+2 일은 1시간 간격, +3 일은 3시간 간격. 18시 발표 중기에는 4일째가 없다.
  const short = [1, 2, 3].flatMap((d) =>
    (d < 3 ? [12, 13, 14, 15] : [12, 15]).flatMap((h) => [
      { category: "TMP", fcstDate: ymd(d), fcstTime: `${h}00`, fcstValue: "1" },
      { category: "PTY", fcstDate: ymd(d), fcstTime: `${h}00`, fcstValue: "0" },
    ]),
  );
  const mid = Object.fromEntries([5, 6, 7, 8, 9, 10].flatMap((n) => (n <= 7 ? [[`wf${n}Pm`, "맑음"]] : [[`wf${n}`, "맑음"]])));
  const temps = Object.fromEntries([5, 6, 7, 8, 9, 10].flatMap((n) => [[`taMin${n}`, 0], [`taMax${n}`, 2]]));
  const run = async (now: string, d: number) => {
    const called: string[] = [];
    const out = await kmaWeather([{ id: 1, lat: 37.5665, lng: 126.978 }], iso(d), [13, 14], {
      key: "k",
      now: new Date(now),
      get: async (u) => {
        called.push(u.includes("getVilageFcst") ? "short" : "mid");
        return ok(u.includes("getVilageFcst") ? short : u.includes("getMidLandFcst") ? [mid] : [temps]);
      },
    });
    return { covered: out.size > 0, called };
  };
  const covered = async (now: string) => {
    const days: number[] = [];
    for (let d = 1; d <= 10; d++) if ((await run(now, d)).covered) days.push(d);
    return days;
  };
  // 18:30 전에는 어제 18시 발표를 써서 중기의 날짜 번호가 하루씩 밀린다.
  assert.deepEqual(await covered("2026-12-25T12:00:00+09:00"), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.deepEqual(await covered("2026-12-25T19:00:00+09:00"), [1, 2, 3, 5, 6, 7, 8, 9, 10]);
  assert.ok(!(await run("2026-12-25T12:00:00+09:00", 7)).called.includes("short"));
});

test("오류 코드는 실패로 세어 일찍 멈추고, 코드만 한 번 남긴다. 자료 없음(03)은 실패가 아니다", async (t) => {
  const logs: string[] = [];
  t.mock.method(console, "error", (m: string) => logs.push(m));
  const places = Array.from({ length: 30 }, (_, i) => ({ id: i, lat: 37.4 + i * 0.05, lng: 126.9 }));
  let calls = 0;
  const reply = (resultCode: string) => async () => (calls++, { response: { header: { resultCode } } });

  await kmaWeather(places, "2026-12-27", [14], { key: "secret-key", now: new Date("2026-12-25T12:00:00+09:00"), get: reply("30") });
  assert.ok(calls < 12);
  assert.equal(logs.length, 1);
  assert.match(logs[0], /결과 코드 30/);
  assert.doesNotMatch(logs[0], /secret-key/);

  calls = 0;
  await kmaWeather(places, "2026-12-27", [14], { key: "secret-key", now: new Date("2026-12-25T12:00:00+09:00"), get: reply("03") });
  assert.ok(calls >= 30);
  assert.equal(logs.length, 1);
});
