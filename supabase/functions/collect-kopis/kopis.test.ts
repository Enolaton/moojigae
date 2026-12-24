import assert from "node:assert/strict";
import { test } from "node:test";
import { collectKopis, type CollectKopisDeps, type KnownEvent, type RefreshRow, type SavedEvent } from "./collector.ts";
import { categoryOf, detailOf, isoDate, KopisError, parseDbs, toBaseRow, venueCoords, type Fields } from "./parse.ts";

const listXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><dbs>
<db><mt20id>PF1</mt20id><prfnm>겨울 &amp; 콘서트</prfnm><prfpdfrom>2026.12.20</prfpdfrom><prfpdto>2026.12.21</prfpdto><fcltynm>세종문화회관 (세종대극장)</fcltynm><poster>http://www.kopis.or.kr/p.jpg</poster><area>서울특별시</area><genrenm>대중음악</genrenm><openrun>N</openrun><prfstate>공연예정</prfstate></db>
<db><mt20id>PF2</mt20id><prfnm>연극</prfnm><prfpdfrom>2026.12.01</prfpdfrom><prfpdto>2027.02.01</prfpdto><fcltynm>대학로 극장</fcltynm><poster></poster><genrenm>연극</genrenm><prfstate>공연중</prfstate></db>
</dbs>`;

test("목록 XML 을 읽고 엔티티를 풀어 준다", () => {
  const rows = parseDbs(listXml);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].prfnm, "겨울 & 콘서트");
  assert.equal(rows[1].poster, "");
});

test("오류 응답과 이상한 응답은 KopisError, 빈 결과는 빈 목록", () => {
  assert.throws(
    () => parseDbs("<dbs><db><returncode>06</returncode><errmsg>최대 조회수는 100건까지 가능합니다.</errmsg></db></dbs>"),
    KopisError,
  );
  assert.throws(() => parseDbs("<html>Bad Request</html>"), KopisError);
  assert.deepEqual(parseDbs("<dbs></dbs>"), []);
});

test("목록 한 건을 events 행으로 바꾼다", () => {
  const row = toBaseRow(parseDbs(listXml)[0]);
  assert.ok(row);
  assert.equal(row.source, "kopis");
  assert.equal(row.source_id, "PF1");
  assert.equal(row.category, "콘서트");
  assert.equal(row.start_date, "2026-12-20");
  assert.equal(row.end_date, "2026-12-21");
  assert.equal(row.venue, "세종문화회관 (세종대극장)");
  assert.equal(row.image_url, "http://www.kopis.or.kr/p.jpg");
  assert.match(row.url ?? "", /mt20Id=PF1$/);
  assert.equal(toBaseRow(parseDbs(listXml)[1])?.image_url, null);
});

test("제목·날짜가 잘못된 행은 건너뛴다", () => {
  assert.equal(toBaseRow({ mt20id: "X", prfnm: "", prfpdfrom: "2026.12.01", prfpdto: "2026.12.02" }), null);
  assert.equal(toBaseRow({ mt20id: "X", prfnm: "a", prfpdfrom: "2026-12-01", prfpdto: "2026.12.02" }), null);
  assert.equal(toBaseRow({ mt20id: "X", prfnm: "a", prfpdfrom: "2026.12.03", prfpdto: "2026.12.02" }), null);
});

test("장르 이름을 서울시 문화행사의 분류와 맞춘다", () => {
  assert.equal(categoryOf("대중음악"), "콘서트");
  assert.equal(categoryOf("서양음악(클래식)"), "클래식");
  assert.equal(categoryOf("뮤지컬"), "뮤지컬/오페라");
  assert.equal(categoryOf("서커스/마술"), "기타");
  assert.equal(categoryOf(undefined), "기타");
  assert.equal(isoDate("2027.01.13"), "2027-01-13");
  assert.equal(isoDate("2027-01-13"), null);
});

test("상세에서 가격·시간·연령과 무료 여부를 읽는다", () => {
  const paid = detailOf({ mt10id: "FC1", pcseguidance: "R석 150,000원, S석 130,000원", dtguidance: "금요일(19:30)", prfage: "7세 이상" });
  assert.equal(paid.venueId, "FC1");
  assert.equal(paid.is_free, false);
  assert.equal(paid.time_text, "금요일(19:30)");
  assert.equal(paid.target_audience, "7세 이상");
  assert.equal(detailOf({ pcseguidance: "전석무료" }).is_free, true);
  assert.equal(detailOf({ pcseguidance: "" }).is_free, null);
  assert.equal(detailOf({ pcseguidance: "문의" }).is_free, null);
});

test("공연장 좌표는 서울 안팎만 받는다", () => {
  assert.deepEqual(venueCoords({ la: "37.5725", lo: "126.9756" }), { lat: 37.5725, lng: 126.9756 });
  assert.equal(venueCoords({ la: "0", lo: "0" }), null);
  assert.equal(venueCoords({}), null);
});

const full = (id: string, over: Fields = {}): Fields => ({
  mt20id: id, prfnm: `공연 ${id}`, prfpdfrom: "2026.12.20", prfpdto: "2026.12.21", fcltynm: "극장", genrenm: "연극", ...over,
});

function makeDeps(opts: {
  pages?: Fields[][];
  known?: Record<string, KnownEvent>;
  failDetail?: string[];
  flakyDetail?: number;
  noCoords?: boolean;
  failList?: boolean;
}) {
  let flaky = opts.flakyDetail ?? 0;
  const savedFull: SavedEvent[][] = [];
  const savedRefresh: RefreshRow[][] = [];
  const calls = { detail: [] as string[], venue: [] as string[], list: 0, sleeps: [] as number[] };
  const deps: CollectKopisDeps = {
    fetchList: async (_f, _t, page) => {
      calls.list++;
      if (opts.failList) throw new Error("HTTP 500");
      return opts.pages?.[page - 1] ?? [];
    },
    fetchDetail: async (id) => {
      calls.detail.push(id);
      if (opts.failDetail?.includes(id)) throw new Error("HTTP 500");
      if (flaky > 0) {
        flaky--;
        throw new Error("HTTP 400");
      }
      return { mt10id: "V1", pcseguidance: "전석 50,000원", dtguidance: "토 15:00", prfage: "전체" };
    },
    fetchVenue: async (id) => {
      calls.venue.push(id);
      return opts.noCoords ? { la: "", lo: "" } : { la: "37.5446", lo: "127.0557" };
    },
    sleep: async (ms) => void calls.sleeps.push(ms),
    loadPlaces: async () => [{ area_cd: "POI1", lat: 37.5446, lng: 127.0557 }],
    loadKnown: async () => new Map(Object.entries(opts.known ?? {})),
    saveFull: async (rows) => void savedFull.push(rows),
    saveRefresh: async (rows) => void savedRefresh.push(rows),
    today: () => "2026-12-07",
    now: () => new Date("2026-12-06T18:30:00Z"),
  };
  return { deps, savedFull, savedRefresh, calls };
}

test("새 공연은 상세와 공연장 좌표를 채워 저장하고 가까운 장소에 연결한다", async () => {
  const { deps, savedFull, calls } = makeDeps({ pages: [[full("A"), full("B")]] });
  const r = await collectKopis(deps);
  assert.equal(r.newEvents, 2);
  assert.equal(r.detailed, 2);
  assert.deepEqual(calls.venue, ["V1"]); // 같은 공연장은 한 번만 조회
  assert.equal(r.saved, 2);
  assert.equal(r.linked, 2);
  assert.equal(savedFull[0][0].lat, 37.5446);
  assert.equal(savedFull[0][0].area_cd, "POI1");
  assert.equal(savedFull[0][0].price_text, "전석 50,000원");
  assert.equal(savedFull[0][0].last_seen_at, "2026-12-06T18:30:00.000Z");
});

test("이미 채워 둔 공연은 상세를 다시 부르지 않고 목록 정보만 갱신한다", async () => {
  const { deps, savedFull, savedRefresh, calls } = makeDeps({ pages: [[full("A"), full("B")]], known: { A: { lat: 37.5 } } });
  const r = await collectKopis(deps);
  assert.deepEqual(calls.detail, ["B"]);
  assert.equal(r.refreshed, 1);
  assert.equal(savedRefresh[0][0].source_id, "A");
  assert.ok(!("lat" in savedRefresh[0][0]), "갱신 행에는 좌표 열이 없어야 한다");
  assert.equal(savedFull[0].length, 1);
});

test("좌표가 비어 있는 공연은 다음 실행에서 상세를 다시 시도한다", async () => {
  const { deps, calls, savedFull } = makeDeps({ pages: [[full("A")]], known: { A: { lat: null } } });
  const r = await collectKopis(deps);
  assert.deepEqual(calls.detail, ["A"]);
  assert.equal(r.newEvents, 0);
  assert.equal(savedFull[0].length, 1);
});

test("상세나 공연장 조회가 실패해도 목록 정보는 저장한다", async () => {
  const a = makeDeps({ pages: [[full("A"), full("B")]], failDetail: ["A"] });
  const r1 = await collectKopis(a.deps);
  assert.equal(r1.detailFailed, 1);
  assert.equal(r1.saved, 2);
  assert.equal(a.savedFull[0].find((e) => e.source_id === "A")?.lat, null);

  const b = makeDeps({ pages: [[full("A")]], noCoords: true });
  const r2 = await collectKopis(b.deps);
  assert.equal(r2.venueFailed, 1);
  assert.equal(b.savedFull[0][0].area_cd, null);
});

test("100건이 꽉 찬 페이지 뒤 페이지를 이어 받고 중복은 하나로 합친다", async () => {
  const p1 = Array.from({ length: 100 }, (_, i) => full(`P${i}`));
  const { deps, calls } = makeDeps({ pages: [p1, [full("P0"), full("Z")]] });
  const r = await collectKopis(deps);
  assert.equal(calls.list, 2);
  assert.equal(r.unique, 101);
});

test("이미 끝난 공연과 잘못된 행은 저장하지 않는다", async () => {
  const { deps, savedFull } = makeDeps({
    pages: [[full("OLD", { prfpdfrom: "2026.12.01", prfpdto: "2026.12.06" }), full("BAD", { prfnm: "" }), full("OK")]],
  });
  const r = await collectKopis(deps);
  assert.equal(r.invalid, 1);
  assert.equal(r.unique, 1);
  assert.deepEqual(savedFull[0].map((e) => e.source_id), ["OK"]);
});

test("한 번에 채울 새 공연 수를 제한하고 나머지는 목록 정보만 저장한다", async () => {
  const { deps, calls, savedFull } = makeDeps({ pages: [[full("A"), full("B"), full("C")]] });
  const r = await collectKopis(deps, { maxDetails: 2 });
  assert.deepEqual(calls.detail.sort(), ["A", "B"]);
  assert.equal(r.saved, 3);
  assert.equal(savedFull[0].find((e) => e.source_id === "C")?.lat, null);
});

test("목록을 받지 못하면 저장하지 않고 실패를 알린다", async () => {
  const { deps, savedFull } = makeDeps({ failList: true });
  const r = await collectKopis(deps);
  assert.equal(r.saved, 0);
  assert.equal(savedFull.length, 0);
  assert.equal(r.failedPages.length, 1);
});

test("일시적인 거부(HTTP 400)는 기다렸다가 다시 시도해 채운다", async () => {
  const { deps, calls } = makeDeps({ pages: [[full("A")]], flakyDetail: 2 });
  const r = await collectKopis(deps);
  assert.equal(r.detailFailed, 0);
  assert.equal(r.detailed, 1);
  assert.equal(calls.detail.length, 3); // 두 번 거부당하고 세 번째에 성공
  assert.ok(calls.sleeps.some((ms) => ms >= 400), "재시도 전에는 기다려야 한다");
});

test("끝까지 거부당하면 실패로 세고 목록 정보는 저장한다", async () => {
  const { deps, savedFull } = makeDeps({ pages: [[full("A")]], flakyDetail: 99 });
  const r = await collectKopis(deps, { retries: 2 });
  assert.equal(r.detailFailed, 1);
  assert.equal(savedFull[0][0].lat, null);
});

test("오류 문구는 인증키를 가린 뒤에 자른다", () => {
  const key = "0123456789abcdef".repeat(2);
  // 주소가 120자 경계에 걸쳐 키가 중간에서 끊기는 위치
  const message = `${"x".repeat(80)}http://example.invalid/api?service=${key}&page=1`;
  assert.throws(
    () => parseDbs(`<dbs><db><returncode>02</returncode><errmsg>${message.replace("&", "&amp;")}</errmsg></db></dbs>`),
    (e: Error) => !e.message.includes(key.slice(0, 4)) && e.message.includes("service=***"),
  );
});
