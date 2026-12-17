// 静的データの索引、計算の文脈、よく使う問い合わせ。World の外には「World から作り直せるもの」だけを持つ。
import type {
  Cause, CountryDef, CountryId, CountryState, DayResult, Faction, GameData, ModKey, NewsItem, Pact, RegionDef, RegionId,
  RegionState, SeaZoneId, World,
} from '../types.ts';
import { SUPPLY_ONLY } from './aiData.ts';
import { K } from './constants.ts';

export const ZONES: SeaZoneId[] = ['natl', 'satl', 'nsea', 'baltic', 'med', 'ind', 'scs', 'wpac', 'epac'];
export const SEA_NATIONS: CountryId[] = ['GBR', 'USA', 'NED'];
export const BOTH_NATIONS: CountryId[] = ['JPN', 'ITA'];

/** assault = 上陸に使えるか、range = 距離による上陸の強さ 0〜1 */
export interface SeaEdge { to: number; zone: number; assault: boolean; range: number }
export interface Static {
  data: GameData;
  C: CountryDef[];
  R: RegionDef[];
  nC: number;
  nR: number;
  cIdx: Record<string, number>;
  rIdx: Record<string, number>;
  land: number[][];
  sea: SeaEdge[][];
  /** 国の添字 → 本土の地域の添字 */
  core: number[][];
  coreWeight: number[];
  links: { a: number; b: number; zone: number }[];
  /** 国の添字 → 本土の海岸がある海域 */
  homeZones: boolean[][];
  /** 海路を持つ地域の海域 */
  coast: boolean[][];
}

function distanceKm(a: RegionDef, b: RegionDef): number {
  const rad = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lon - a.lon) * rad) / 2) ** 2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function buildStatic(data: GameData): Static {
  const C = data.countries;
  const R = data.regions;
  const cIdx: Record<string, number> = {};
  const rIdx: Record<string, number> = {};
  C.forEach((c, i) => { cIdx[c.id] = i; });
  R.forEach((r, i) => { rIdx[r.id] = i; });
  const land: number[][] = R.map(() => []);
  for (const s of data.shapes.regions) {
    const i = rIdx[s.id];
    if (i === undefined) continue;
    land[i] = s.neighbors.map((n) => rIdx[n]).filter((n): n is number => n !== undefined);
  }
  const sea: SeaEdge[][] = R.map(() => []);
  const coast = R.map(() => ZONES.map(() => false));
  const links = data.seaLinks.flatMap((l) => {
    const a = rIdx[l.a];
    const b = rIdx[l.b];
    const zone = ZONES.indexOf(l.zone);
    if (a === undefined || b === undefined || zone < 0) return [];
    const assault = !SUPPLY_ONLY.includes(`${l.a}|${l.b}`) && !SUPPLY_ONLY.includes(`${l.b}|${l.a}`);
    const range = clamp(K.LANDING_NEAR - distanceKm(R[a], R[b]) / K.LANDING_KM, K.LANDING_FAR_MIN, 1);
    sea[a].push({ to: b, zone, assault, range });
    sea[b].push({ to: a, zone, assault, range });
    coast[a][zone] = true;
    coast[b][zone] = true;
    return [{ a, b, zone }];
  });
  const core: number[][] = C.map(() => []);
  R.forEach((r, i) => { if (r.core) core[cIdx[r.core]].push(i); });
  const homeZones = C.map((_, c) => ZONES.map((_z, z) => core[c].some((r) => coast[r][z])));
  const coreWeight = R.map((r) => 1 + r.industry + r.pop / 20 + (r.key ? 3 : 0));
  return { data, C, R, nC: C.length, nR: R.length, cIdx, rIdx, land, sea, core, coreWeight, links, homeZones, coast };
}

export interface Ctx {
  st: Static;
  w: World;
  out: DayResult;
  /** E[a*n+b] = 1: 敵対 */
  E: Uint8Array;
  /** F[a*n+b] = 1: 同じ戦争の味方（敵対していない） */
  F: Uint8Array;
  ind: Float64Array | null;
}

export function makeCtx(st: Static, w: World): Ctx {
  const ctx: Ctx = { st, w, out: { news: [], fx: [] }, E: new Uint8Array(0), F: new Uint8Array(0), ind: null };
  fillWarMatrix(ctx);
  return ctx;
}

function fillWarMatrix(ctx: Ctx): void {
  const { st, w } = ctx;
  const n = st.nC;
  const E = new Uint8Array(n * n);
  const F = new Uint8Array(n * n);
  for (const war of w.wars) {
    const A = war.attackers.map((c) => st.cIdx[c]);
    const D = war.defenders.map((c) => st.cIdx[c]);
    for (const a of A) for (const d of D) { E[a * n + d] = 1; E[d * n + a] = 1; }
    for (const side of [A, D]) for (const a of side) for (const b of side) if (a !== b) F[a * n + b] = 1;
  }
  for (let i = 0; i < E.length; i++) if (E[i]) F[i] = 0;
  ctx.E = E;
  ctx.F = F;
}

/** 戦争の名簿を変えた直後に必ず呼ぶ。敵対が終わった組の重点と対象つき倍率を消す */
export function warsChanged(ctx: Ctx): void {
  const old = ctx.E;
  fillWarMatrix(ctx);
  const { st, w } = ctx;
  const n = st.nC;
  for (let a = 0; a < n; a++) {
    for (let b = 0; b < n; b++) {
      if (!old[a * n + b] || ctx.E[a * n + b]) continue;
      const s = w.countries[st.C[a].id];
      const t = st.C[b].id;
      if (s.focus && s.focus.target === t) s.focus = null;
      if (s.modifiers.some((m) => m.vs === t)) s.modifiers = s.modifiers.filter((m) => m.vs !== t);
    }
  }
}

export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v === v ? v : lo);
export const round1 = (v: number): number => Math.round(v * 10) / 10;

export function cs(ctx: Ctx, id: CountryId): CountryState { return ctx.w.countries[id]; }
export function def(ctx: Ctx, id: CountryId): CountryDef { return ctx.st.C[ctx.st.cIdx[id]]; }
export function rs(ctx: Ctx, id: RegionId): RegionState { return ctx.w.regions[id]; }
export function rdef(ctx: Ctx, id: RegionId): RegionDef { return ctx.st.R[ctx.st.rIdx[id]]; }
export function active(ctx: Ctx, id: CountryId): boolean { return ctx.w.countries[id].status === 'active'; }

export function hostile(ctx: Ctx, a: CountryId, b: CountryId): boolean {
  return ctx.E[ctx.st.cIdx[a] * ctx.st.nC + ctx.st.cIdx[b]] === 1;
}
export function comrades(ctx: Ctx, a: CountryId, b: CountryId): boolean {
  return ctx.F[ctx.st.cIdx[a] * ctx.st.nC + ctx.st.cIdx[b]] === 1;
}
export function enemiesOf(ctx: Ctx, c: CountryId): CountryId[] {
  const base = ctx.st.cIdx[c] * ctx.st.nC;
  const out: CountryId[] = [];
  for (let i = 0; i < ctx.st.nC; i++) if (ctx.E[base + i]) out.push(ctx.st.C[i].id);
  return out;
}
export function inWar(ctx: Ctx, c: CountryId): boolean {
  return ctx.w.wars.some((x) => x.attackers.includes(c) || x.defenders.includes(c));
}
export function factionOf(w: World, c: CountryId): Faction | null {
  return w.factions.find((f) => f.members.includes(c)) ?? null;
}
export function sameFaction(w: World, a: CountryId, b: CountryId): boolean {
  const f = factionOf(w, a);
  return !!f && f.members.includes(b);
}
export function puppetsOf(ctx: Ctx, c: CountryId): CountryId[] {
  return ctx.st.C.filter((x) => ctx.w.countries[x.id].overlord === c && active(ctx, x.id)).map((x) => x.id);
}
export function family(ctx: Ctx, a: CountryId, b: CountryId): boolean {
  return cs(ctx, a).overlord === b || cs(ctx, b).overlord === a;
}
/** プレイヤーとして扱う国か（敗戦後は AI 扱い） */
export function isPlayer(ctx: Ctx, c: CountryId): boolean { return c === ctx.w.player && ctx.w.end === null; }

/** 補給が通れる・軍を置ける相手か */
export function passable(ctx: Ctx, a: CountryId, b: CountryId): boolean {
  if (a === b) return true;
  if (hostile(ctx, a, b)) return false;
  return comrades(ctx, a, b) || family(ctx, a, b) || sameFaction(ctx.w, a, b);
}

// ── 倍率 ──
export function multRaw(s: CountryState, key: ModKey, vs: CountryId | null = null): number {
  let sum = 0;
  for (const m of s.modifiers) if (m.key === key && (m.vs === null || m.vs === vs)) sum += m.pct;
  return clamp(1 + sum / 100, K.MULT_MIN, K.MULT_MAX);
}
export function mult(ctx: Ctx, c: CountryId, key: ModKey, vs: CountryId | null = null): number {
  return multRaw(ctx.w.countries[c], key, vs);
}

// ── 関係・条約 ──
export function pairKey(a: CountryId, b: CountryId): string { return a < b ? a + '|' + b : b + '|' + a; }
export function relation(ctx: Ctx, a: CountryId, b: CountryId): number {
  if (a === b) return 100;
  if (hostile(ctx, a, b)) return -100;
  const x = cs(ctx, a).bloc;
  const y = cs(ctx, b).bloc;
  let base = 0;
  if (x === y) base = x === 'neutral' ? 0 : 25;
  else if (x !== 'neutral' && y !== 'neutral') {
    const p = [x, y];
    base = p.includes('axis') && p.includes('west') ? -30 : p.includes('west') ? -10 : -40;
  }
  if (sameFaction(ctx.w, a, b)) base += 50;
  return clamp(base + (ctx.w.relations[pairKey(a, b)] ?? 0), -100, 100);
}
export function addRelation(ctx: Ctx, a: CountryId, b: CountryId, add: number): void {
  if (a === b || !add) return;
  const k = pairKey(a, b);
  const v = clamp((ctx.w.relations[k] ?? 0) + add, -150, 150);
  if (v === 0) delete ctx.w.relations[k];
  else ctx.w.relations[k] = v;
}
export function pactBetween(w: World, a: CountryId, b: CountryId): Pact | null {
  return w.pacts.find((p) => p.kind !== 'guarantee' && ((p.a === a && p.b === b) || (p.a === b && p.b === a))) ?? null;
}
export function addPact(ctx: Ctx, kind: Pact['kind'], a: CountryId, b: CountryId, days: number): void {
  const until = ctx.w.day + Math.max(1, Math.round(days));
  const same = ctx.w.pacts.find((p) => p.kind === kind && ((p.a === a && p.b === b) || (kind !== 'guarantee' && p.a === b && p.b === a)));
  if (same) same.until = Math.max(same.until, until);
  else ctx.w.pacts.push({ kind, a, b, until });
}
export function addTension(ctx: Ctx, v: number): void {
  const step = v > 0 && ctx.w.tension > K.TENSION_SOFT ? v * K.TENSION_SOFT_MUL : v;
  ctx.w.tension = clamp(ctx.w.tension + step, 0, 100);
}
export function addMorale(ctx: Ctx, c: CountryId, v: number): void { const s = cs(ctx, c); s.morale = clamp(s.morale + v, 0, 100); }

// ── 地域 ──
export function regionValue(ctx: Ctx, r: number): number {
  const d = ctx.st.R[r];
  const ctrl = ctx.w.regions[d.id].controller;
  return 1 + d.industry / 5 + (d.key ? 1 : 0) + (ctx.w.countries[ctrl].capital === d.id ? 2 : 0);
}
/** 本土の喪失率 % と敵の重み */
export function homeLost(ctx: Ctx, c: CountryId): number {
  const list = ctx.st.core[ctx.st.cIdx[c]];
  let all = 0;
  let lost = 0;
  for (const r of list) {
    const v = ctx.st.coreWeight[r];
    all += v;
    const ctrl = ctx.w.regions[ctx.st.R[r].id].controller;
    if (ctrl !== c && hostile(ctx, c, ctrl)) lost += v;
  }
  return all > 0 ? (lost / all) * 100 : 100;
}
export function setControl(ctx: Ctx, r: RegionId, to: CountryId): void {
  const s = rs(ctx, r);
  s.progress = 0;
  if (s.controller === to) return;
  s.controller = to;
  ctx.w.controlLog.push([ctx.w.day, ctx.st.rIdx[r], ctx.st.cIdx[to]]);
}

// ── 名前と見出し ──
/**
 * 降伏後の従属政府。画面（format.ts の REGIMES）と同じ表。
 * 元の名に戻すのは、宗主が外れたとき、宗主が枢軸（日本を含む）でなくなったとき、
 * 日本の従属で宗主が日本でなくなったとき、国の bloc が元の陣営に戻ってその従属でなくなったとき。
 * ヴィシーだけは、宗主がドイツなら陣営が枢軸でなくても名を残す。
 */
interface RegimeName {
  id: CountryId;
  name: string;
  short: string;
  kind: 'vichy' | 'axis' | 'japan';
  /** 開始時の bloc。ここに戻っていたら、その従属政府ではない */
  home: 'west' | 'neutral';
}
const REGIMES: RegimeName[] = [
  { id: 'FRA', name: 'ヴィシー政府', short: 'ヴィシー', kind: 'vichy', home: 'west' },
  { id: 'CZE', name: 'スロバキア', short: 'スロバキア', kind: 'axis', home: 'neutral' },
  { id: 'YUG', name: 'クロアチア', short: 'クロアチア', kind: 'axis', home: 'neutral' },
  { id: 'NOR', name: 'ノルウェー国民政府', short: '諾', kind: 'axis', home: 'neutral' },
  { id: 'GRE', name: 'ギリシャ国', short: '希', kind: 'axis', home: 'neutral' },
  { id: 'CHN', name: '南京国民政府', short: '南京', kind: 'japan', home: 'neutral' },
  { id: 'PHI', name: 'フィリピン共和国', short: '比', kind: 'japan', home: 'west' },
];
function regimeOn(countries: World['countries'], id: CountryId, row: RegimeName): boolean {
  const s = countries[id];
  if (!s || s.status !== 'active' || s.overlord === null) return false;
  const boss = countries[s.overlord];
  if (row.kind === 'vichy') return boss?.bloc === 'axis' || s.overlord === 'GER';
  if (s.bloc === row.home) return false;
  if (row.kind === 'japan') return s.overlord === 'JPN' && boss?.bloc === 'axis';
  return boss?.bloc === 'axis';
}
function regimeLabel(ctx: Ctx, c: CountryId): RegimeName | null {
  const row = REGIMES.find((r) => r.id === c);
  if (!row || !regimeOn(ctx.w.countries, c, row)) return null;
  return row;
}
/** 見出し用。列強は 1 文字の略称、小国は分かりやすい正式名 */
export function sn(ctx: Ctx, c: CountryId): string {
  const r = regimeLabel(ctx, c);
  const d = def(ctx, c);
  if (r) return d.major ? r.short : r.name;
  return d.major ? d.short : d.name;
}
export function fn(ctx: Ctx, c: CountryId): string {
  return regimeLabel(ctx, c)?.name ?? def(ctx, c).name;
}
/** 「英・仏など 8 か国」 */
export function nameList(ctx: Ctx, ids: CountryId[], max0 = 3): string {
  const sorted = [...ids].sort((a, b) => Number(def(ctx, b).major) - Number(def(ctx, a).major) || ctx.st.cIdx[a] - ctx.st.cIdx[b]);
  // 長い国名が並ぶときは、見出しに収まるよう数を減らす
  let max = max0;
  while (max > 1 && max0 <= 2 && sorted.slice(0, max).map((c) => sn(ctx, c)).join('・').length > 8) max--;
  const head = sorted.slice(0, max).map((c) => sn(ctx, c)).join('・');
  return sorted.length > max ? `${head}など${sorted.length}か国` : head;
}

export function addNews(w: World, n: Omit<NewsItem, 'id' | 'day'>): NewsItem {
  const item: NewsItem = { id: w.nextId++, day: w.day, ...n };
  w.news.push(item);
  if (n.importance === 1) {
    let count = 0;
    for (const x of w.news) if (x.importance === 1) count++;
    if (count > K.NEWS_MINOR_KEEP) {
      const i = w.news.findIndex((x) => x.importance === 1);
      w.news.splice(i, 1);
    }
  }
  return item;
}
export function emit(
  ctx: Ctx, kind: NewsItem['kind'], importance: 1 | 2 | 3, headline: string, body: string, countries: CountryId[],
  region: RegionId | null = null, cause: Cause | null = null,
): void {
  const full = cause && cause.playId !== null ? `${body}${body && !body.endsWith('。') ? '。' : ''}『${cause.label}』の指示による。` : body;
  ctx.out.news.push(addNews(ctx.w, { kind, importance, headline, body: full, countries: [...new Set(countries)], region, cause }));
}
export const SYSTEM: Cause = { kind: 'system', id: 'system', label: '情勢', playId: null };
export const AI_CAUSE: Cause = { kind: 'ai', id: 'ai', label: '各国の判断', playId: null };

// ── 陣営 ──
export function electLeader(ctx: Ctx, ids: CountryId[], score: (c: CountryId) => number): CountryId {
  let best = ids[0];
  for (const c of ids) {
    const a = (def(ctx, c).major ? 1e6 : 0) + score(c);
    const b = (def(ctx, best).major ? 1e6 : 0) + score(best);
    if (a > b) best = c;
  }
  return best;
}
