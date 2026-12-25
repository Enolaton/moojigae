// 모임에서 나간 사람이 투표자에 남지 않는지 확인한다(open_outing_item). PGlite 로 마이그레이션을 모두 적용해 시험한다.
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
const one = async (s) => (await db.query(s)).rows[0];
const sql = (s) => db.exec(s);
const as = (u) => db.exec(`set test.uid = '${u}'`);
let bad = 0;
const ok = (c, m) => { if (!c) { bad++; console.log("실패:", m); } else console.log("OK:", m); };

const U = "11111111-1111-1111-1111-111111111111", V = "33333333-3333-3333-3333-333333333333", W = "44444444-4444-4444-4444-444444444444";
await sql(`set session_replication_role = replica;
insert into auth.users (id) values ('${U}'),('${V}'),('${W}');
insert into public.profiles (id, nickname, birth_year, consent_at) values ('${U}','u',1990,now()),('${V}','v',1990,now()),('${W}','w',1990,now());
set session_replication_role = origin;`);

// 모임 하나, 확정된 일정 하나(첫 장소까지)를 만든다. 참여자는 따로 지정할 수 있다.
let seq = 0;
async function scene(participants = [U, V, W]) {
  const n = String(++seq).padStart(12, "0");
  const G = `aaaaaaaa-0000-0000-0000-${n}`, R = `bbbbbbbb-0000-0000-0000-${n}`;
  await sql(`set session_replication_role = replica;
  insert into public.groups (id, name, type, owner_id, invite_code) values ('${G}','g','friends','${U}','code${n}');
  insert into public.group_members (group_id, user_id, role, joined_at) values ('${G}','${U}','owner',now() - interval '3 days'),('${G}','${V}','member',now() - interval '2 days'),('${G}','${W}','member',now() - interval '1 day');
  insert into public.outing_requests (id, group_id, created_by, target_date, budget_band, purposes, status) values ('${R}','${G}','${U}', current_date, 3, '{}', 'confirmed');
  insert into public.request_participants (request_id, user_id) values ${participants.map((u) => `('${R}','${u}')`).join(",")};
  insert into public.outing_items (request_id, position, kind, name, lat, lng, status) values ('${R}',1,'place','첫장소',37.5,127.0,'confirmed');
  set session_replication_role = origin;`);
  return { G, R };
}
const cards = JSON.stringify([1, 2, 3].map((i) => ({ name: `가게${i}`, address: "서울", lat: 37.5, lng: 127.0, url: `https://place.map.kakao.com/${i}` })));
const open = async (R, u = U) => (await as(u), (await one(`select public.open_outing_item('${R}','restaurant','${cards}'::jsonb) as id`)).id);
const react = async (u, item, ord, r) => {
  await as(u);
  const { id } = await one(`select id from public.item_cards where item_id='${item}' and ord=${ord}`);
  await sql(`select public.react_card('${id}','${r}')`);
};
const reactAll = async (u, item, likes = []) => { for (let i = 1; i <= 3; i++) await react(u, item, i, likes.includes(i) ? "like" : "hold"); };
const leave = async (u, G) => { await as(u); await sql(`select public.leave_group('${G}')`); };
const item = (id) => one(`select status, confirm_how, final_likes, name from public.outing_items where id='${id}'`);
const voters = async (id) => (await db.query(`select user_id from public.item_voters where item_id='${id}' order by user_id`)).rows.map((r) => r.user_id);

// (a) 이미 열린 항목의 투표자 명단과 반응은 나가도 그대로 둔다(설계: 투표자 고정, 재계산 없음).
{
  const { G, R } = await scene();
  const id = await open(R);
  await react(W, id, 2, "like");
  await leave(W, G);
  ok((await voters(id)).length === 3 && (await item(id)).status === "reacting", "열린 항목의 명단은 유지");
}

// (b) 나간 뒤에 여는 항목에는 들어가지 않는다. (d) 다시 들어오면 다음 항목의 투표자가 된다.
{
  const { G, R } = await scene();
  await leave(W, G);
  const id = await open(R);
  ok(JSON.stringify(await voters(id)) === JSON.stringify([U, V]), "나간 사람은 새 항목 투표자에서 빠짐: " + (await voters(id)).length);
  await reactAll(U, id, [1]);
  await reactAll(V, id, [1]);
  ok((await item(id)).status === "confirmed", "남은 두 명이 반응하면 확정");
  await sql(`insert into public.group_members (group_id, user_id) values ('${G}','${W}')`);
  ok((await voters(await open(R))).includes(W), "다시 들어오면 다음 항목의 투표자");
}

// (c) 유일한 참여자였던 만든 사람이 나가면, 이어받은 사람이 항목을 열고 투표자가 된다.
{
  const { G, R } = await scene([U]);
  await leave(U, G);
  const id = await open(R, V);
  ok(JSON.stringify(await voters(id)) === JSON.stringify([V]), "남은 참여자가 없으면 여는 사람이 투표자: " + (await voters(id)).length);
  await reactAll(V, id, [2]);
  ok((await item(id)).status === "confirmed", "혼자 반응해도 확정");
}

// (e) 탈퇴: 인계는 계정이 실제로 지워질 때만 일어난다.
{
  const { G, R } = await scene();
  const owner = async () => (await one(`select owner_id from public.groups where id='${G}'`)).owner_id;
  const creator = async () => (await one(`select created_by from public.outing_requests where id='${R}'`)).created_by;
  await sql(`select public.prepare_account_deletion('${U}')`);
  ok((await owner()) === U && (await creator()) === U, "삭제 전 준비 호출만으로는 넘어가지 않음");
  await sql("begin");
  await sql(`delete from auth.users where id='${U}'`);
  await sql("rollback");
  ok((await owner()) === U && (await creator()) === U, "삭제가 되돌아가면 소유자 그대로");

  // 혼자 있는 모임은 함께 지워진다.
  const S = "cccccccc-0000-0000-0000-000000000001";
  await sql(`insert into public.groups (id, name, type, owner_id, invite_code) values ('${S}','s','friends','${U}','solo1')`);
  await sql(`delete from auth.users where id='${U}'`);
  ok((await owner()) === V && (await creator()) === V, "삭제하면 가장 먼저 들어온 사람이 이어받음");
  ok((await one(`select count(*)::int as n from public.groups where id='${S}'`)).n === 0, "혼자 있던 모임은 삭제");
}

console.log(bad === 0 ? "\n모두 통과" : `\n실패 ${bad}건`);
process.exit(bad === 0 ? 0 : 1);
