// 페르소나 테스터: 고정 페르소나 10명이 ALPHA_TEST.md §3 의 흐름을 실제 DB 함수(PGlite)로 끝까지 밟는다.
// 운영 DB 에는 아무것도 쓰지 않는다.
//   기본:    node --no-warnings --experimental-strip-types supabase/tests/personas-flow.test.mjs   (가짜 카드, 네트워크 없음)
//   --live:  운영의 장소·스냅샷·행사를 읽기 전용으로 받고, 카드 후보를 실제 카카오 검색으로 만든다(.env.local 필요).
//   BREAK=1: 코스에 있는 가게를 빼는 규칙을 일부러 끄고, 시험이 실패하는지 확인한다.
// 보지 못하는 것: 화면, 실시간 반영, 실제 휴대폰, 행 단위 접근 정책(DB 함수만 부른다), 사람이 결과에 납득하는지.
// 카드 항목을 여는 순서는 서버 액션(requests/actions.ts)의 조립을 따라 한 것이라, 액션 자체를 실행하지는 않는다.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { manualCard,
  acceptsKind, ADDABLE_KINDS, DECK_SIZE, deadlineLimit, firstDeck, kindsForPurposes, KIND_SEARCH, MIN_CANDIDATES,
  nearReasonFor, parseDeadlineHours, pickNextDeck, WIDE_RADIUS_M, withoutPlaces,
} from "../../src/lib/itinerary.ts";
import { PERSONAS } from "../../src/lib/personas.ts";
import { roundPoint } from "../../src/lib/regions.ts";
import { scorePlaces } from "../../src/lib/recommend.ts";

const LIVE = process.argv.includes("--live");
const BREAK = process.env.BREAK === "1";

// ---------------------------------------------------------------- DB 준비
const dir = fileURLToPath(new URL("../migrations/", import.meta.url));
const db = new PGlite();
await db.exec(`create role anon; create role authenticated; create role service_role; create schema auth; create schema extensions;
create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb default '{}');
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;`);
for (const f of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
  if (f.includes("place_areas")) { await db.exec("alter table public.places add column if not exists area text"); continue; }
  await db.exec(readFileSync(dir + f, "utf8"));
}
const q = async (sql, params = []) => (await db.query(sql, params)).rows;
const one = async (sql, params = []) => (await q(sql, params))[0];
const as = (u) => db.query("select set_config('test.uid', $1, false)", [u]);

let bad = 0;
let current = "";
const notes = [];
const fail = (m) => { bad++; console.log(`  실패 [${current}] ${m}`); };
const check = (c, m) => { if (!c) fail(m); return c; };
const denied = async (label, fn) => { try { await fn(); fail(`막혀야 하는데 통과함: ${label}`); } catch { /* 거부됨 */ } };

// ---------------------------------------------------------------- 장소·스냅샷
let live = null;
if (LIVE) {
  const env = {};
  for (const l of readFileSync(fileURLToPath(new URL("../../.env.local", import.meta.url)), "utf8").split(/\r?\n/)) {
    const m = l.match(/^([A-Z_0-9]+)=(.*)$/);
    if (m) env[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
  }
  process.env.KAKAO_REST_API_KEY = env.KAKAO_REST_API_KEY;
  const { createClient } = await import("@supabase/supabase-js");
  const supabase = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  const get = async (path) => {
    const r = await fetch(`${env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/${path}`, { headers: { apikey: key, Authorization: `Bearer ${key}` } });
    if (!r.ok) throw new Error(`운영 조회 실패 ${r.status}`);
    return r.json();
  };
  const { findKindCandidates } = await import("../../src/lib/culture-events.ts");
  let kakao = 0;
  const realFetch = globalThis.fetch;
  globalThis.fetch = (url, init) => { if (String(url).includes("dapi.kakao.com")) kakao++; return realFetch(url, init); };
  live = {
    snaps: new Map((await get("latest_snapshots?select=place_id,congest_lvl")).map((x) => [x.place_id, x])),
    commerce: new Map((await get("place_commerce_24h?select=place_id,cmrcl_age_rate,cmrcl_by_category,pay_cnt,pay_amt_min,pay_amt_max")).map((x) => [x.place_id, x])),
    find: (center, kind, date, pool) => findKindCandidates(supabase, center, kind, date, pool),
    calls: () => kakao,
  };
}

// 장소 좌표는 마이그레이션에 없고 수집 스크립트가 채운다. 시험에는 공개 영역 자료의 중심 좌표를 고정값으로 쓴다.
const coords = JSON.parse(readFileSync(fileURLToPath(new URL("./fixtures/place-coords.json", import.meta.url)), "utf8"));
for (const [cd, [lat, lng]] of Object.entries(coords)) await db.query("update public.places set lat=$2, lng=$3 where area_cd=$1", [cd, lat, lng]);
const places = await q("select id, area_nm, category, tags, lat::float8 as lat, lng::float8 as lng from public.places order by id");
if (places.length === 0) { console.log("실패: 장소 표가 비어 있어요."); process.exit(1); }
const engine = places.map((p) => ({
  id: p.id, name: p.area_nm, category: p.category, tags: p.tags ?? [],
  congest_lvl: null, cmrcl_age_rate: null, cmrcl_by_category: null, pay_cnt: null, pay_amt_min: null, pay_amt_max: null,
  temp: null, precipitation: null, precpt_type: null, pm10: null, pm25: null, air_idx: null, weather_alerts: null,
  ...(live?.snaps.get(p.id) ?? {}), ...(live?.commerce.get(p.id) ?? {}),
}));
const byName = new Map(places.map((p) => [p.area_nm, p]));
const byId = new Map(places.map((p) => [p.id, p]));
const km = (a, b) => Math.hypot((a.lng - b.lng) * 88.8, (a.lat - b.lat) * 111);

// ---------------------------------------------------------------- 카드 후보
/** 가짜 후보: 기준점 주변에 종류별 이름을 만든다. 코스의 가게를 일부러 한 곳 섞어, 빼는 규칙이 도는지 본다. */
function fakeNearby(center, kind, pool, course, tag) {
  const groups = { restaurant: ["한식 고기", "일식 라멘", "중식 중국요리"], cafe: ["카페", "간식"], drink: ["술집"], park: ["공원"], shopping: ["의류판매", "생활용품점", "문구,사무용품"], activity: ["보드카페", "방탈출카페", "도자기"], culture: ["미술관", "서점"] }[kind];
  const list = Array.from({ length: pool }, (_, i) => ({
    name: `${tag}-${kind}-${i + 1}`, address: "서울", lat: center.lat + (i + 1) * 0.0001, lng: center.lng,
    url: `https://place.map.kakao.com/${i + 1}`, kind_label: groups[i % groups.length], group: groups[i % groups.length],
  }));
  const last = course.at(-1);
  if (course.length > 1 && last) list.unshift({ name: last.name, address: "서울", lat: last.lat, lng: last.lng, url: "https://place.map.kakao.com/999", kind_label: groups[0], group: groups[0] });
  return list;
}
const search = (center, kind, date, pool, course, tag) => (live ? live.find(center, kind, date, pool) : Promise.resolve(fakeNearby(center, kind, pool, course, tag)));
const coursePlaces = async (rid) =>
  (await q("select name, lat::float8 as lat, lng::float8 as lng from public.outing_items where request_id=$1 and status='confirmed' order by position", [rid]));
const cardsOf = (item) => q("select id, ord, name, grp, lat::float8 as lat, lng::float8 as lng from public.item_cards where item_id=$1 order by ord", [item]);
const stateOf = (item) => one("select status, confirm_how, close_reason, name from public.outing_items where id=$1", [item]);

/** 종류마다 카드에 나올 수 있는 큰 분류. 앱의 거르는 규칙과 따로 적어, 규칙이 바뀌어 엉뚱한 분류가 섞이면 걸리게 한다. */
const ALLOWED = {
  park: ["공원"],
  culture: ["공연장,연극극장", "전시관", "미술관", "박물관", "서점", "전시 행사", "공연 행사", "축제"],
  activity: ["보드카페", "방탈출카페", "도자기", "목공예", "가죽공예", "수예,자수", "전통공예", "미술,공예", "즉석사진"],
  shopping: ["의류판매", "패션잡화점", "패션", "생활용품점", "문구,사무용품", "취미", "복합쇼핑몰", "백화점", "상설할인매장", "상가,아케이드"],
};
const fitsKind = (kind, grp) => (ALLOWED[kind] ? ALLOWED[kind].includes(grp) : acceptsKind(kind, grp));

/** 카드 묶음 검사: 3장 이상, 반경 안, 종류에 맞음, 코스에 있는 가게가 아님, 한 항목 안에서 중복 없음. */
function checkDeck(kind, cards, center, course) {
  if (cards.length < MIN_CANDIDATES) fail(`${kind}: 카드 ${cards.length}장(3장 미만)`);
  const used = new Set(course.map((c) => c.name));
  for (const c of cards) {
    if (used.has(c.name) && course.some((x) => x.name === c.name && km(x, c) < 0.05)) fail(`${kind}: 코스에 있는 가게가 카드에 있음 (${c.name})`);
    if (km(center, c) * 1000 > WIDE_RADIUS_M * 1.05) fail(`${kind}: 반경 밖 카드 ${c.name} ${Math.round(km(center, c) * 1000)}m`);
    if (!fitsKind(kind, c.grp ?? "")) fail(`${kind}: 종류가 다른 카드 ${c.name} (${c.grp})`);
  }
  if (new Set(cards.map((c) => `${c.name}|${c.lat}|${c.lng}`)).size !== cards.length) fail(`${kind}: 같은 카드가 두 번`);
  // 식당은 처음 3장의 큰 분류(학습 단위의 첫 낱말)가 서로 달라야 한다. 그럴 만큼 분류가 있을 때만 본다.
  const tops = cards.map((c) => (c.grp ?? "").split(" ")[0]);
  if (kind === "restaurant" && new Set(tops).size >= 3 && new Set(tops.slice(0, 3)).size < 3) fail(`${kind}: 처음 3장의 큰 분류가 겹침 (${tops.slice(0, 3).join(", ")})`);
}

// ---------------------------------------------------------------- 날짜(한국 시각 기준, 이틀 뒤부터)
const kstDate = (days) => new Date(Date.now() + 9 * 3_600_000 + days * 86_400_000).toISOString().slice(0, 10);
const dateFor = (day) => {
  for (let d = 2; d <= 10; d++) {
    const weekend = [0, 6].includes(new Date(`${kstDate(d)}T00:00:00Z`).getUTCDay());
    if (weekend === (day === "weekend")) return kstDate(d);
  }
  return kstDate(2);
};

// ---------------------------------------------------------------- 시나리오
const BRANCHES = ["all-react", "tie", "reselect", "timeout", "late-join", "cancel", "change-first"];
let multi = 0;
const seenKinds = new Set();
const groupNotes = [];
console.log(`# 페르소나 테스터 · ${live ? "실제 카카오 후보(운영 읽기 전용)" : "가짜 카드"}${BREAK ? " · 규칙 일부러 끔(BREAK)" : ""}`);

for (let n = 0; n < PERSONAS.length; n++) {
  const p = PERSONAS[n];
  const solo = p.members.length === 1;
  const branch = solo ? "solo" : BRANCHES[multi++ % BRANCHES.length];
  current = `${p.key} ${branch}`;
  const uid = (i) => `00000000-0000-4000-8000-${String(n + 1).padStart(6, "0")}${String(i + 1).padStart(6, "0")}`;
  const users = p.members.map((_, i) => uid(i));
  const late = uid(20);
  const owner = users[0];
  const year = new Date().getFullYear();
  for (const [i, u] of [...users, late].entries()) {
    await db.query("insert into auth.users (id) values ($1)", [u]);
    const age = Number(p.members[Math.min(i, p.members.length - 1)].age_band);
    await db.query("insert into public.profiles (id, nickname, birth_year, consent_at) values ($1, $2, $3, now()) on conflict (id) do update set nickname=$2, birth_year=$3, consent_at=now()", [u, `${p.key}-${i}`, year - Math.min(Math.max(age + 3, 16), 69)]);
  }
  try {
    // 그룹과 초대 코드 입장
    const gid = (await one("insert into public.groups (name, type, owner_id, max_members) values ($1, $2, $3, $4) returning id", [p.key, p.groupType, owner, p.groupType === "solo" ? 1 : 8])).id;
    if (!(await one("select 1 as x from public.group_members where group_id=$1 and user_id=$2", [gid, owner])))
      await db.query("insert into public.group_members (group_id, user_id, role) values ($1, $2, 'owner')", [gid, owner]);
    const code = (await one("select invite_code from public.groups where id=$1", [gid])).invite_code;
    for (let i = 1; i < users.length; i++) {
      await as(users[i]);
      await db.query("select public.join_group($1, $2, $3)", [code, p.members[i].likes, p.members[i].dislikes]);
    }
    if (solo) { await as(late); await denied("혼자 그룹에 코드로 입장", () => db.query("select public.join_group($1)", [code])); }

    // 일정과 조건 입력
    const date = dateFor(p.when.day);
    const [start, end] = p.when.time === "day" ? [14, 18] : [18, 22];
    await as(owner);
    const rid = (await one("select public.create_outing_request($1, $2::date, $3, $4, $5, $6, $7) as id", [gid, date, p.budget, p.purposes, users, start, end])).id;
    for (const [i, m] of p.members.entries()) {
      const from = byName.get(m.start);
      if (!check(from, `출발지 없음: ${m.start}`)) continue;
      await as(users[i]);
      await db.query("select public.submit_request_input($1, $2, $3, $4, $5, $6)", [rid, m.start, roundPoint(from.lat, from.lng).lat, roundPoint(from.lat, from.lng).lng, m.mood, m.tolerance]);
    }
    const inputs = (await one("select count(*)::int as n from public.request_participants where request_id=$1 and submitted_at is not null", [rid])).n;
    check(inputs === users.length, `입력 ${inputs}/${users.length}`);

    // 추천(앱과 같은 엔진) → 저장 → 투표 → 첫 장소 확정
    const travel = {};
    for (const pl of places) {
      travel[pl.id] = {};
      for (const [i, m] of p.members.entries()) travel[pl.id][users[i]] = Math.round(6 + 2 * km(byName.get(m.start), pl));
    }
    const top = scorePlaces({
      groupType: p.groupType, budgetBand: p.budget, purposes: p.purposes, places: engine, travel, useWeather: false,
      people: p.members.map((m, i) => ({ id: users[i], age_band: m.age_band, likes: m.likes, dislikes: m.dislikes, mood: m.mood, tolerance: m.tolerance })),
    }).ranked.slice(0, 3);
    check(top.length === 3, `추천 ${top.length}곳`);
    await db.query("update public.outing_requests set status='recommended' where id=$1", [rid]);
    const rec = (await one("insert into public.recommendations (request_id, input, result) values ($1, '{}', $2) returning id", [rid, JSON.stringify({ places: top, events: {}, meta: {} })])).id;
    for (const [i, u] of users.entries()) { await as(u); await db.query("select public.cast_vote($1, $2)", [rec, (i % 2) + 1]); }
    if (users.length > 1) { await as(users[1]); await denied("만든 사람이 아닌데 첫 장소 확정", () => db.query("select public.confirm_first_place($1, $2)", [rid, top[0].place_id])); }
    await as(owner);
    await db.query("select public.confirm_first_place($1, $2)", [rid, top[0].place_id]);
    let first = byId.get(top[0].place_id);
    if (branch === "change-first") {
      await db.query("select public.confirm_first_place($1, $2)", [rid, top[1].place_id]);
      first = byId.get(top[1].place_id);
      const course = await coursePlaces(rid);
      check(course.length === 1 && course[0].name === first.area_nm, "첫 장소 바꾸기가 반영되지 않음");
    }

    // 일정 추가하기: 목적에 맞는 종류 2개 + 7종류를 고루 덮는 1개
    const kinds = [...new Set([...kindsForPurposes(p.purposes).slice(0, 2), ADDABLE_KINDS[n % ADDABLE_KINDS.length]])];
    const summary = [];
    for (const [k, kind] of kinds.entries()) {
      current = `${p.key} ${branch} ${kind}`;
      seenKinds.add(kind);
      if (!check(KIND_SEARCH[kind], "찾는 방법 없는 종류")) continue;
      const scenario = k === 0 ? branch : solo ? "solo" : "all-react";

      const open = async () => {
        const course = await coursePlaces(rid);
        const last = course.at(-1);
        const searched = await search(last, kind, date, 30, course, `${p.key}-${k}`);
        if (!check(searched !== null, "후보 검색 실패")) return null;
        const found = BREAK ? searched : withoutPlaces(searched, course);
        if (!check(found.length > 0, "후보 없음")) return null;
        const deck = firstDeck(kind, found, last.name);
        const limit = deadlineLimit(date, start);
        const deadline = parseDeadlineHours("1", limit);
        check(deadline.ok, "마감 값 거절");
        await as(owner);
        const item = (await one("select public.open_outing_item($1, $2, $3::jsonb, $4) as id", [rid, kind, JSON.stringify(deck), deadline.ok ? deadline.hours : null])).id;
        const cards = await cardsOf(item);
        checkDeck(kind, cards, last, course);
        return { item, cards, center: last, course };
      };
      const react = async (u, item, cards, likes) => {
        await as(u);
        for (const c of cards) await db.query("select public.react_card($1, $2)", [c.id, likes.includes(c.ord) ? "like" : "hold"]);
      };

      if (users.length > 1) { await as(users[1]); await denied("만든 사람이 아닌데 항목 열기", () => db.query("select public.open_outing_item($1, $2, '[]'::jsonb)", [rid, kind])); }
      let opened = await open();
      if (!opened) continue;
      let { item, cards, center, course } = opened;

      if (scenario === "cancel") {
        await as(owner);
        await db.query("select public.cancel_outing_item($1)", [rid]);
        check(!(await stateOf(item)), "취소한 항목이 남아 있음");
        opened = await open();
        if (!opened) continue;
        ({ item, cards, center, course } = opened);
      }
      if (scenario === "late-join") {
        await as(late);
        await db.query("select public.join_group($1)", [code]);
        await denied("항목이 열린 뒤 들어온 모임원의 반응", () => db.query("select public.react_card($1, 'like')", [cards[0].id]));
      }

      if (scenario === "tie") {
        const half = Math.ceil(users.length / 2);
        for (const [i, u] of users.entries()) await react(u, item, cards, [i < half ? 1 : 2]);
      } else if (scenario === "reselect") {
        for (const u of users) await react(u, item, cards, []);
      } else if (scenario === "timeout") {
        await react(owner, item, cards, [1]);
        await db.query("update public.outing_items set deadline_at = now() - interval '1 minute' where id=$1", [item]);
        await denied("마감 뒤 반응", async () => { await as(users[1]); await db.query("select public.react_card($1, 'like')", [cards[0].id]); });
        await as(users[1]);
        await db.query("select public.settle_outing_item($1)", [item]);
      } else {
        for (const u of users) await react(u, item, cards, [1]);
      }

      let s = await stateOf(item);
      if (scenario === "reselect") {
        check(s.status === "closed", `좋아요 0표인데 상태 ${s.status}`);
        const scores = (await (as(owner), one("select public.item_group_scores($1) as s", [item]))).s;
        const searched = await search(center, kind, date, 45, course, `${p.key}-${k}`);
        const shown = cards.map((c) => ({ name: c.name, lat: c.lat, lng: c.lng }));
        const deck = pickNextDeck(withoutPlaces(searched ?? [], course), center.name, shown, scores ?? [], DECK_SIZE, nearReasonFor(kind, center.name));
        if (deck.length === 0) notes.push(`${p.key} ${kind}: 다시 선택할 후보가 더 없음`);
        else {
          await as(owner);
          await db.query("select public.reselect_outing_item($1, $2::jsonb, 1)", [item, JSON.stringify(deck)]);
          const all = await cardsOf(item);
          const added = all.filter((c) => !cards.some((o) => o.id === c.id));
          checkDeck(kind, all, center, course);
          check(!added.some((c) => shown.some((o) => o.name === c.name && km(o, c) < 0.02)), "본 카드가 다시 나옴");
          for (const u of users) await react(u, item, added, [added[0].ord]);
          s = await stateOf(item);
        }
      }
      if (s.status === "closed") {
        const pick = (await cardsOf(item))[0];
        if (users.length > 1) { await as(users[1]); await denied("만든 사람이 아닌데 확정", () => db.query("select public.confirm_outing_item($1, $2)", [item, pick.id])); }
        await as(owner);
        const tally = (await one("select public.item_tally($1) as t", [item])).t;
        const bestId = [...(tally.cards ?? [])].sort((a, b) => b.likes - a.likes)[0]?.card_id;
        const chosen = (await cardsOf(item)).find((c) => c.id === bestId) ?? pick;
        try { await db.query("select public.confirm_outing_item($1, $2)", [item, chosen.id]); }
        catch (e) { fail(`닫힌 항목을 만든 사람이 정하지 못함: ${e.message}`); await db.query("select public.cancel_outing_item($1)", [rid]); continue; }
        s = await stateOf(item);
      }
      check(s.status === "confirmed", `항목이 확정되지 않음: ${s.status}`);
      summary.push(`${kind}(${cards.length}장 ${s.confirm_how ?? ""})`.replace(" )", ")"));
      if (live) {
        const count = new Map();
        for (const c of cards) count.set(c.grp ?? "-", (count.get(c.grp ?? "-") ?? 0) + 1);
        const [topGroup, topN] = [...count].sort((a, b) => b[1] - a[1])[0];
        if (cards.length >= 5 && topN / cards.length >= 0.7 && !["park", "cafe"].includes(kind)) groupNotes.push(`${p.key} ${kind}: '${topGroup}' ${topN}/${cards.length}장`);
        const chains = cards.map((c) => c.name.split(" ")[0]);
        const dup = [...new Set(chains.filter((x, i) => chains.indexOf(x) !== i))];
        if (dup.length) groupNotes.push(`${p.key} ${kind}: 같은 이름 앞머리 ${dup.join(", ")}`);
        if (cards.length < DECK_SIZE) notes.push(`${p.key} ${kind}: 카드 ${cards.length}장`);
      }
    }
    current = `${p.key} ${branch} 마무리`;

    // 후보가 부족할 때 만든 사람이 직접 고른 곳 한 장으로 여는 길(혼자 일정에서 한 번).
    if (solo) {
      const before = await coursePlaces(rid);
      const base = before.at(-1);
      const own = { name: `${p.key}-직접 고른 곳`, address: "서울", lat: base.lat + 0.002, lng: base.lng, url: null, kind_label: "한식 · 국밥", group: "한식 국밥·탕·찌개" };
      await as(owner);
      const item = (await one("select public.open_outing_item($1, 'restaurant', $2::jsonb, null) as id", [rid, JSON.stringify([manualCard(own)])])).id;
      const [card] = await cardsOf(item);
      check(card?.name === own.name && card.grp === own.group, "직접 고른 카드가 저장되지 않음");
      await db.query("select public.react_card($1, 'like')", [card.id]);
      const s = await stateOf(item);
      check(s.status === "confirmed" && s.name === own.name, `직접 고른 한 곳이 확정되지 않음: ${s.status}`);
      await db.query("select public.remove_outing_item($1)", [rid]);
      summary.push("직접 고르기(1장)");
    }

    // 코스 확인, 빼기, 공유 링크 닫힘
    const course = await coursePlaces(rid);
    check(course.length === kinds.length + 1, `코스 ${course.length}곳(기대 ${kinds.length + 1})`);
    check(new Set(course.map((c) => `${c.name}|${c.lat}|${c.lng}`)).size === course.length, `코스에 같은 곳이 두 번: ${course.map((c) => c.name).join(" → ")}`);
    await as(owner);
    await db.query("select public.remove_outing_item($1)", [rid]);
    check((await coursePlaces(rid)).length === course.length - 1, "빼기가 반영되지 않음");
    await as("");
    const shareable = await one(
      "select has_function_privilege('anon', 'public.get_shared_recommendation(uuid)', 'execute') as anon, has_function_privilege('authenticated', 'public.get_shared_recommendation(uuid)', 'execute') as member",
    );
    check(!shareable.anon && !shareable.member, "꺼 둔 공유 함수를 실행할 수 있음");
    console.log(`${p.key} ${p.title} · ${branch} · ${first.area_nm} → ${summary.join(" → ")}`);
  } catch (e) {
    fail(`흐름이 멈춤: ${e.message}`);
  }
}

current = "전체";
check(seenKinds.size === ADDABLE_KINDS.length, `덮은 종류 ${seenKinds.size}/${ADDABLE_KINDS.length}`);
if (live) {
  console.log(`\n## 참고(실패 아님)\n${[...notes, ...groupNotes].join("\n") || "없음"}\n카카오 호출 ${live.calls()}회`);
}
console.log(bad ? `\n실패 ${bad}건` : "\n모두 통과");
process.exit(bad ? 1 : 0);
