import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { MAX_PURPOSES, PURPOSES } from "./outings.ts";
import { PERSONAS } from "./personas.ts";
import { BUDGET_BANDS, INTERESTS } from "./profile.ts";

test("페르소나는 10명이고 키가 겹치지 않는다", () => {
  assert.equal(PERSONAS.length, 10);
  assert.equal(new Set(PERSONAS.map((p) => p.key)).size, 10);
});

test("페르소나 조건은 입력 화면이 받는 값 안에 있다", () => {
  for (const p of PERSONAS) {
    assert.ok(BUDGET_BANDS.some((b) => b.value === p.budget), `${p.key} 예산`);
    assert.ok(p.purposes.length <= MAX_PURPOSES, `${p.key} 목적 수`);
    for (const q of p.purposes) assert.ok(PURPOSES.some((x) => x.value === q), `${p.key} 목적 ${q}`);
    assert.ok(p.members.length >= 1 && p.members.length <= 8, `${p.key} 인원`);
    if (p.groupType === "solo") assert.equal(p.members.length, 1, `${p.key} solo`);
    assert.equal(new Set(p.members.map((x) => x.id)).size, p.members.length, `${p.key} 멤버 id`);
    for (const x of p.members) {
      assert.ok(["10", "20", "30", "40", "50", "60"].includes(x.age_band), `${p.key} 연령`);
      for (const i of [...x.likes, ...x.dislikes]) assert.ok((INTERESTS as readonly string[]).includes(i), `${p.key} 취향 ${i}`);
      assert.ok(!x.likes.some((i) => x.dislikes.includes(i)), `${p.key} 좋아함·피함 겹침`);
    }
  }
});

test("페르소나는 그룹 유형·예산·이동 허용도·목적 종류를 고루 덮는다", () => {
  assert.deepEqual([...new Set(PERSONAS.map((p) => p.groupType))].sort(), ["date", "family", "friends", "solo"]);
  assert.deepEqual([...new Set(PERSONAS.map((p) => p.budget))].sort(), [1, 2, 3, 4]);
  const tol = new Set(PERSONAS.flatMap((p) => p.members.map((x) => x.tolerance)));
  assert.deepEqual([...tol].sort(), ["any", "little", "normal"]);
  assert.ok(PERSONAS.some((p) => p.purposes.length === 0), "목적 없음 사례");
});

test("페르소나마다 가는 요일 유형과 시간대가 있다", () => {
  for (const p of PERSONAS) {
    assert.ok(["weekend", "weekday"].includes(p.when.day), `${p.key} 요일`);
    assert.ok(["day", "evening"].includes(p.when.time), `${p.key} 시간대`);
  }
  assert.ok(PERSONAS.some((p) => p.when.day === "weekday") && PERSONAS.some((p) => p.when.day === "weekend"));
});

test("입력 시트(docs/PERSONA_INPUT_SHEET.md)가 페르소나 원본과 같다", () => {
  const sheet = readFileSync(new URL("../../docs/PERSONA_INPUT_SHEET.md", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  for (const p of PERSONAS) {
    assert.ok(sheet.includes(`### ${p.key} ${p.title}`), `${p.key} 제목`);
    p.members.forEach((m, i) => {
      const row = sheet.split("\n").find((l) => l.startsWith(`| ${p.key}-${i + 1} |`));
      assert.ok(row, `${p.key}-${i + 1} 행`);
      assert.ok(row.includes(m.start), `${p.key}-${i + 1} 출발 지역`);
      assert.ok(row.includes(m.likes.join(", ")), `${p.key}-${i + 1} 좋아하는 것`);
      if (m.dislikes.length) assert.ok(row.includes(m.dislikes.join(", ")), `${p.key}-${i + 1} 피하고 싶은 것`);
    });
  }
});
