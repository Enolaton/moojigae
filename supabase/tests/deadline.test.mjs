import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
const dir = fileURLToPath(new URL("../migrations/", import.meta.url));
const db = new PGlite();
await db.exec(`create role anon; create role authenticated; create role service_role; create schema auth; create schema extensions;
create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb default '{}');
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;`);
for (const f of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
  if (f.includes("place_areas")) { await db.exec("alter table public.places add column if not exists area text"); continue; }
  await db.exec(readFileSync(dir + f, "utf8"));
}
const q = async (s) => (await db.query(s)).rows;
const U = "11111111-1111-1111-1111-111111111111", V = "33333333-3333-3333-3333-333333333333", W = "44444444-4444-4444-4444-444444444444", X = "55555555-5555-5555-5555-555555555555";
const R = "22222222-2222-2222-2222-222222222222", G = "66666666-6666-6666-6666-666666666666";
await db.exec(`set session_replication_role = replica;
insert into auth.users (id) values ('${U}'),('${V}'),('${W}'),('${X}');
insert into public.profiles (id, nickname, birth_year, consent_at) values ('${U}','u',1990,now()),('${V}','v',1990,now()),('${W}','w',1990,now()),('${X}','x',1990,now());
insert into public.groups (id, name, type, owner_id) values ('${G}','g','friends','${U}');
insert into public.group_members (group_id, user_id) values ('${G}','${U}'),('${G}','${V}'),('${G}','${W}'),('${G}','${X}');
insert into public.outing_requests (id, group_id, created_by, target_date, budget_band, purposes, status) values ('${R}','${G}','${U}', current_date, 3, '{}', 'confirmed');
insert into public.request_participants (request_id, user_id) values ('${R}','${U}'),('${R}','${V}'),('${R}','${W}');
insert into public.outing_items (request_id, position, kind, name, lat, lng, status) values ('${R}',1,'place','첫장소',37.5,127.0,'confirmed');
set session_replication_role = origin;`);
const as = (u) => db.exec(`set test.uid = '${u}'`);
let bad = 0;
const ok = (c, m) => { if (!c) { bad++; console.log("실패:", m); } else console.log("OK:", m); };
const fails = async (label, sql, part) => { try { await db.exec(sql); bad++; console.log("통과해버림(문제):", label); } catch (e) { const hit = !part || e.message.includes(part); if (!hit) bad++; console.log(hit ? "거부됨 OK:" : "다른 오류(문제):", label, "-", e.message.slice(0, 60)); } };
const cards = (n) => JSON.stringify(Array.from({ length: n }, (_, i) => ({ name: `가게${i + 1}`, address: "서울", lat: 37.5 + i * 0.001, lng: 127.0, url: `https://place.map.kakao.com/${i + 1}`, label: "한식 · 곰탕", grp: "한식", reason: "가까운 순이에요" })));
const sql = (s) => db.exec(s);
const one = async (s) => (await db.query(s)).rows[0];
const cid = async (item, ord) => (await one(`select id from public.item_cards where item_id='${item}' and ord=${ord}`)).id;
const st = async (item) => await one(`select status, confirm_how, final_likes, close_reason, name, deadline_at from public.outing_items where id='${item}'`);
const react = async (u, item, ord, r) => { await as(u); await sql(`select public.react_card('${await cid(item, ord)}','${r}')`); };
const reactAll = async (u, item, n, r, likes = []) => { for (let i = 1; i <= n; i++) await react(u, item, i, likes.includes(i) ? "like" : r); };
const openItem = async (kind = "restaurant", n = 5, h = "null") => (await as(U), await one(`select public.open_outing_item('${R}','${kind}','${cards(n)}'::jsonb, ${h}) as id`)).id;
const cancel = async () => { await as(U); await sql(`select public.cancel_outing_item('${R}')`); };

// ---- 마감 인자 ----
await as(U);
await fails("마감 25시간", `select public.open_outing_item('${R}','restaurant','${cards(5)}'::jsonb, 25)`, "1~24시간");
await fails("마감 0시간", `select public.open_outing_item('${R}','restaurant','${cards(5)}'::jsonb, 0)`, "1~24시간");
await as(V);
await fails("만든 사람이 아니면 못 연다", `select public.open_outing_item('${R}','restaurant','${cards(5)}'::jsonb, 6)`, "열 수 있는 사람이 아닙니다");
await as(U);
const a = await openItem("restaurant", 5, 6);
let s = await st(a);
ok(s.status === "reacting" && s.deadline_at !== null, "마감 6시간으로 열림");
const d = await one(`select extract(epoch from (deadline_at - now()))/3600 as h from public.outing_items where id='${a}'`);
ok(d.h > 5.9 && d.h < 6.1, "마감이 약 6시간 뒤");
const vr = await q(`select count(*)::int as n from public.item_voters where item_id='${a}'`);
ok(vr[0].n === 3, "투표자 3명 고정");

// ---- 마감이 지나면 반응 거부, settle 로 닫힘 ----
await react(U, a, 1, "like");
await sql(`update public.outing_items set deadline_at = now() - interval '1 minute' where id='${a}'`);
await as(V);
await fails("마감 지난 뒤 반응", `select public.react_card('${await cid(a, 1)}','like')`, "투표가 마감됐어요");
await as("77777777-7777-7777-7777-777777777777");
await fails("모임원이 아닌 사람은 settle 못 한다", `select public.settle_outing_item('${a}')`, "볼 수 있는 항목이 아닙니다");
await as(V);
const r1 = (await one(`select public.settle_outing_item('${a}') as s`)).s;
ok(r1 === "closed", "마감 후 settle -> closed (좋아요 1표 < 기준 2표): " + r1);
s = await st(a);
ok(s.status === "closed" && s.close_reason === "deadline" && s.confirm_how === null, "closed, 사유 deadline");
const r1b = (await one(`select public.settle_outing_item('${a}') as s`)).s;
ok(r1b === "closed", "settle 는 멱등");
await as(V);
await fails("닫힌 항목에 반응", `select public.react_card('${await cid(a, 2)}','like')`, "이미 정해졌거나");
const t1 = (await one(`select public.item_tally('${a}') as t`)).t;
ok(t1.mine_done === true && t1.cards.length === 5, "닫힌 뒤에는 반응 안 한 사람도 좋아요 수를 본다");
ok(t1.cards.find((c) => c.likes === 1) !== undefined, "카드1 좋아요 1");

// ---- 다시 선택 ----
await as(V);
await fails("만든 사람이 아니면 다시 선택 못 한다", `select public.reselect_outing_item('${a}','${cards(3)}'::jsonb, 3)`, "다시 선택할 수 있는 사람이 아닙니다");
await as(U);
await fails("카드 0장", `select public.reselect_outing_item('${a}','[]'::jsonb, 3)`, "1~20장");
await fails("마감 30시간", `select public.reselect_outing_item('${a}','${cards(3)}'::jsonb, 30)`, "1~24시간");
await sql(`select public.reselect_outing_item('${a}','${cards(3)}'::jsonb, 3)`);
s = await st(a);
ok(s.status === "reacting" && s.close_reason === null, "다시 선택 -> reacting");
const n8 = (await one(`select count(*)::int as n, max(ord)::int as m from public.item_cards where item_id='${a}'`));
ok(n8.n === 8 && n8.m === 8, "카드 8장(5 + 3)");
const old = (await one(`select count(*)::int as n from public.item_reactions r join public.item_cards c on c.id=r.card_id where c.item_id='${a}'`)).n;
ok(old === 1, "이전 반응 유지");
await fails("투표 중에는 다시 선택 못 한다", `select public.reselect_outing_item('${a}','${cards(3)}'::jsonb, 3)`, "닫힌 항목에서만");
const t2 = (await one(`select public.item_tally('${a}') as t`)).t;
ok(t2.mine_done === false, "새 카드가 생겨 내 반응이 모자라면 좋아요 수가 다시 가려진다");
const dl2 = await one(`select extract(epoch from (deadline_at - now()))/3600 as h from public.outing_items where id='${a}'`);
ok(dl2.h > 2.9 && dl2.h < 3.1, "마감 다시 3시간");

// ---- 전원 반응 -> 자동 확정(결과 하나, 기준 통과) ----
// 카드 8장. U 는 1번만 like 한 상태. 모두 8장씩 반응: U like 1·2, V like 1, W like 1 -> 카드1 3표(최다 하나, 기준 2표 이상)
await reactAll(U, a, 8, "hold", [1, 2]);
let sm = await st(a);
ok(sm.status === "reacting", "나만 다 반응해서는 안 닫힌다");
await reactAll(V, a, 8, "dislike", [1]);
sm = await st(a);
ok(sm.status === "reacting", "두 명만 반응해서는 안 닫힌다");
await reactAll(W, a, 8, "dislike", [1]);
sm = await st(a);
ok(sm.status === "confirmed" && sm.confirm_how === "auto" && sm.final_likes === 3 && sm.close_reason === "all_reacted" && sm.name === "가게1", "전원 반응 -> 자동 확정(카드1, 3표): " + JSON.stringify(sm));
const reqItems = await q(`select position, kind, status from public.outing_items where request_id='${R}' order by position`);
ok(reqItems.length === 2 && reqItems[1].status === "confirmed", "확정 항목이 코스에 붙음");

// ---- 전원 반응 -> 동률이면 닫기(만든 사람이 고른다) ----
const b = await openItem("cafe", 4, 12);
await reactAll(U, b, 4, "hold", [1]);
await reactAll(V, b, 4, "hold", [2]);
await reactAll(W, b, 4, "dislike", [1, 2]);
sm = await st(b);
ok(sm.status === "closed" && sm.close_reason === "all_reacted", "카드1·카드2가 2표로 동률 -> closed: " + JSON.stringify(sm));
await as(V);
await fails("만든 사람이 아니면 정할 수 없다", `select public.confirm_outing_item('${b}','${await cid(b, 1)}')`, "정할 수 있는 사람이 아닙니다");
await as(U);
await fails("최다가 아닌 카드", `select public.confirm_outing_item('${b}','${await cid(b, 3)}')`, "가장 많은 카드 중에서");
await sql(`select public.confirm_outing_item('${b}','${await cid(b, 2)}')`);
sm = await st(b);
ok(sm.status === "confirmed" && sm.confirm_how === "creator" && sm.final_likes === 2 && sm.name === "가게2", "동률 중 카드2를 만든 사람이 확정");

// ---- 기준 미달 + 최다 하나 -> 닫힘, 만든 사람이 최다 좋아요로 선정 ----
const c = await openItem("drink", 3, 2);
await reactAll(U, c, 3, "dislike", [3]);
await reactAll(V, c, 3, "hold"); await reactAll(W, c, 3, "dislike");
sm = await st(c);
ok(sm.status === "closed", "카드3 1표 < 기준 2표 -> closed");
await as(U);
await sql(`select public.confirm_outing_item('${c}','${await cid(c, 3)}')`);
sm = await st(c);
ok(sm.status === "confirmed" && sm.confirm_how === "creator" && sm.final_likes === 1, "기준 미달이어도 최다 좋아요로 선정 가능");

// ---- 좋아요 0개 -> 닫힘, 확정 불가, 다시 선택만 ----
const e = await openItem("restaurant", 3, 5);
await reactAll(U, e, 3, "dislike"); await reactAll(V, e, 3, "hold"); await reactAll(W, e, 3, "dislike");
sm = await st(e);
ok(sm.status === "closed", "좋아요 0개 -> closed");
await as(U);
await fails("좋아요가 없으면 선정 불가", `select public.confirm_outing_item('${e}','${await cid(e, 1)}')`, "좋아요를 받은 카드가 아직 없어요");

// ---- 학습 집계 ----
await as(V);
await fails("만든 사람이 아니면 분류 집계를 못 본다", `select public.item_group_scores('${e}')`, "볼 수 있는 항목이 아닙니다");
await as(U);
const g = (await one(`select public.item_group_scores('${e}') as g`)).g;
ok(g.length === 1 && g[0].grp === "한식" && g[0].dislikes === 6 && g[0].holds === 3 && g[0].likes === 0, "분류 집계: " + JSON.stringify(g));
await sql(`select public.reselect_outing_item('${e}','${cards(3)}'::jsonb, null)`);
s = await st(e);
ok(s.status === "reacting" && s.deadline_at === null, "마감 없이 다시 선택");

// ---- 카드 합계 한도 40장 ----
await cancel();
const f = await openItem("cafe", 20, "null");
await reactAll(U, f, 20, "dislike", [1]); await reactAll(V, f, 20, "hold"); await reactAll(W, f, 20, "hold");
await as(U);
await sql(`select public.reselect_outing_item('${f}','${cards(20)}'::jsonb, null)`);
ok((await one(`select count(*)::int as n from public.item_cards where item_id='${f}'`)).n === 40, "20 + 20 = 40장");
for (let i = 21; i <= 40; i++) await react(U, f, i, "dislike");
for (let i = 21; i <= 40; i++) await react(V, f, i, "hold");
for (let i = 21; i <= 40; i++) await react(W, f, i, "hold");
sm = await st(f);
ok(sm.status === "closed", "40장 모두 반응 -> closed (카드1 1표 < 2표)");
await as(U);
await fails("40장을 넘는 다시 선택", `select public.reselect_outing_item('${f}','${cards(1)}'::jsonb, null)`, "더 받을 후보가 없어요");

// ---- 취소(닫힌 항목) ----
await cancel();
ok((await one(`select count(*)::int as n from public.outing_items where request_id='${R}' and status in ('reacting','closed')`)).n === 0, "닫힌 항목 취소됨");

// ---- 옛 흐름 호환 ----
await as(U);
await sql(`select public.confirm_first_place('${R}')`).catch(() => {});
console.log(bad === 0 ? "\n모두 통과" : `\n실패 ${bad}건`);
process.exit(bad === 0 ? 0 : 1);
