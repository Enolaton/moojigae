import assert from "node:assert/strict";
import { test } from "node:test";
import { maxBirthYear, parseProfileForm, safeNextPath } from "./profile.ts";

const NOW = new Date("2026-12-04T00:00:00+09:00");

function form(entries: Record<string, string | string[]>): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(entries)) for (const x of Array.isArray(v) ? v : [v]) f.append(k, x);
  return f;
}
const valid = { nickname: "민지", birth_year: "1999", consent: "on" };

test("필수 항목만 있어도 통과하고 선택 항목은 null/빈 배열", () => {
  const r = parseProfileForm(form(valid), NOW);
  assert.ok(r.ok);
  assert.deepEqual(r.value, {
    nickname: "민지",
    birth_year: 1999,
    gender: null,
    home_dong: null,
    work_dong: null,
    budget_band: null,
    transport: null,
    likes: [],
    dislikes: [],
  });
});

test("닉네임은 앞뒤 공백을 지우고 1~20자", () => {
  assert.ok(parseProfileForm(form({ ...valid, nickname: "  하늘 " }), NOW).ok);
  const empty = parseProfileForm(form({ ...valid, nickname: "   " }), NOW);
  assert.ok(!empty.ok && empty.errors.nickname);
  const long = parseProfileForm(form({ ...valid, nickname: "가".repeat(21) }), NOW);
  assert.ok(!long.ok && long.errors.nickname);
});

test("만 14세 미만(출생연도 > 현재−15)은 거부, 경계는 허용", () => {
  assert.equal(maxBirthYear(NOW), 2011);
  assert.ok(parseProfileForm(form({ ...valid, birth_year: "2011" }), NOW).ok);
  const r = parseProfileForm(form({ ...valid, birth_year: "2012" }), NOW);
  assert.ok(!r.ok && r.errors.birth_year);
});

test("출생연도 형식 오류", () => {
  for (const bad of ["", "99", "abcd", "1899", "19999"]) {
    const r = parseProfileForm(form({ ...valid, birth_year: bad }), NOW);
    assert.ok(!r.ok && r.errors.birth_year, bad);
  }
});

test("동의하지 않으면 거부", () => {
  const r = parseProfileForm(form({ nickname: "민지", birth_year: "1999" }), NOW);
  assert.ok(!r.ok && r.errors.consent);
});

test("허용되지 않은 enum 값은 거부", () => {
  const r = parseProfileForm(form({ ...valid, gender: "x", transport: "boat", budget_band: "9" }), NOW);
  assert.ok(!r.ok);
  assert.ok(r.errors.gender && r.errors.transport && r.errors.budget_band);
});

test("취향: 목록 밖 값 제거, 중복 제거, 좋아요/싫어요 겹침 거부", () => {
  const ok = parseProfileForm(form({ ...valid, likes: ["카페", "카페", "없는취향"], dislikes: ["쇼핑"] }), NOW);
  assert.ok(ok.ok);
  assert.deepEqual(ok.value.likes, ["카페"]);
  assert.deepEqual(ok.value.dislikes, ["쇼핑"]);
  const bad = parseProfileForm(form({ ...valid, likes: ["카페"], dislikes: ["카페"] }), NOW);
  assert.ok(!bad.ok && bad.errors.dislikes);
});

test("행정동은 30자까지만 저장", () => {
  const r = parseProfileForm(form({ ...valid, home_dong: "가".repeat(50) }), NOW);
  assert.ok(r.ok);
  assert.equal(r.value.home_dong?.length, 30);
});

test("safeNextPath: 내부 경로만 허용", () => {
  assert.equal(safeNextPath("/groups/1"), "/groups/1");
  for (const bad of ["https://evil.com", "//evil.com", "/\\evil.com", "evil", "", null, undefined]) {
    assert.equal(safeNextPath(bad), "/", String(bad));
  }
});

test("safeNextPath: 해석하면 외부 주소가 되는 값은 거부", () => {
  for (const bad of ["/\t/evil.com", "/\n/evil.com", "/\r/evil.com", "/\t\\evil.com", "/.//evil.com", "/x/..//evil.com", "/%2e//evil.com"]) {
    assert.equal(safeNextPath(bad), "/", JSON.stringify(bad));
  }
  for (const good of ["/groups/1?a=b#c", "/join?code=ab12", "/모임/1"]) {
    assert.equal(safeNextPath(good), good);
  }
});

test("내 정보 수정에서는 동의 없이도 통과한다", () => {
  const noConsent = { nickname: "무지개", birth_year: "1999" };
  assert.equal(parseProfileForm(form(noConsent), NOW).ok, false);
  assert.equal(parseProfileForm(form(noConsent), NOW, { requireConsent: false }).ok, true);
});
