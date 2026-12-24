import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { collect, redactKey, type CollectDeps, type SnapshotRow } from "./collector.ts";

const poi009 = readFileSync(new URL("./fixtures/poi009.xml", import.meta.url), "utf8");
const forArea = (cd: string) => poi009.replace(/POI009/g, cd);

function makeDeps(fetchXml: CollectDeps["fetchXml"]) {
  const saved: SnapshotRow[][] = [];
  const deps: CollectDeps = {
    fetchXml,
    saveRows: async (rows) => void saved.push(rows),
    now: () => new Date("2026-12-04T02:00:00Z"),
  };
  return { deps, saved };
}

test("성공한 장소는 같은 collected_at 으로 한 번에 저장한다", async () => {
  const { deps, saved } = makeDeps(async (cd) => forArea(cd));
  const r = await collect(
    [{ id: 1, area_cd: "POI001" }, { id: 2, area_cd: "POI002" }],
    deps,
  );
  assert.equal(r.saved, 2);
  assert.deepEqual(r.failed, []);
  assert.equal(saved.length, 1);
  assert.deepEqual(saved[0].map((x) => x.place_id).sort(), [1, 2]);
  assert.ok(saved[0].every((x) => x.collected_at === "2026-12-04T02:00:00.000Z" && x.raw === null));
});

test("일부 실패해도 나머지는 저장하고 실패를 보고한다", async () => {
  const { deps, saved } = makeDeps(async (cd) => {
    if (cd === "POI002") throw new Error("timeout");
    return forArea(cd);
  });
  const r = await collect(
    [{ id: 1, area_cd: "POI001" }, { id: 2, area_cd: "POI002" }],
    deps,
    { retries: 0 },
  );
  assert.equal(r.saved, 1);
  assert.equal(r.failed.length, 1);
  assert.equal(r.failed[0].area_cd, "POI002");
  assert.equal(saved[0].length, 1);
});

test("네트워크 오류는 재시도한다", async () => {
  let calls = 0;
  const { deps } = makeDeps(async (cd) => {
    if (++calls === 1) throw new Error("reset");
    return forArea(cd);
  });
  const r = await collect([{ id: 1, area_cd: "POI001" }], deps, { retries: 1 });
  assert.equal(calls, 2);
  assert.equal(r.saved, 1);
});

test("응답의 AREA_CD 가 요청과 다르면 저장하지 않는다", async () => {
  const { deps, saved } = makeDeps(async () => poi009); // 샘플 키처럼 항상 POI009
  const r = await collect([{ id: 5, area_cd: "POI005" }], deps);
  assert.equal(r.saved, 0);
  assert.match(r.failed[0].error, /AREA_MISMATCH/);
  assert.equal(saved.length, 0);
});

test("citydata 오류 응답은 재시도 없이 실패 처리한다", async () => {
  let calls = 0;
  const { deps } = makeDeps(async () => {
    calls++;
    return "<RESULT><RESULT.CODE>INFO-200</RESULT.CODE><RESULT.MESSAGE>없음</RESULT.MESSAGE></RESULT>";
  });
  const r = await collect([{ id: 1, area_cd: "POI001" }], deps, { retries: 2 });
  assert.equal(calls, 1);
  assert.match(r.failed[0].error, /INFO-200/);
});

test("장소가 없으면 아무것도 저장하지 않는다", async () => {
  const { deps, saved } = makeDeps(async (cd) => forArea(cd));
  const r = await collect([], deps);
  assert.deepEqual([r.total, r.saved], [0, 0]);
  assert.equal(saved.length, 0);
});

test("묶음마다 저장해서 뒤에서 끊겨도 앞의 것은 남는다", async () => {
  const { deps, saved } = makeDeps(async (cd) => forArea(cd));
  const places = [1, 2, 3, 4, 5].map((n) => ({ id: n, area_cd: `POI00${n}` }));
  const r = await collect(places, deps, { concurrency: 1, batchSize: 2 });
  assert.equal(r.saved, 5);
  assert.deepEqual(saved.map((b) => b.length), [2, 2, 1]);
});

test("시간 제한을 넘기면 새 호출을 시작하지 않고 받은 것은 저장한다", async () => {
  let t = 0;
  const saved: SnapshotRow[][] = [];
  const r = await collect(
    [1, 2, 3].map((n) => ({ id: n, area_cd: `POI00${n}` })),
    {
      fetchXml: async (cd) => {
        t += 60_000;
        return forArea(cd);
      },
      saveRows: async (rows) => void saved.push(rows),
      now: () => new Date(Date.UTC(2026, 11, 4) + t),
    },
    { concurrency: 1, deadlineMs: 100_000 },
  );
  assert.equal(r.saved, 2);
  assert.equal(r.failed.length, 1);
  assert.match(r.failed[0].error, /TIME_LIMIT/);
  assert.equal(saved.flat().length, 2);
});

test("일시 오류 응답(형식 오류·ERROR-500)은 재시도한다", async () => {
  for (const bad of ["<html>bad gateway</html>", "<RESULT><RESULT.CODE>ERROR-500</RESULT.CODE><RESULT.MESSAGE>서버 오류</RESULT.MESSAGE></RESULT>"]) {
    let calls = 0;
    const { deps } = makeDeps(async (cd) => (++calls === 1 ? bad : forArea(cd)));
    const r = await collect([{ id: 1, area_cd: "POI001" }], deps);
    assert.equal(calls, 2);
    assert.equal(r.saved, 1);
  }
});

test("재시도는 다른 장소를 한 번씩 부른 뒤에 하고, 시간이 다 되면 앞선 오류를 남긴다", async () => {
  const order: string[] = [];
  const { deps } = makeDeps(async (cd) => {
    order.push(cd);
    if (order.length === 1) throw new Error("reset");
    return forArea(cd);
  });
  const places = [1, 2, 3].map((n) => ({ id: n, area_cd: `POI00${n}` }));
  const r = await collect(places, deps, { concurrency: 1 });
  assert.deepEqual(order, ["POI001", "POI002", "POI003", "POI001"]);
  assert.equal(r.saved, 3);

  let t = 0;
  const late = await collect(
    [{ id: 1, area_cd: "POI001" }],
    {
      fetchXml: async () => {
        t += 200_000;
        throw new Error("reset");
      },
      saveRows: async () => {},
      now: () => new Date(Date.UTC(2026, 11, 4) + t),
    },
  );
  assert.match(late.failed[0].error, /reset/);
});

test("한 묶음 저장이 실패해도 나머지를 저장하고 오류를 알린다", async () => {
  let n = 0;
  const saved: SnapshotRow[][] = [];
  const places = [1, 2, 3].map((i) => ({ id: i, area_cd: `POI00${i}` }));
  await assert.rejects(
    collect(
      places,
      {
        fetchXml: async (cd) => forArea(cd),
        saveRows: async (rows) => {
          if (++n === 1) throw new Error("db down");
          saved.push(rows);
        },
        now: () => new Date("2026-12-04T02:00:00Z"),
      },
      { concurrency: 1, batchSize: 1 },
    ),
    /db down/,
  );
  assert.equal(saved.length, 2);
});

test("오류 문구의 인증키를 가린다", async () => {
  const leaked = "HTTP operation failed invoking http://openapi.seoul.go.kr:8088/0123456789abcdef/xml/citydata/1/5/POI017";
  assert.ok(!redactKey(leaked).includes("0123456789abcdef"));
  const { deps } = makeDeps(async () => `<RESULT><RESULT.CODE>ERROR-500</RESULT.CODE><RESULT.MESSAGE>${leaked}</RESULT.MESSAGE></RESULT>`);
  const r = await collect([{ id: 1, area_cd: "POI017" }], deps);
  assert.ok(!r.failed[0].error.includes("0123456789abcdef"));
  assert.match(r.failed[0].error, /ERROR-500/);
});
