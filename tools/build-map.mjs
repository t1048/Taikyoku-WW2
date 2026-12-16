// 地図の生成: node tools/build-map.mjs（npm run map）
// 入力: world-atlas の国境（Natural Earth）＋ src/data/{countries,regions,seaLinks,regionSources}.ts
// 出力: src/data/generated/map.json（MapShapes）。検査に失敗したら終了コード 1。
// 手順は docs/design/map.md §2。格子（0.1 度）に「どの地域か」を塗り、境界をたどって共有の線を作る。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import * as topojson from 'topojson-client';
import { countries } from '../src/data/countries.ts';
import { regions } from '../src/data/regions.ts';
import { seaLinks } from '../src/data/seaLinks.ts';
import { countryRegions, landFilter, extraSeeds, tinyRegions } from '../src/data/regionSources.ts';
import { targets } from './country-targets.mjs';
import { requiredRegions, forbiddenLandPairs } from './map-checks.mjs';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outFile = path.join(root, 'src/data/generated/map.json');

// ───────── 定数 ─────────
const W = 3600;                       // 経度 -30〜330 度（0.1 度 = 1 単位）
const LON_CUT = -30;
const LAT_TOP = 78, LAT_BOT = -56;
const UNIT = 10;                      // 1 度 = 10 単位
const MIN_AREA = 12;                  // これ未満の島は捨てる（地域の唯一のポリゴンを除く）
const SMOOTH_PASSES = 1;              // 線ごとの軽い平滑化
const SIMPLIFY_EPS = 0.85;            // 間引きの許容（単位）
const MIN_SEG = 2;                    // 最小の線分
const NEIGHBOR_MIN = 8;               // 隣接とみなす共有の境界の長さ（単位）
const MAX_VERTS = 45000;
const MAX_BYTES = 900 * 1024;

const miller = (lat) => UNIT * (180 / Math.PI) * 1.25 * Math.log(Math.tan(Math.PI / 4 + 0.4 * lat * Math.PI / 180));
const Y0 = miller(LAT_TOP);
const H = Math.round(Y0 - miller(LAT_BOT));
const wrapLon = (lon) => (lon < LON_CUT ? lon + 360 : lon);
const proj = (lon, lat) => [(wrapLon(lon) - LON_CUT) * UNIT, Y0 - miller(lat)];

const errors = [];
const warns = [];
const fail = (m) => errors.push(m);

// ───────── 表の基本検査 ─────────
const countryIds = new Set(countries.map((c) => c.id));
if (countries.length !== 61) fail(`国が 61 件でない: ${countries.length}`);
const regionIdx = new Map();
regions.forEach((r, i) => {
  if (regionIdx.has(r.id)) fail(`地域 id が重複: ${r.id}`);
  regionIdx.set(r.id, i);
  if (!/^[a-z0-9_]+$/.test(r.id)) fail(`id の文字が不正: ${r.id}`);
  if (!countryIds.has(r.owner)) fail(`${r.id}: owner が実在しない ${r.owner}`);
  if (r.core !== null && r.core !== r.owner) fail(`${r.id}: core が owner と違う`);
  if (r.name.length > 8) fail(`${r.id}: name が 8 字を超える`);
});
for (const id of requiredRegions) if (!regionIdx.has(id)) fail(`必須の地域がない: ${id}`);
for (const [name, ids] of Object.entries(countryRegions)) for (const id of ids) if (!regionIdx.has(id)) fail(`regionSources: ${name} の ${id} が実在しない`);
for (const [id, pts] of Object.entries(extraSeeds)) if (!regionIdx.has(id)) fail(`extraSeeds: ${id} が実在しない`);
const regionCountries = new Map(); // 地域 id → その地域に陸を渡す近代国
for (const [name, ids] of Object.entries(countryRegions)) for (const id of ids) {
  if (!regionCountries.has(id)) regionCountries.set(id, new Set());
  regionCountries.get(id).add(name);
}
for (const r of regions) if (!regionCountries.has(r.id)) fail(`${r.id}: どの近代国にも割り当てられていない`);

// 国ごとの首都・所有
const regionsByOwner = new Map(countries.map((c) => [c.id, []]));
for (const r of regions) regionsByOwner.get(r.owner)?.push(r);
for (const c of countries) {
  const own = regionsByOwner.get(c.id);
  if (own.length === 0) fail(`${c.id}: 地域が 1 つもない`);
  const cap = regions[regionIdx.get(c.capital)];
  if (!cap) fail(`${c.id}: 首都 ${c.capital} が実在しない`);
  else if (cap.owner !== c.id || cap.core !== c.id) fail(`${c.id}: 首都 ${c.capital} が自国の本土でない (owner ${cap.owner}, core ${cap.core})`);
}
// 海路の参照
const seen = new Set();
for (const l of seaLinks) {
  if (!regionIdx.has(l.a) || !regionIdx.has(l.b)) fail(`海路の参照が実在しない: ${l.a}-${l.b}`);
  if (l.a === l.b) fail(`海路が同じ地域: ${l.a}`);
  const k = [l.a, l.b].sort().join('|');
  if (seen.has(k)) fail(`海路の重複: ${k}`);
  seen.add(k);
}
if (errors.length) finish(); // 参照が壊れていると先に進めない

// ───────── 入力の読み込みと格子への塗り ─────────
const topo = JSON.parse(fs.readFileSync(require.resolve('world-atlas/countries-50m.json'), 'utf8'));
const features = topojson.feature(topo, topo.objects.countries).features;

function unwrapRing(ring) {
  const out = [];
  let prev = ring[0][0], off = 0;
  for (let i = 0; i < ring.length; i++) {
    const lon = ring[i][0];
    if (i > 0) { const d = lon - prev; if (d > 180) off -= 360; else if (d < -180) off += 360; }
    prev = lon;
    out.push([lon + off, ring[i][1]]);
  }
  return out;
}
const meanLon = (ring) => ring.reduce((s, p) => s + p[0], 0) / ring.length;
const meanLat = (ring) => ring.reduce((s, p) => s + p[1], 0) / ring.length;

/** ポリゴン（リングの配列）→ 投影後のリング（日付変更線・西経 30 度の処理込み）。範囲外の海外領は null */
function projectPolygon(poly, filter) {
  const rings = poly.map(unwrapRing);
  const outerMean = meanLon(rings[0]);
  if (filter) {
    const lon = outerMean > 180 ? outerMean - 360 : outerMean < -180 ? outerMean + 360 : outerMean;
    const lat = meanLat(rings[0]);
    if (lon < filter[0] || lon > filter[2] || lat < filter[1] || lat > filter[3]) return null;
  }
  const shift = outerMean < LON_CUT ? 360 : 0;
  return rings.map((ring, idx) => {
    let k = shift;
    if (idx > 0) { // 穴は外周の近くに合わせる
      const m = meanLon(ring);
      k = shift + Math.round((outerMean - m) / 360) * 360;
    }
    return ring.map(([lon, lat]) => [(lon + k - LON_CUT) * UNIT, Y0 - miller(lat)]);
  });
}

/** リング群を evenodd で格子に塗る（セル中心で判定） */
function fillRings(rings, grid, value) {
  const rows = new Map();
  for (const ring of rings) {
    const n = ring.length;
    for (let i = 0; i < n; i++) {
      const p = ring[i], q = ring[(i + 1) % n];
      if (p[1] === q[1]) continue;
      const [ya, yb] = p[1] < q[1] ? [p[1], q[1]] : [q[1], p[1]];
      const k0 = Math.max(0, Math.ceil(ya - 0.5)), k1 = Math.min(H - 1, Math.ceil(yb - 0.5) - 1);
      for (let k = k0; k <= k1; k++) {
        const x = p[0] + (k + 0.5 - p[1]) * (q[0] - p[0]) / (q[1] - p[1]);
        let arr = rows.get(k);
        if (!arr) rows.set(k, (arr = []));
        arr.push(x);
      }
    }
  }
  for (const [k, xs] of rows) {
    xs.sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const ix0 = Math.max(0, Math.ceil(xs[i] - 0.5)), ix1 = Math.min(W - 1, Math.ceil(xs[i + 1] - 0.5) - 1);
      for (let ix = ix0; ix <= ix1; ix++) grid[k * W + ix] = value;
    }
  }
}

const cg = new Uint16Array(W * H); // 近代国の番号 + 1
const cgNames = [];
for (const f of features) {
  const name = f.properties.name;
  if (!countryRegions[name]) continue;
  const idx = cgNames.length + 1;
  cgNames.push(name);
  const geom = f.geometry;
  const polys = geom.type === 'Polygon' ? [geom.coordinates] : geom.coordinates;
  const filter = landFilter[name] ?? null;
  for (const poly of polys) {
    const pr = projectPolygon(poly, filter);
    if (pr) fillRings(pr, cg, idx);
  }
}
for (const name of Object.keys(countryRegions)) if (!cgNames.includes(name)) warns.push(`world-atlas にない近代国名: ${name}`);

// ───────── 地域への割り当て（最も近い基点） ─────────
const seedsOf = (r) => [[r.lon, r.lat], ...(extraSeeds[r.id] ?? [])].map(([lo, la]) => proj(lo, la));
const lg = new Uint16Array(W * H); // 地域の番号 + 1（0 = 海）
{
  const seedCache = new Map();
  const candSeeds = (name) => {
    if (seedCache.has(name)) return seedCache.get(name);
    const list = [];
    for (const id of countryRegions[name]) {
      const ri = regionIdx.get(id);
      for (const [x, y] of seedsOf(regions[ri])) list.push([x, y, ri + 1]);
    }
    seedCache.set(name, list);
    return list;
  };
  const lists = cgNames.map(candSeeds);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const ci = cg[y * W + x];
      if (!ci) continue;
      const list = lists[ci - 1];
      let best = 1e18, bi = 0;
      const cx = x + 0.5, cy = y + 0.5;
      for (let s = 0; s < list.length; s++) {
        const dx = list[s][0] - cx, dy = list[s][1] - cy;
        const d = dx * dx + dy * dy;
        if (d < best) { best = d; bi = list[s][2]; }
      }
      lg[y * W + x] = bi;
    }
  }
}

// ───────── 後始末: 小さな島・湖・消えた地域 ─────────
const cellOf = (xy) => [Math.min(W - 1, Math.max(0, Math.floor(xy[0]))), Math.min(H - 1, Math.max(0, Math.floor(xy[1])))];

/** 8 連結の成分を求める。comp[i] = 成分番号（0 = 対象外）。 sizes[c] = 面積 */
function components(label, connectivity8) {
  const comp = new Int32Array(W * H);
  const sizes = [0];
  const owner = [0];
  const stack = new Int32Array(W * H);
  for (let i = 0; i < W * H; i++) {
    if (!label[i] || comp[i]) continue;
    const id = sizes.length;
    const lab = label[i];
    let sp = 0, n = 0;
    stack[sp++] = i; comp[i] = id;
    while (sp) {
      const j = stack[--sp];
      n++;
      const x = j % W, y = (j - x) / W;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue;
          if (!connectivity8 && dx && dy) continue;
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          const k = ny * W + nx;
          if (label[k] === lab && !comp[k]) { comp[k] = id; stack[sp++] = k; }
        }
      }
    }
    sizes.push(n); owner.push(lab);
  }
  return { comp, sizes, owner };
}

// 内陸の小さな海（湖のような穴）を埋める
{
  const sea = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) sea[i] = lg[i] ? 0 : 1;
  const seen = new Uint8Array(W * H);
  const stack = new Int32Array(W * H);
  for (let i = 0; i < W * H; i++) {
    if (!sea[i] || seen[i]) continue;
    let sp = 0; const members = [];
    let touchesEdge = false;
    stack[sp++] = i; seen[i] = 1;
    while (sp) {
      const j = stack[--sp];
      members.push(j);
      const x = j % W, y = (j - x) / W;
      if (x === 0 || y === 0 || x === W - 1 || y === H - 1) touchesEdge = true;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const k = ny * W + nx;
        if (sea[k] && !seen[k]) { seen[k] = 1; stack[sp++] = k; }
      }
    }
    if (!touchesEdge && members.length < 10) {
      const count = new Map();
      for (const j of members) {
        const x = j % W, y = (j - x) / W;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          const l = lg[ny * W + nx];
          if (l) count.set(l, (count.get(l) ?? 0) + 1);
        }
      }
      let bl = 0, bc = 0;
      for (const [l, c] of count) if (c > bc) { bc = c; bl = l; }
      for (const j of members) lg[j] = bl;
    }
  }
}

// 地域ごとの成分: 面積 MIN_AREA 未満は捨てる（唯一なら残して tiny）
const tinySet = new Set();
{
  // 小島だけの地域: 本来の島は消して、基点に印（菱形）を置く
  for (const id of tinyRegions) {
    const i = regionIdx.get(id);
    for (let k = 0; k < W * H; k++) if (lg[k] === i + 1) lg[k] = 0;
    const [sx, sy] = cellOf(proj(regions[i].lon, regions[i].lat));
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      if (Math.abs(dx) + Math.abs(dy) > 2) continue;
      lg[(sy + dy) * W + sx + dx] = i + 1;
    }
    tinySet.add(i);
  }
  // 陸のない地域は、基点に小さな菱形を置く
  const present = new Uint8Array(regions.length + 1);
  for (let i = 0; i < W * H; i++) present[lg[i]] = 1;
  regions.forEach((r, i) => {
    if (present[i + 1]) return;
    const [sx, sy] = cellOf(proj(r.lon, r.lat));
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      if (Math.abs(dx) + Math.abs(dy) > 2) continue;
      const nx = sx + dx, ny = sy + dy;
      if (nx >= 0 && ny >= 0 && nx < W && ny < H && !lg[ny * W + nx]) lg[ny * W + nx] = i + 1;
    }
    warns.push(`${r.id}: 陸が残らないため基点に小さな印を置いた（tiny）`);
  });
  const { comp, sizes, owner } = components(lg, true);
  const largest = new Map();
  for (let c = 1; c < sizes.length; c++) {
    const o = owner[c];
    if (!largest.has(o) || sizes[c] > sizes[largest.get(o)]) largest.set(o, c);
  }
  const drop = new Uint8Array(sizes.length);
  for (let c = 1; c < sizes.length; c++) {
    const keep = sizes[c] >= MIN_AREA || largest.get(owner[c]) === c;
    if (!keep) drop[c] = 1;
    if (largest.get(owner[c]) === c && sizes[c] < MIN_AREA) tinySet.add(owner[c] - 1);
  }
  for (let i = 0; i < W * H; i++) if (comp[i] && drop[comp[i]]) lg[i] = 0;
}

// 基点が自領域の陸にあること（TODO3: 基点が割り当てた近代国の陸にある）
regions.forEach((r, i) => {
  const [sx, sy] = cellOf(proj(r.lon, r.lat));
  const k = sy * W + sx;
  if (lg[k] !== i + 1) {
    // 近くの自領域の陸を探して、直し方を示す
    let best = null;
    for (let rad = 1; rad <= 40 && !best; rad++) {
      for (let dy = -rad; dy <= rad && !best; dy++) for (let dx = -rad; dx <= rad; dx++) {
        const nx = sx + dx, ny = sy + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        if (lg[ny * W + nx] === i + 1) { best = [nx, ny]; break; }
      }
    }
    const hint = best ? ` 近い自領域の陸: lon ${(best[0] / UNIT + LON_CUT + 0.05).toFixed(2)} lat ${(() => { let lo = LAT_BOT, hi = LAT_TOP; for (let t = 0; t < 40; t++) { const m = (lo + hi) / 2; if (Y0 - miller(m) > best[1] + 0.5) lo = m; else hi = m; } return ((lo + hi) / 2).toFixed(2); })()}` : '';
    fail(`${r.id}: 基点 (${r.lon}, ${r.lat}) が割り当てた近代国の陸にない（所属 ${lg[k] ? regions[lg[k] - 1].id : '海'}）。${hint}`);
  }
});

// ───────── 境界線（共有の線）を作る ─────────
const VW = W + 1;
const V = VW * (H + 1);
const get = (x, y) => (x < 0 || y < 0 || x >= W || y >= H ? 0 : lg[y * W + x]);
const eS = [], eE = [], eA = [], eB = [];
function addEdge(sx, sy, ex, ey, a, b) {
  eS.push(sy * VW + sx); eE.push(ey * VW + ex); eA.push(a); eB.push(b);
}
for (let y = -1; y < H; y++) {
  for (let x = -1; x < W; x++) {
    const a = get(x, y);
    // 縦の境界: (x, y) | (x+1, y)  — 頂点 (x+1, y) 〜 (x+1, y+1)
    if (y >= 0) {
      const b = get(x + 1, y);
      if (a !== b) {
        if (a < b) addEdge(x + 1, y, x + 1, y + 1, a, b);   // a が左: その右辺を下向き
        else addEdge(x + 1, y + 1, x + 1, y, b, a);         // b が右: その左辺を上向き
      }
    }
    // 横の境界: (x, y) / (x, y+1) — 頂点 (x, y+1) 〜 (x+1, y+1)
    if (x >= 0) {
      const b = get(x, y + 1);
      if (a !== b) {
        if (a < b) addEdge(x + 1, y + 1, x, y + 1, a, b);   // a が上: その下辺を左向き
        else addEdge(x, y + 1, x + 1, y + 1, b, a);         // b が下: その上辺を右向き
      }
    }
  }
}
const E = eS.length;
const outdeg = new Uint8Array(V), indeg = new Uint8Array(V);
const firstOut = new Int32Array(V).fill(-1);
const nextOut = new Int32Array(E).fill(-1);
for (let e = 0; e < E; e++) {
  outdeg[eS[e]]++; indeg[eE[e]]++;
  nextOut[e] = firstOut[eS[e]]; firstOut[eS[e]] = e;
}
const visited = new Uint8Array(E);
const chains = []; // { a, b, pts:[x,y,...], closed, len }
function trace(e0) {
  const pts = [];
  let e = e0;
  const startV = eS[e0];
  pts.push(startV % VW, Math.floor(startV / VW));
  let len = 0;
  for (;;) {
    visited[e] = 1; len++;
    const v = eE[e];
    pts.push(v % VW, Math.floor(v / VW));
    if (v === startV) { return { a: eA[e0], b: eB[e0], pts, closed: true, len }; }
    if (!(indeg[v] === 1 && outdeg[v] === 1)) return { a: eA[e0], b: eB[e0], pts, closed: false, len };
    e = firstOut[v];
    if (visited[e]) return { a: eA[e0], b: eB[e0], pts, closed: false, len }; // 異常（来ないはず）
  }
}
for (let v = 0; v < V; v++) {
  if (outdeg[v] === 0 || (indeg[v] === 1 && outdeg[v] === 1)) continue;
  for (let e = firstOut[v]; e >= 0; e = nextOut[e]) if (!visited[e]) chains.push(trace(e));
}
for (let e = 0; e < E; e++) if (!visited[e]) chains.push(trace(e)); // 結び目のない輪

// ───────── 線ごとの平滑化と間引き ─────────
function smooth(pts, closed) {
  const n = pts.length / 2;
  let cur = Float64Array.from(pts);
  for (let pass = 0; pass < SMOOTH_PASSES; pass++) {
    const nxt = Float64Array.from(cur);
    const m = closed ? n - 1 : n; // 閉じた線は最後の点が始点と同じ
    for (let i = 0; i < m; i++) {
      if (!closed && (i === 0 || i === n - 1)) continue;
      const ip = closed ? (i - 1 + m) % m : i - 1, inx = closed ? (i + 1) % m : i + 1;
      nxt[2 * i] = 0.25 * cur[2 * ip] + 0.5 * cur[2 * i] + 0.25 * cur[2 * inx];
      nxt[2 * i + 1] = 0.25 * cur[2 * ip + 1] + 0.5 * cur[2 * i + 1] + 0.25 * cur[2 * inx + 1];
    }
    if (closed) { nxt[2 * (n - 1)] = nxt[0]; nxt[2 * (n - 1) + 1] = nxt[1]; }
    cur = nxt;
  }
  return cur;
}
function dpKeep(p, lo, hi, eps, keep) {
  // 反復版 Douglas-Peucker。p は [x0,y0,...]。lo..hi は点の添字（両端は残す）
  const st = [[lo, hi]];
  while (st.length) {
    const [a, b] = st.pop();
    if (b <= a + 1) continue;
    const ax = p[2 * a], ay = p[2 * a + 1], bx = p[2 * b], by = p[2 * b + 1];
    const dx = bx - ax, dy = by - ay;
    const L2 = dx * dx + dy * dy;
    let md = -1, mi = -1;
    for (let i = a + 1; i < b; i++) {
      let d;
      if (L2 === 0) d = Math.hypot(p[2 * i] - ax, p[2 * i + 1] - ay);
      else d = Math.abs((p[2 * i] - ax) * dy - (p[2 * i + 1] - ay) * dx) / Math.sqrt(L2);
      if (d > md) { md = d; mi = i; }
    }
    if (md > eps) { keep[mi] = 1; st.push([a, mi], [mi, b]); }
  }
}
function simplifyChain(ch) {
  const raw = ch.pts;
  const n = raw.length / 2;
  const orig = () => raw.slice();
  if (n <= 9 && !ch.closed) return orig();
  if (ch.closed && ch.len <= 16) return orig(); // 小さな輪はそのまま
  const p = smooth(raw, ch.closed);
  const keep = new Uint8Array(n);
  keep[0] = 1; keep[n - 1] = 1;
  if (ch.closed) {
    let far = 1, fd = -1;
    for (let i = 1; i < n - 1; i++) { const d = Math.hypot(p[2 * i] - p[0], p[2 * i + 1] - p[1]); if (d > fd) { fd = d; far = i; } }
    keep[far] = 1;
    dpKeep(p, 0, far, SIMPLIFY_EPS, keep); dpKeep(p, far, n - 1, SIMPLIFY_EPS, keep);
  } else {
    dpKeep(p, 0, n - 1, SIMPLIFY_EPS, keep);
    // 2 点に潰れた線は、最も離れた点を 1 つ残す（小さな輪が面積 0 にならないように）
    if (keep.reduce((a, b) => a + b, 0) === 2 && n >= 4) {
      const dx = p[2 * (n - 1)] - p[0], dy = p[2 * (n - 1) + 1] - p[1], L = Math.hypot(dx, dy) || 1;
      let md = -1, mi = -1;
      for (let i = 1; i < n - 1; i++) { const d = Math.abs((p[2 * i] - p[0]) * dy - (p[2 * i + 1] - p[1]) * dx) / L; if (d > md) { md = d; mi = i; } }
      if (md >= 0.4) keep[mi] = 1;
    }
  }
  let idx = [];
  for (let i = 0; i < n; i++) if (keep[i]) idx.push(i);
  // 最小の線分
  const out = [idx[0]];
  for (let k = 1; k < idx.length; k++) {
    const i = idx[k], last = out[out.length - 1];
    const d = Math.hypot(p[2 * i] - p[2 * last], p[2 * i + 1] - p[2 * last + 1]);
    if (k === idx.length - 1) {
      if (d < MIN_SEG && out.length > 1) out.pop();
      out.push(i);
    } else if (d >= MIN_SEG) out.push(i);
  }
  const res = [];
  for (const i of out) {
    // 端点は元の整数座標のまま（両側で一致させる）。内側の点は丸める
    const isEnd = i === 0 || i === n - 1;
    const x = isEnd ? raw[2 * i] : Math.round(p[2 * i]);
    const y = isEnd ? raw[2 * i + 1] : Math.round(p[2 * i + 1]);
    const L = res.length;
    if (L >= 2 && res[L - 2] === x && res[L - 1] === y) continue;
    res.push(x, y);
  }
  if (ch.closed) {
    if (res.length < 8) return orig(); // 4 点未満（始点の繰り返しを含む）なら崩れるので元のまま
  } else if (res.length < 4) return orig();
  return res;
}
for (const ch of chains) ch.line = simplifyChain(ch);

// ───────── 地域ごとの輪（リング）を組む ─────────
const ptKey = (x, y) => y * VW + x;
const rings = regions.map(() => []);
{
  const pieces = regions.map(() => []);
  for (const ch of chains) {
    // a 側は時計回り（そのまま）、b 側は逆向き
    if (ch.a) pieces[ch.a - 1].push({ line: ch.line, rev: false });
    if (ch.b) pieces[ch.b - 1].push({ line: ch.line, rev: true });
  }
  pieces.forEach((list, ri) => {
    const info = list.map((pc) => {
      const L = pc.line, n = L.length / 2;
      const a = pc.rev ? n - 1 : 0, z = pc.rev ? 0 : n - 1;
      return { pc, sKey: ptKey(L[2 * a], L[2 * a + 1]), eKey: ptKey(L[2 * z], L[2 * z + 1]) };
    });
    const byStart = new Map();
    info.forEach((it, i) => { if (!byStart.has(it.sKey)) byStart.set(it.sKey, []); byStart.get(it.sKey).push(i); });
    const used = new Uint8Array(info.length);
    for (let i0 = 0; i0 < info.length; i0++) {
      if (used[i0]) continue;
      const ring = [];
      let cur = i0;
      const startKey = info[i0].sKey;
      for (;;) {
        used[cur] = 1;
        const { pc } = info[cur];
        const L = pc.line, n = L.length / 2;
        for (let k = 0; k < n - 1; k++) {
          const idx = pc.rev ? n - 1 - k : k;
          ring.push(L[2 * idx], L[2 * idx + 1]);
        }
        const ek = info[cur].eKey;
        if (ek === startKey) break;
        const cands = byStart.get(ek)?.filter((j) => !used[j]) ?? [];
        if (!cands.length) { fail(`${regions[ri].id}: 輪が閉じない`); break; }
        cur = cands[0];
      }
      if (ring.length >= 6) rings[ri].push(ring);
      else fail(`${regions[ri].id}: 頂点が 3 つ未満の輪 ${JSON.stringify(ring)}`);
    }
  });
}

// ───────── ラベル（縁から最も遠い点） ─────────
const dist = new Int32Array(W * H);
{
  const INF = 1 << 28;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const l = lg[y * W + x];
    if (!l) { dist[y * W + x] = 0; continue; }
    const edge = get(x - 1, y) !== l || get(x + 1, y) !== l || get(x, y - 1) !== l || get(x, y + 1) !== l;
    dist[y * W + x] = edge ? 3 : INF;
  }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x; if (dist[i] === 0) continue;
    let d = dist[i];
    if (x > 0) d = Math.min(d, dist[i - 1] + 3);
    if (y > 0) {
      d = Math.min(d, dist[i - W] + 3);
      if (x > 0) d = Math.min(d, dist[i - W - 1] + 4);
      if (x < W - 1) d = Math.min(d, dist[i - W + 1] + 4);
    }
    dist[i] = d;
  }
  for (let y = H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) {
    const i = y * W + x; if (dist[i] === 0) continue;
    let d = dist[i];
    if (x < W - 1) d = Math.min(d, dist[i + 1] + 3);
    if (y < H - 1) {
      d = Math.min(d, dist[i + W] + 3);
      if (x < W - 1) d = Math.min(d, dist[i + W + 1] + 4);
      if (x > 0) d = Math.min(d, dist[i + W - 1] + 4);
    }
    dist[i] = d;
  }
}
const { comp: comp4, sizes: size4, owner: owner4 } = components(lg, true);
const bestCell = regions.map(() => ({ d: -1, i: -1 }));
const largest4 = new Map();
for (let c = 1; c < size4.length; c++) {
  const o = owner4[c];
  if (!largest4.has(o) || size4[c] > size4[largest4.get(o)]) largest4.set(o, c);
}
for (let i = 0; i < W * H; i++) {
  const l = lg[i]; if (!l) continue;
  if (comp4[i] !== largest4.get(l)) continue;
  if (dist[i] > bestCell[l - 1].d) bestCell[l - 1] = { d: dist[i], i };
}
const areaOf = regions.map((_, i) => (largest4.has(i + 1) ? size4[largest4.get(i + 1)] : 0));
const totalArea = regions.map(() => 0);
for (let i = 0; i < W * H; i++) if (lg[i]) totalArea[lg[i] - 1]++;

// ───────── 形・隣接・境界 ─────────
const shapes = { width: W, height: H, regions: [], borders: [] };
const pairLen = new Map();
const coastLen = regions.map(() => 0);
for (const ch of chains) {
  if (ch.a && ch.b) {
    const k = ch.a * 1000 + ch.b;
    pairLen.set(k, (pairLen.get(k) ?? 0) + ch.len);
  } else {
    const r = ch.a || ch.b;
    coastLen[r - 1] += ch.len;
  }
}
const neighbors = regions.map(() => new Set());
for (const [k, len] of pairLen) {
  if (len < NEIGHBOR_MIN) continue;
  const a = Math.floor(k / 1000), b = k % 1000;
  neighbors[a - 1].add(regions[b - 1].id); neighbors[b - 1].add(regions[a - 1].id);
}
regions.forEach((r, i) => {
  const rs = rings[i];
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, verts = 0;
  for (const ring of rs) for (let k = 0; k < ring.length; k += 2) {
    verts++;
    if (ring[k] < minX) minX = ring[k]; if (ring[k] > maxX) maxX = ring[k];
    if (ring[k + 1] < minY) minY = ring[k + 1]; if (ring[k + 1] > maxY) maxY = ring[k + 1];
  }
  if (!rs.length) { fail(`${r.id}: 形がない`); return; }
  const tiny = tinySet.has(i);
  // ラベル: 基点が領域の奥にあれば基点、なければ最も遠い点
  const [sx, sy] = cellOf(proj(r.lon, r.lat));
  const bc = bestCell[i];
  let lx, ly;
  if (bc.i < 0) { lx = sx; ly = sy; }
  else {
    const px = bc.i % W, py = (bc.i - px) / W;
    const sd = lg[sy * W + sx] === i + 1 && comp4[sy * W + sx] === largest4.get(i + 1) ? dist[sy * W + sx] : -1;
    if (sd >= 0.5 * bc.d) { lx = sx; ly = sy; } else { lx = px; ly = py; }
  }
  shapes.regions.push({ id: r.id, rings: rs, label: [lx, ly], bbox: [minX, minY, maxX, maxY], neighbors: [...neighbors[i]].sort(), tiny, _verts: verts });
});
for (const ch of chains) {
  if (!ch.line || ch.line.length < 4) continue;
  const A = ch.a ? regions[ch.a - 1].id : null, B = ch.b ? regions[ch.b - 1].id : null;
  if (A && B) shapes.borders.push({ a: A, b: B, line: ch.line });
  else shapes.borders.push({ a: A ?? B, b: null, line: ch.line });
}
const totalVerts = shapes.regions.reduce((s, r) => s + r._verts, 0);
shapes.regions.forEach((r) => delete r._verts);
// 出力順を安定させる（境界は a, b, 先頭の点で並べる）
shapes.borders.sort((p, q) => (p.a < q.a ? -1 : p.a > q.a ? 1 : (p.b ?? '') < (q.b ?? '') ? -1 : (p.b ?? '') > (q.b ?? '') ? 1 : p.line[0] - q.line[0] || p.line[1] - q.line[1] || p.line.length - q.line.length));

// ───────── 検査 ─────────
const shapeOf = new Map(shapes.regions.map((s) => [s.id, s]));
// 全地域に形と面積
regions.forEach((r, i) => { if (!totalArea[i]) fail(`${r.id}: 面積がない`); });
// ラベルが陸の上
for (const s of shapes.regions) {
  const i = regionIdx.get(s.id);
  if (lg[s.label[1] * W + s.label[0]] !== i + 1) fail(`${s.id}: ラベルが自領域の陸にない`);
}
// 海路の両端が海に面する
const coastal = (id) => coastLen[regionIdx.get(id)] > 0;
for (const l of seaLinks) {
  for (const id of [l.a, l.b]) if (!coastal(id)) fail(`海路 ${l.a}-${l.b}: ${id} が海に面していない`);
}
// 隣接が相互（構造上必ず成り立つが確かめる）
for (const s of shapes.regions) for (const n of s.neighbors) if (!shapeOf.get(n).neighbors.includes(s.id)) fail(`neighbors が相互でない: ${s.id}-${n}`);
// ありえない陸隣接
for (const [a, b] of forbiddenLandPairs) if (shapeOf.get(a)?.neighbors.includes(b)) fail(`ありえない陸隣接: ${a}-${b}`);
// 陸 + 海で全地域が 1 つに連結
const adj = new Map(regions.map((r) => [r.id, new Set(shapeOf.get(r.id)?.neighbors ?? [])]));
for (const l of seaLinks) { adj.get(l.a)?.add(l.b); adj.get(l.b)?.add(l.a); }
{
  const start = regions[0].id, seenIds = new Set([start]), q = [start];
  while (q.length) { const c = q.pop(); for (const n of adj.get(c)) if (!seenIds.has(n)) { seenIds.add(n); q.push(n); } }
  const lost = regions.filter((r) => !seenIds.has(r.id)).map((r) => r.id);
  if (lost.length) fail(`陸と海でつながらない地域: ${lost.join(', ')}`);
}
// 植民地への道（宗主国の首都から。陸の移動は自国側（自国と傀儡）の地域どうし、海路は自由）
const unreachable = [];
{
  const overlordOf = new Map(countries.map((c) => [c.id, c.overlord]));
  for (const c of countries) {
    const cols = regionsByOwner.get(c.id).filter((r) => r.core === null);
    if (!cols.length) continue;
    const side = (rid) => { const o = regions[regionIdx.get(rid)].owner; return o === c.id || overlordOf.get(o) === c.id; };
    const seenIds = new Set([c.capital]), q = [c.capital];
    const seaAdj = new Map();
    for (const l of seaLinks) {
      if (!seaAdj.has(l.a)) seaAdj.set(l.a, []); if (!seaAdj.has(l.b)) seaAdj.set(l.b, []);
      seaAdj.get(l.a).push(l.b); seaAdj.get(l.b).push(l.a);
    }
    while (q.length) {
      const cur = q.pop();
      for (const n of shapeOf.get(cur).neighbors) if (!seenIds.has(n) && side(cur) && side(n)) { seenIds.add(n); q.push(n); }
      for (const n of seaAdj.get(cur) ?? []) if (!seenIds.has(n)) { seenIds.add(n); q.push(n); }
    }
    for (const r of cols) if (!seenIds.has(r.id)) unreachable.push(`${c.id}:${r.id}`);
  }
  if (unreachable.length) fail(`宗主国から届かない植民地 ${unreachable.length} 件: ${unreachable.join(', ')}`);
}
// 工業・人口の合計（本土と植民地を別に見る）
const sumTable = [];
for (const c of countries) {
  const t = targets[c.id];
  const own = regionsByOwner.get(c.id);
  const sum = { mi: 0, ci: 0, mp: 0, cp: 0 };
  for (const r of own) { if (r.core === null) { sum.ci += r.industry; sum.cp += r.pop; } else { sum.mi += r.industry; sum.mp += r.pop; } }
  const ok = (v, target) => (target < 1 ? Math.abs(v - target) <= 0.1 + 1e-9 : Math.abs(v - target) <= target * 0.05 + 1e-9);
  const chk = [[sum.mi, t.industry[0], '本土の工業'], [sum.ci, t.industry[1], '植民地の工業'], [sum.mp, t.pop[0], '本土の人口'], [sum.cp, t.pop[1], '植民地の人口']];
  for (const [v, tg, label] of chk) if (!ok(v, tg)) fail(`${c.id}: ${label} ${v.toFixed(2)} が目標 ${tg} の ±5% の外`);
  sumTable.push({ id: c.id, regions: own.length, ind: `${sum.mi.toFixed(1)}+${sum.ci.toFixed(1)}`, indT: `${t.industry[0]}+${t.industry[1]}`, pop: `${sum.mp.toFixed(1)}+${sum.cp.toFixed(1)}`, popT: `${t.pop[0]}+${t.pop[1]}` });
}
const keyCount = regions.filter((r) => r.key).length;
if (keyCount < 30 || keyCount > 45) fail(`key の数が範囲外: ${keyCount}`);
if (regions.length < 159 || regions.length > 165) fail(`地域数が 159〜165 の外: ${regions.length}`);
if (shapes.borders.length === 0) fail('borders が空');

// ───────── 出力 ─────────
const json = JSON.stringify(shapes) + '\n';
const bytes = Buffer.byteLength(json);
if (totalVerts > MAX_VERTS) fail(`頂点の合計 ${totalVerts} が上限 ${MAX_VERTS} を超える`);
if (bytes > MAX_BYTES) fail(`出力 ${bytes} バイトが上限 ${MAX_BYTES} を超える`);
const borderVerts = shapes.borders.reduce((s, b) => s + b.line.length / 2, 0);

console.log('地域          ' + regions.length + ' 件（必須 ' + requiredRegions.length + ' 件をすべて含む: ' + (requiredRegions.every((id) => regionIdx.has(id)) ? '可' : '不可') + '）, key ' + keyCount + ' 件, tiny ' + shapes.regions.filter((r) => r.tiny).map((r) => r.id).join(',') );
console.log('国            ' + countries.length + ' 件');
console.log('海路          ' + seaLinks.length + ' 本（wraps ' + seaLinks.filter((l) => l.wraps).length + ' 本）');
console.log('植民地の到達  届かない ' + unreachable.length + ' 件');
console.log('頂点          地域の輪 ' + totalVerts + ' / 上限 ' + MAX_VERTS + '、境界線 ' + borderVerts + '（' + shapes.borders.length + ' 本）');
console.log('出力          ' + bytes + ' バイト / 上限 ' + MAX_BYTES + '、地図 ' + W + ' x ' + H);
console.log('隣接          ' + shapes.regions.reduce((s, r) => s + r.neighbors.length, 0) / 2 + ' 組');
console.log('国ごとの合計（工業 本土+植民地 / 人口 本土+植民地。実 / 目標）');
for (const r of sumTable) console.log(`  ${r.id}  地域 ${String(r.regions).padStart(2)}  工業 ${r.ind} / ${r.indT}  人口 ${r.pop} / ${r.popT}`);
for (const w of warns) console.log('注意: ' + w);

if (!errors.length) {
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, json);
  console.log('sha1 ' + crypto.createHash('sha1').update(json).digest('hex') + '  → ' + path.relative(root, outFile));
}
finish();

function finish() {
  if (errors.length) {
    console.error(`検査に失敗: ${errors.length} 件`);
    for (const e of errors) console.error('  - ' + e);
    process.exit(1);
  }
  console.log('検査: すべて合格');
  process.exit(0);
}
