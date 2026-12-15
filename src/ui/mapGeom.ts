/** 地図の形・色・カメラの下ごしらえ（Canvas 3 枚が共有する、ゲームの状態を持たないもの） */
import type { CountryId, GameData, RegionId } from '../types.ts';

export const INK = '#2a251e';
export const PAPER = '#efe6d0';
export const RED = '#b02a1e';
export const BLUE = '#28528c';
export const SERIF = '"Yu Mincho","Hiragino Mincho ProN","MS PMincho",serif';
export const SANS = '"Yu Gothic UI","Hiragino Sans","Meiryo",sans-serif';

export type Pt = [number, number];
export type Rgb = [number, number, number];

export function hex(c: string): Rgb {
  const v = parseInt(c.slice(1), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}
/** a から b へ t だけ寄せた色 */
export function mix(a: string, b: string, t: number): string {
  const p = hex(a), q = hex(b);
  return '#' + p.map((v, i) => Math.round(v + (q[i]! - v) * t).toString(16).padStart(2, '0')).join('');
}
export function rgba(c: string, alpha: number): string {
  const [r, g, b] = hex(c);
  return `rgba(${r},${g},${b},${alpha})`;
}
export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

/** 質感用の決まった乱数（見た目だけに使う） */
export function grainRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export interface CountryInk { name: string; short: string; fill: string; edge: string; hatch: string; major: boolean }

export interface BorderGeom { a: number; /** 海岸線は -1 */ b: number; path: Path2D; length: number; mid: Pt }

/** 国名の置き場所を探すための粗い格子 */
export interface Grid { cell: number; cols: number; rows: number; at: Int16Array }

export interface MapGeom {
  width: number;
  height: number;
  regionIds: RegionId[];
  regionNames: string[];
  regionIndex: Map<RegionId, number>;
  countryIds: CountryId[];
  countryIndex: Map<CountryId, number>;
  ink: CountryInk[];
  paths: Path2D[];
  labels: Pt[];
  bbox: [number, number, number, number][];
  tiny: boolean[];
  key: boolean[];
  /** 本土とする国の添字。植民地は -1 */
  core: number[];
  area: number[];
  neighbors: number[][];
  borders: BorderGeom[];
  /** 陸の境界だけ */
  inner: BorderGeom[];
  coast: Path2D;
  /** 左右の端をまたぐ海路。キーは "小|大"（添字） */
  wraps: Set<string>;
  grid: Grid;
}

const pairKey = (a: number, b: number): string => (a < b ? `${a}|${b}` : `${b}|${a}`);
export const isWrap = (g: MapGeom, a: number, b: number): boolean =>
  g.wraps.has(pairKey(a, b)) || Math.abs(g.labels[a]![0] - g.labels[b]![0]) > g.width / 2;

function buildGrid(width: number, height: number, rings: number[][][]): Grid {
  const cell = 5;
  const cols = Math.ceil(width / cell), rows = Math.ceil(height / cell);
  const at = new Int16Array(cols * rows).fill(-1);
  rings.forEach((rs, ri) => {
    const hits: number[][] = Array.from({ length: rows }, () => []);
    for (const r of rs) {
      const n = r.length;
      for (let i = 0; i < n; i += 2) {
        const x0 = r[i]!, y0 = r[i + 1]!, x1 = r[(i + 2) % n]!, y1 = r[(i + 3) % n]!;
        if (y0 === y1) continue;
        const lo = Math.min(y0, y1), hi = Math.max(y0, y1);
        for (let row = Math.max(0, Math.ceil(lo / cell - 0.5)); row < rows && (row + 0.5) * cell < hi; row++) {
          const y = (row + 0.5) * cell;
          hits[row]!.push(x0 + ((y - y0) / (y1 - y0)) * (x1 - x0));
        }
      }
    }
    hits.forEach((xs, row) => {
      xs.sort((p, q) => p - q);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const from = Math.max(0, Math.ceil(xs[k]! / cell - 0.5));
        const to = Math.min(cols - 1, Math.ceil(xs[k + 1]! / cell - 0.5) - 1);
        for (let c = from; c <= to; c++) at[row * cols + c] = ri;
      }
    });
  });
  return { cell, cols, rows, at };
}

export function buildGeom(data: GameData): MapGeom {
  const { shapes } = data;
  const byId = new Map(shapes.regions.map((s) => [s.id, s]));
  const regionIndex = new Map(data.regions.map((r, i) => [r.id, i]));
  const countryIndex = new Map(data.countries.map((c, i) => [c.id, i]));
  const ordered = data.regions.map((r) => {
    const s = byId.get(r.id);
    if (!s) throw new Error(`地図に形がない地域: ${r.id}`);
    return s;
  });

  const paths = ordered.map((s) => {
    const p = new Path2D();
    for (const r of s.rings) {
      p.moveTo(r[0]!, r[1]!);
      for (let i = 2; i < r.length; i += 2) p.lineTo(r[i]!, r[i + 1]!);
      p.closePath();
    }
    return p;
  });

  const coast = new Path2D();
  const borders: BorderGeom[] = [];
  for (const b of shapes.borders) {
    const l = b.line;
    const path = new Path2D();
    path.moveTo(l[0]!, l[1]!);
    let length = 0;
    for (let i = 2; i < l.length; i += 2) {
      path.lineTo(l[i]!, l[i + 1]!);
      length += Math.hypot(l[i]! - l[i - 2]!, l[i + 1]! - l[i - 1]!);
    }
    const m = Math.floor(l.length / 4) * 2;
    const a = regionIndex.get(b.a);
    const other = b.b === null ? -1 : regionIndex.get(b.b);
    if (a === undefined || other === undefined) continue;
    borders.push({ a, b: other, path, length, mid: [l[m]!, l[m + 1]!] });
    if (other < 0) coast.addPath(path);
  }

  const wraps = new Set<string>();
  for (const s of data.seaLinks) {
    const a = regionIndex.get(s.a), b = regionIndex.get(s.b);
    if (s.wraps && a !== undefined && b !== undefined) wraps.add(pairKey(a, b));
  }
  const grid = buildGrid(shapes.width, shapes.height, ordered.map((s) => s.rings));
  const area = new Array<number>(ordered.length).fill(0);
  for (const r of grid.at) if (r >= 0) area[r]!++;

  return {
    width: shapes.width,
    height: shapes.height,
    regionIds: data.regions.map((r) => r.id),
    regionNames: data.regions.map((r) => r.name),
    regionIndex,
    countryIds: data.countries.map((c) => c.id),
    countryIndex,
    ink: data.countries.map((c) => ({
      name: c.name,
      short: c.short,
      fill: mix(PAPER, c.color, 0.6),
      edge: mix(c.color, INK, 0.12),
      hatch: mix(c.color, INK, 0.2),
      major: c.major,
    })),
    paths,
    labels: ordered.map((s) => s.label),
    bbox: ordered.map((s) => s.bbox),
    tiny: ordered.map((s) => s.tiny),
    key: data.regions.map((r) => r.key),
    core: data.regions.map((r) => (r.core === null ? -1 : countryIndex.get(r.core) ?? -1)),
    area,
    neighbors: ordered.map((s) => s.neighbors.flatMap((n) => regionIndex.get(n) ?? [])),
    borders,
    inner: borders.filter((b) => b.b >= 0),
    coast,
    wraps,
    grid,
  };
}

/** 地図単位 → CSS px は x * s + tx, y * s + ty */
export interface View {
  s: number;
  tx: number;
  ty: number;
  /** 要素の大きさ（CSS px） */
  w: number;
  h: number;
  dpr: number;
  /** 画面全体に世界が入る大きさを 1 とした倍率 */
  zoom: number;
}
export function worldTransform(ctx: CanvasRenderingContext2D, v: View): void {
  ctx.setTransform(v.dpr * v.s, 0, 0, v.dpr * v.s, v.dpr * v.tx, v.dpr * v.ty);
}
export function screenTransform(ctx: CanvasRenderingContext2D, v: View): void {
  ctx.setTransform(v.dpr, 0, 0, v.dpr, 0, 0);
}
export const toScreen = (v: View, p: Pt): Pt => [p[0] * v.s + v.tx, p[1] * v.s + v.ty];
/** 小島の印の半径（CSS px） */
export const tinyRadius = (v: View): number => clamp(3 + v.zoom * 0.8, 4, 9);

/** いまの支配・所有と、そこから作る国ごとの形 */
export interface MapState {
  control: number[];
  owner: number[];
  capitals: number[];
  player: number;
  /** 国ごとの塗り。国境と海岸の輪郭 */
  area: Path2D[];
  outline: Path2D[];
  inner: Path2D;
  national: Path2D;
  hatch: { owner: number; path: Path2D }[];
}

export function rebuildState(g: MapGeom, st: MapState, dirty: Set<number>): void {
  for (const c of dirty) {
    const area = new Path2D(), outline = new Path2D();
    g.paths.forEach((p, i) => { if (st.control[i] === c) area.addPath(p); });
    for (const b of g.borders) {
      const ca = st.control[b.a], cb = b.b < 0 ? -1 : st.control[b.b];
      if (ca !== cb && (ca === c || cb === c)) outline.addPath(b.path);
    }
    st.area[c] = area;
    st.outline[c] = outline;
  }
  st.inner = new Path2D();
  st.national = new Path2D();
  for (const b of g.inner) (st.control[b.a] === st.control[b.b] ? st.inner : st.national).addPath(b.path);
  const hatch = new Map<number, Path2D>();
  st.owner.forEach((o, i) => {
    if (o === st.control[i]) return;
    const p = hatch.get(o) ?? new Path2D();
    p.addPath(g.paths[i]!);
    hatch.set(o, p);
  });
  st.hatch = [...hatch].map(([owner, path]) => ({ owner, path }));
}

const hatchTiles = new Map<string, HTMLCanvasElement>();
/** 画面上で一定の太さに見える斜線。地図の原点に固定するので、動かしても模様が泳がない */
export function hatchPattern(ctx: CanvasRenderingContext2D, color: string, v: View, gap = 8, line = 2.6): CanvasPattern | null {
  const n = Math.max(4, Math.round(gap * v.dpr));
  const key = `${color}/${n}/${line}`;
  let tile = hatchTiles.get(key);
  if (!tile) {
    tile = document.createElement('canvas');
    tile.width = tile.height = n;
    const c = tile.getContext('2d')!;
    c.strokeStyle = color;
    c.lineWidth = line * v.dpr * 0.72;
    c.beginPath();
    for (const o of [-n, 0, n]) { c.moveTo(o - 2, n + 2); c.lineTo(o + n + 2, -2); }
    c.stroke();
    hatchTiles.set(key, tile);
  }
  const p = ctx.createPattern(tile, 'repeat');
  p?.setTransform(new DOMMatrix().scale(1 / (v.s * v.dpr)));
  return p;
}
