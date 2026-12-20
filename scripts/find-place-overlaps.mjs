// 장소 영역(places.area)이 서로 겹치는 쌍을 찾아, 작은 영역의 몇 %가 겹치는지 큰 순으로 출력한다.
// src/lib/place-overlaps.ts 의 OVERLAP_PAIRS 를 만들고 갱신할 때 쓴다(장소를 추가하거나 영역 경계를 고친 뒤에 다시 돌린다).
//
// 사용법:
//   node scripts/find-place-overlaps.mjs            # 작은 영역의 90% 이상이 겹치는 쌍만(기본)
//   node scripts/find-place-overlaps.mjs 50         # 기준을 50%로
//   node scripts/find-place-overlaps.mjs 90 --ts    # place-overlaps.ts 에 붙여 넣을 줄 모양으로
//
// 필요: .env.local 의 NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY(키는 출력하지 않는다). 읽기만 한다.
// 계산: 영역을 미터 단위로 펴고 5m 격자로 어림한다. 그래서 겹침이 100%를 조금 넘게 나올 수 있다.

import { readFileSync } from "node:fs";

const threshold = Number(process.argv[2] ?? 90);
const asTs = process.argv.includes("--ts");
const CELL = 5; // 격자 한 칸(m)
const MIN_OVERLAP_M2 = 100; // 이보다 작게 닿는 쌍은 무시한다

const env = {};
for (const line of readFileSync(".env.local", "utf8").split(/\r?\n/)) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}
const base = env.NEXT_PUBLIC_SUPABASE_URL + "/rest/v1/";
const headers = { apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: "Bearer " + env.SUPABASE_SERVICE_ROLE_KEY };

// PostGIS 가 REST 로 돌려주는 EWKB(16진수) MultiPolygon → [폴리곤][고리][점 [경도, 위도]]
function parseMultiPolygon(hex) {
  const b = Buffer.from(hex, "hex");
  let o = 0;
  const little = b[o++] === 1;
  const u32 = () => {
    const v = little ? b.readUInt32LE(o) : b.readUInt32BE(o);
    o += 4;
    return v;
  };
  const f64 = () => {
    const v = little ? b.readDoubleLE(o) : b.readDoubleBE(o);
    o += 8;
    return v;
  };
  const type = u32();
  if (type & 0x20000000) u32(); // SRID
  const polygons = [];
  for (let n = u32(), i = 0; i < n; i++) {
    o++; // 폴리곤의 바이트 순서
    u32(); // 폴리곤의 타입
    const rings = [];
    for (let rn = u32(), r = 0; r < rn; r++) {
      const ring = [];
      for (let pn = u32(), p = 0; p < pn; p++) ring.push([f64(), f64()]);
      rings.push(ring);
    }
    polygons.push(rings);
  }
  return polygons;
}

// 서울 위도(37.55°) 근처에서 경도·위도 1°를 미터로 바꾼다.
const KX = 111.32 * Math.cos((37.55 * Math.PI) / 180) * 1000;
const KY = 110.57 * 1000;
const toMeters = (polys) => polys.map((rings) => rings.map((ring) => ring.map(([x, y]) => [x * KX, y * KY])));

const ringArea = (ring) => {
  let s = 0;
  for (let i = 0; i < ring.length - 1; i++) s += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
  return Math.abs(s) / 2;
};
const area = (polys) => polys.reduce((sum, rings) => sum + rings.reduce((a, ring, i) => a + (i === 0 ? ringArea(ring) : -ringArea(ring)), 0), 0);

const inRing = (x, y, ring) => {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    if (ring[i][1] > y !== ring[j][1] > y && x < ((ring[j][0] - ring[i][0]) * (y - ring[i][1])) / (ring[j][1] - ring[i][1]) + ring[i][0]) inside = !inside;
  }
  return inside;
};
const inside = (x, y, polys) => polys.some((rings) => inRing(x, y, rings[0]) && !rings.slice(1).some((hole) => inRing(x, y, hole)));

const bbox = (polys) => {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const rings of polys) for (const [x, y] of rings[0]) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  return [x0, y0, x1, y1];
};
const bboxesTouch = (a, b) => !(a[0] >= b[2] || b[0] >= a[2] || a[1] >= b[3] || b[1] >= a[3]);

// 두 영역이 겹치는 넓이(㎡): 겹치는 상자 안을 격자로 훑어 두 영역 안에 모두 드는 칸을 센다.
function intersectionM2(a, b) {
  const x0 = Math.max(a.bb[0], b.bb[0]), y0 = Math.max(a.bb[1], b.bb[1]);
  const x1 = Math.min(a.bb[2], b.bb[2]), y1 = Math.min(a.bb[3], b.bb[3]);
  if (x0 >= x1 || y0 >= y1) return 0;
  let cells = 0;
  for (let x = x0 + CELL / 2; x < x1; x += CELL) for (let y = y0 + CELL / 2; y < y1; y += CELL) if (inside(x, y, a.poly) && inside(x, y, b.poly)) cells++;
  return cells * CELL * CELL;
}

const res = await fetch(base + "places?select=id,area_cd,area_nm,area&order=id", { headers });
if (!res.ok) {
  console.error("places 를 읽지 못했어요: HTTP " + res.status);
  process.exit(1);
}
const places = (await res.json())
  .filter((p) => p.area)
  .map((p) => {
    const poly = toMeters(parseMultiPolygon(p.area));
    return { cd: p.area_cd, name: p.area_nm, poly, bb: bbox(poly), m2: area(poly) };
  });

const pairs = [];
for (let i = 0; i < places.length; i++) {
  for (let j = i + 1; j < places.length; j++) {
    if (!bboxesTouch(places[i].bb, places[j].bb)) continue;
    const it = intersectionM2(places[i], places[j]);
    if (it < MIN_OVERLAP_M2) continue;
    const [small, large] = places[i].m2 <= places[j].m2 ? [places[i], places[j]] : [places[j], places[i]];
    pairs.push({ small, large, pct: Math.round((it / small.m2) * 100) });
  }
}
pairs.sort((x, y) => y.pct - x.pct);

const hit = pairs.filter((p) => p.pct >= threshold);
console.error(`장소 ${places.length}곳 · 겹치는 쌍 ${pairs.length} · 작은 영역의 ${threshold}% 이상 ${hit.length}쌍`);
for (const p of hit) {
  if (asTs) console.log(`  ["${p.large.cd}", "${p.small.cd}"], // ${p.large.name} ⊃ ${p.small.name} (${p.pct}%)`);
  else console.log(`${String(p.pct).padStart(3)}%  ${p.large.cd} ${p.large.name} ⊃ ${p.small.cd} ${p.small.name}`);
}
