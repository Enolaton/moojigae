// 혼잡도 추정(src/lib/congestion-profile.ts)의 사후 검증. 쌓인 기록(congestion_hourly)을 읽기만 한다.
// 각 날짜를 "그 전 날까지의 기록"으로 예측해 실제 구간 평균과 비교한다.
// 실행: node --env-file=.env.local --experimental-strip-types scripts/congestion-backtest.ts
import { createClient } from "@supabase/supabase-js";
import { dowOf, estimateFromDays, HALF_LIFE_DAYS, SHRINK_DAYS } from "../src/lib/congestion-profile.ts";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
if (!url || !key) throw new Error("NEXT_PUBLIC_SUPABASE_URL / ANON_KEY 가 필요해요");
const db = createClient(url, key);

const WINDOWS = [[10, 11, 12, 13], [14, 15, 16, 17], [18, 19, 20, 21]];
type Row = { place_id: number; day: string; hour: number; idx_a: number | null; idx_b: number | null };

const rows: Row[] = [];
for (let from = 0; ; from += 1000) {
  const { data, error } = await db.from("congestion_hourly").select("place_id, day, hour, idx_a, idx_b").order("day").order("place_id").order("hour").range(from, from + 999);
  if (error) throw new Error(error.message);
  rows.push(...(data as Row[]));
  if (data.length < 1000) break;
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const rmse = (xs: number[]) => Math.sqrt(mean(xs.map((x) => x * x)));
const levelIdx = (avg: number) => Math.min(3, Math.max(0, Math.round(avg)));
const days = [...new Set(rows.map((r) => r.day))].sort();
console.log(`기록 ${rows.length}행, ${days[0]} ~ ${days.at(-1)} (${days.length}일)`);

for (const hours of WINDOWS) {
  // 장소별 (날짜 → 구간 평균). 구간의 절반 이상이 관측된 날만 센다.
  const byPlace = new Map<number, Map<string, number[]>>();
  for (const r of rows) {
    if (!hours.includes(r.hour)) continue;
    const vals = [r.idx_a, r.idx_b].filter((v): v is number => v !== null);
    if (vals.length === 0) continue;
    const m = byPlace.get(r.place_id) ?? new Map<string, number[]>();
    m.set(r.day, [...(m.get(r.day) ?? []), mean(vals)]);
    byPlace.set(r.place_id, m);
  }
  const err = { model: [] as number[], allDays: [] as number[], lastSame: [] as number[], calm: [] as number[] };
  const exact = { model: 0, allDays: 0, lastSame: 0, calm: 0 };
  let busy = 0;
  for (const m of byPlace.values()) {
    const series = [...m.entries()].filter(([, v]) => v.length * 2 >= hours.length).map(([day, v]) => ({ day, v: mean(v) })).sort((a, b) => a.day.localeCompare(b.day));
    for (let i = 1; i < series.length; i++) {
      const target = series[i]!;
      const past = series.slice(0, i);
      const same = past.filter((d) => dowOf(d.day) === dowOf(target.day));
      if (same.length === 0) continue;
      const prior = mean(past.map((d) => d.v));
      const preds = {
        model: estimateFromDays(same, prior, target.day)!.avg,
        allDays: prior,
        lastSame: same.at(-1)!.v,
        calm: 0,
      };
      const targetLvl = levelIdx(target.v);
      for (const k of ["model", "allDays", "lastSame", "calm"] as const) {
        err[k].push(Math.abs(preds[k] - target.v));
        if (levelIdx(preds[k]) === targetLvl) exact[k]++;
      }
      if (target.v >= 1) busy++;
    }
  }
  const n = err.model.length;
  console.log(`\n${hours[0]}~${hours.at(-1)! + 1}시: 예측 ${n}건(실제 '보통' 이상 ${n ? ((busy / n) * 100).toFixed(0) : 0}%)`);
  if (n === 0) continue;
  const pct = (k: keyof typeof exact) => `${((exact[k] / n) * 100).toFixed(1)}%`;
  console.log(`  지금 모델(반감기 ${HALF_LIFE_DAYS}일, 수축 ${SHRINK_DAYS}) MAE ${mean(err.model).toFixed(3)} · RMSE ${rmse(err.model).toFixed(3)} · 단계일치 ${pct("model")}`);
  console.log(`  비교(MAE/RMSE/일치): 요일무시 ${mean(err.allDays).toFixed(3)}/${rmse(err.allDays).toFixed(3)}/${pct("allDays")} · 지난같은요일 ${mean(err.lastSame).toFixed(3)}/${rmse(err.lastSame).toFixed(3)}/${pct("lastSame")} · 늘'여유' ${mean(err.calm).toFixed(3)}/${rmse(err.calm).toFixed(3)}/${pct("calm")}`);
}
