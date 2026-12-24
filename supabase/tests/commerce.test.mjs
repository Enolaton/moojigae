// place_commerce_24h 뷰(최근 24시간 상권 합산)를 실제 마이그레이션 위에서 확인한다.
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

let bad = 0;
const ok = (c, m) => { if (!c) { bad++; console.log("실패:", m); } else console.log("OK:", m); };

const places = (await db.query("select id from public.places order by id limit 3")).rows.map((r) => r.id);
const [a, b, c] = places;
const cat = (lrg, mid, cnt) => ({ lrg, mid, cnt });
async function snap(place, hoursAgo, { cnt, min, max, age, cats, cmrclHoursAgo = hoursAgo }) {
  await db.query(
    `insert into public.snapshots (place_id, collected_at, cmrcl_at, pay_cnt, pay_amt_min, pay_amt_max, cmrcl_age_rate, cmrcl_by_category)
     values ($1, now() - make_interval(mins => $2), date_trunc('hour', now()) - make_interval(mins => $3), $4, $5, $6, $7, $8)`,
    [place, Math.round(hoursAgo * 60), Math.round(cmrclHoursAgo * 60), cnt, min, max, age && JSON.stringify(age), cats && JSON.stringify(cats)],
  );
}

// a: 24시간 안의 두 구간 + 같은 구간의 중복 수집 + 24시간 밖 + 상권 없는 행
await snap(a, 1, { cnt: 10, min: 100000, max: 200000, age: { 20: 100, 30: 0 }, cats: [cat("음식·음료", "한식", 8), cat("유통", "편의점", 2)] });
await snap(a, 1.5, { cnt: 10, min: 100000, max: 200000, age: { 20: 100, 30: 0 }, cats: [cat("음식·음료", "한식", 8), cat("유통", "편의점", 2)], cmrclHoursAgo: 1 });
await snap(a, 2, { cnt: 30, min: 300000, max: 500000, age: { 20: 0, 30: 100 }, cats: [cat("유통", "편의점", 30)] });
await snap(a, 30, { cnt: 1000, min: 1, max: 2, age: { 20: 100 }, cats: [cat("음식·음료", "한식", 1000)] });
await snap(a, 0.5, { cnt: null, min: null, max: null, age: null, cats: null });
// b: 상권 정보가 전혀 없다. c: 24시간 밖의 것만 있다.
await snap(b, 1, { cnt: null, min: null, max: null, age: null, cats: null });
await snap(c, 26, { cnt: 5, min: 1000, max: 2000, age: { 20: 100 }, cats: [cat("음식·음료", "한식", 5)] });

// Supabase 는 anon 에 테이블 권한을 기본으로 주지만 PGlite 에는 없어 여기서만 준다(행은 RLS 가 거른다).
await db.exec("grant usage on schema public to anon; grant select on public.snapshots to anon; set role anon");
const rows = (await db.query("select * from public.place_commerce_24h")).rows;
await db.exec("reset role");

ok(rows.length === 1 && rows[0].place_id === a, "24시간 안에 상권 정보가 있는 장소만 나온다(anon 읽기 가능)");
const r = rows[0];
ok(Number(r.pay_cnt) === 40 && Number(r.pay_amt_min) === 400000 && Number(r.pay_amt_max) === 700000, "결제 건수·금액을 더하고 같은 10분 구간은 한 번만 센다");
const cnt = Object.fromEntries(r.cmrcl_by_category.map((x) => [x.mid, Number(x.cnt)]));
ok(cnt["한식"] === 8 && cnt["편의점"] === 32, "업종별 결제 건수를 더하고 24시간 밖은 뺀다");
ok(Number(r.cmrcl_age_rate["20"]) === 25 && Number(r.cmrcl_age_rate["30"]) === 75, "연령대 비율은 결제 건수 가중 평균");

process.exit(bad ? 1 : 0);
