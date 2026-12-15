// 戦場の計算: 海軍力、補給、部隊の配分、戦闘の見積り（§4〜5）。占領と損失は combat.ts。
import type { CountryId, FrontView } from '../types.ts';
import { dayToDate, nextRandom } from '../types.ts';
import { K } from './constants.ts';
import type { Ctx } from './core.ts';
import { ZONES, clamp, comrades, cs, hostile, inWar, mult, passable, regionValue } from './core.ts';

const NZ = ZONES.length;

// ───────── 海 ─────────
/** その国の海域ごとの海軍力。交戦していなければ 0 */
function zoneStrength(ctx: Ctx, id: CountryId): Float64Array {
  const { st, w } = ctx;
  const out = new Float64Array(NZ);
  const s = w.countries[id];
  if (s.status !== 'active' || !inWar(ctx, id)) return out;
  const me = st.cIdx[id];
  const ctrl = (r: number): CountryId => w.regions[st.R[r].id].controller;
  const friendly = (r: number): boolean => ctrl(r) === id || comrades(ctx, id, ctrl(r));
  const foe = ZONES.map(() => false);
  const own = ZONES.map(() => false);
  for (const l of st.links) {
    if (hostile(ctx, id, ctrl(l.a)) || hostile(ctx, id, ctrl(l.b))) foe[l.zone] = true;
    if (ctrl(l.a) === id || ctrl(l.b) === id) own[l.zone] = true;
  }
  const wt = new Float64Array(NZ);
  const threat = ZONES.map(() => false);
  let sum = 0;
  for (const l of st.links) {
    if (!foe[l.zone] || !(friendly(l.a) || friendly(l.b))) continue;
    wt[l.zone] = Math.min(K.FLEET_LINK_MAX, wt[l.zone] + 1);
    for (const [x, y] of [[l.a, l.b], [l.b, l.a]]) if (st.R[x].core === id && ctrl(x) === id && hostile(ctx, id, ctrl(y))) threat[l.zone] = true;
  }
  for (let z = 0; z < NZ; z++) {
    wt[z] *= (st.homeZones[me][z] ? K.FLEET_HOME : 1) * (threat[z] ? K.FLEET_THREAT : 1);
    sum += wt[z];
  }
  if (sum === 0) for (let z = 0; z < NZ; z++) if (st.homeZones[me][z]) { wt[z] = 1; sum += 1; }
  const np = mult(ctx, id, 'navalPower');
  for (let z = 0; z < NZ; z++) {
    if (wt[z] <= 0) continue;
    out[z] = (s.navy * wt[z] * np) / sum;
    if (own[z]) out[z] += s.air * K.FLEET_AIR;
  }
  return out;
}

/** [自分側, 敵側] の海軍力 */
function zoneSides(ctx: Ctx, c: number, z: number): [number, number] {
  const { st, w } = ctx;
  const f = w.fleets[ZONES[z]];
  let own = 0;
  let foe = 0;
  for (let i = 0; i < st.nC; i++) {
    const v = f[st.C[i].id];
    if (!v) continue;
    if (i === c || ctx.F[c * st.nC + i]) own += v;
    else if (ctx.E[c * st.nC + i]) foe += v;
  }
  return [own, foe];
}

/** 7 日ごとの艦隊の配分と消耗 */
export function fleetDay(ctx: Ctx): void {
  const { st, w } = ctx;
  const str = st.C.map((c) => zoneStrength(ctx, c.id));
  for (let z = 0; z < NZ; z++) {
    const f: Partial<Record<CountryId, number>> = {};
    for (let c = 0; c < st.nC; c++) if (str[c][z] > 0.01) f[st.C[c].id] = str[c][z];
    w.fleets[ZONES[z]] = f;
  }
  for (let c = 0; c < st.nC; c++) {
    let lost = 0;
    for (let z = 0; z < NZ; z++) {
      if (str[c][z] <= 0.01) continue;
      const [own, foe] = zoneSides(ctx, c, z);
      if (own >= 1 && foe >= 1) lost += (K.SEA_ATTRITION * Math.min(own, foe) * str[c][z]) / own;
    }
    if (lost > 0) { const s = cs(ctx, st.C[c].id); s.navy = Math.max(0, s.navy - lost); }
  }
}

// ───────── 戦場 ─────────
export interface Field {
  /** 交戦中の国の添字 */
  belli: number[];
  q: Float64Array;
  airDiff: Float64Array;
  /** 国 × 海域: 渡れるか / 海軍力の比 / 補給が通れるか */
  cross: Uint8Array;
  seaRatio: Float64Array;
  seaOpen: Uint8Array;
  /** 国の添字 → 地域ごとの補給と、首都とつながっているか */
  supply: Float64Array[];
  linked: Uint8Array[];
  /** 地域の添字 → 支配国の添字、地域の価値 */
  ctrl: number[];
  val: Float64Array;
}
export interface Contribution { c: number; r: number; sea: boolean; a: number }
export interface Battle {
  e: number;
  def: number;
  D: number;
  A: number;
  delta: number;
  contribs: Contribution[];
  defenders: { c: number; f: number }[];
  defTotal: number;
  militia: number;
}

export function buildField(ctx: Ctx): Field {
  const { st, w } = ctx;
  const n = st.nC;
  const f: Field = {
    belli: [], q: new Float64Array(n), airDiff: new Float64Array(n), cross: new Uint8Array(n * NZ), seaRatio: new Float64Array(n * NZ),
    seaOpen: new Uint8Array(n * NZ).fill(1), supply: new Array(n), linked: new Array(n),
    ctrl: st.R.map((r) => st.cIdx[w.regions[r.id].controller]), val: new Float64Array(st.nR),
  };
  for (let r = 0; r < st.nR; r++) f.val[r] = regionValue(ctx, r);
  for (let c = 0; c < n; c++) {
    const s = w.countries[st.C[c].id];
    if (s.status !== 'active') continue;
    let any = false;
    let own = s.air;
    let foe = 0;
    for (let i = 0; i < n; i++) {
      if (ctx.E[c * n + i]) { any = true; foe += w.countries[st.C[i].id].air; } else if (ctx.F[c * n + i]) own += w.countries[st.C[i].id].air;
    }
    if (!any) continue;
    f.belli.push(c);
    f.airDiff[c] = own + foe > 0.01 ? (own - foe) / (own + foe) : 0;
    f.q[c] = Math.max(0.05, st.C[c].quality * (1 + s.qualityBonus / 100) * (K.Q_MORALE + ((1 - K.Q_MORALE) * s.morale) / 100)
      * (1 - K.Q_EXHAUST * s.exhaustion) * (1 + K.Q_AIR * f.airDiff[c]));
    for (let z = 0; z < NZ; z++) {
      const [a, b] = zoneSides(ctx, c, z);
      const i = c * NZ + z;
      f.seaRatio[i] = a / Math.max(b, 0.01);
      if (a >= K.SEA_CROSS_MIN && a >= b * K.SEA_CROSS) f.cross[i] = 1;
      if (b > K.SEA_CROSS_MIN && b >= a * K.SEA_BLOCK) f.seaOpen[i] = 0;
    }
  }
  for (const c of f.belli) supplyFor(ctx, f, c);
  return f;
}

function supplyFor(ctx: Ctx, f: Field, c: number): void {
  const { st, w } = ctx;
  const id = st.C[c].id;
  const ok = st.C.map((x) => passable(ctx, id, x.id));
  const dist = new Float64Array(st.nR).fill(Infinity);
  const start = st.rIdx[w.countries[id].capital];
  const queue: number[] = [];
  if (ok[f.ctrl[start]]) { dist[start] = 0; queue.push(start); }
  const go = (to: number, v: number): void => {
    if (v < dist[to] - 1e-9 && ok[f.ctrl[to]]) { dist[to] = v; queue.push(to); }
  };
  const rough = st.R.map((d) => (w.regions[d.id].owner !== w.regions[d.id].controller ? K.OCCUPIED_COST : 1));
  for (let h = 0; h < queue.length; h++) {
    const r = queue[h];
    for (const to of st.land[r]) go(to, dist[r] + K.TERRAIN_COST[st.R[to].terrain] * rough[to]);
    for (const x of st.sea[r]) if (f.seaOpen[c * NZ + x.zone]) go(x.to, dist[r] + K.SEA_COST);
  }
  const m = dayToDate(w.day).m;
  const sup = new Float64Array(st.nR);
  const linked = new Uint8Array(st.nR);
  const ms = mult(ctx, id, 'supply');
  for (let r = 0; r < st.nR; r++) {
    const d = st.R[r];
    linked[r] = dist[r] < Infinity ? 1 : 0;
    const base = linked[r] ? clamp(K.SUPPLY_BASE - K.SUPPLY_STEP * dist[r], K.SUPPLY_MIN, 1) : K.SUPPLY_MIN;
    let v = Math.min(K.SUPPLY_MAX, base * ms);
    const winter = d.lat >= 0 ? m === 12 || m <= 2 : m >= 6 && m <= 8;
    if (d.cold && winter) v *= d.core === id ? K.WINTER_HOME : K.WINTER;
    if (d.core && d.core !== id && hostile(ctx, id, d.core)) v /= mult(ctx, d.core, 'depth');
    sup[r] = v;
  }
  f.supply[c] = sup;
  f.linked[c] = linked;
}

/** 部隊を前線へ寄せる（§4.1） */
export function allocate(ctx: Ctx, f: Field): void {
  const { st, w } = ctx;
  const n = st.nC;
  const { ctrl, val } = f;
  const isBelli = new Uint8Array(n);
  for (const c of f.belli) isBelli[c] = 1;
  // 支配を失った地域・平時の部隊を予備へ戻しつつ、今いる戦力を数える
  const total = new Float64Array(st.nR);
  for (let r = 0; r < st.nR; r++) {
    const forces = w.regions[st.R[r].id].forces;
    for (let c = 0; c < n; c++) {
      const id = st.C[c].id;
      const v = forces[id];
      if (v === undefined) continue;
      if (!isBelli[c] || !(ctrl[r] === c || ctx.F[c * n + ctrl[r]])) { delete forces[id]; continue; }
      total[r] += cs(ctx, id).army * v * f.q[c] * f.supply[c][r];
    }
  }
  for (const c of f.belli) {
    const id = st.C[c].id;
    const s = w.countries[id];
    const focus = s.focus ? st.cIdx[s.focus.target] : -1;
    const landing = Math.min(1, K.SEA_FRONT * mult(ctx, id, 'landing'));
    const fr: { r: number; wt: number; foe: number }[] = [];
    for (let r = 0; r < st.nR; r++) {
      const own = ctrl[r] === c || w.countries[st.C[ctrl[r]].id].overlord === id;
      if (!own && (!ctx.F[c * n + ctrl[r]] || f.supply[c][r] < K.FRONT_ALLY_SUPPLY)) continue;
      let sumV = 0;
      let foe = 0;
      let hit = false;
      let byLand = false;
      let foc = false;
      const see = (e: number): void => {
        hit = true;
        sumV += val[e];
        foe += total[e];
        if (ctrl[e] === focus) foc = true;
      };
      for (const e of st.land[r]) if (ctx.E[c * n + ctrl[e]]) { byLand = true; see(e); }
      for (const x of st.sea[r]) {
        if (!x.assault || !ctx.E[c * n + ctrl[x.to]] || st.land[r].includes(x.to)) continue;
        if (f.cross[c * NZ + x.zone] || f.cross[ctrl[x.to] * NZ + x.zone]) see(x.to);
      }
      if (!hit) continue;
      const wt = (own ? 1 : K.FRONT_ALLY) * f.supply[c][r] ** K.FRONT_SUPPLY_POW * (1 + sumV / K.FRONT_VALUE_DIV) * (foc ? K.FRONT_FOCUS : 1)
        * (byLand ? 1 : landing) * clamp(val[r] / K.LAND_VALUE_DIV, K.LAND_VALUE_MIN, 1);
      fr.push({ r, wt, foe });
    }
    const avg = Math.max(0.01, (s.army * f.q[c]) / Math.max(1, fr.length));
    let sum = 0;
    for (const x of fr) { x.wt *= clamp(x.foe / avg, K.FRONT_ENEMY_MIN, K.FRONT_ENEMY_MAX); sum += x.wt; }
    const target = new Float64Array(st.nR);
    if (sum > 0) for (const x of fr) target[x.r] = (K.FRONT_SHARE * x.wt) / sum;
    for (let r = 0; r < st.nR; r++) {
      const forces = w.regions[st.R[r].id].forces;
      const cur = forces[id] ?? 0;
      if (cur === 0 && target[r] === 0) continue;
      const next = cur + (target[r] - cur) * K.FRONT_MOVE;
      if (next < K.FORCE_MIN && target[r] < K.FORCE_MIN) delete forces[id];
      else forces[id] = clamp(next, 0, 1);
    }
  }
}

/** 今日の戦闘をすべて計算する（状態は変えない） */
export function battles(ctx: Ctx, f: Field): Battle[] {
  const { st, w } = ctx;
  const n = st.nC;
  const { ctrl, val } = f;
  const strength = (c: number, r: number): number => {
    const v = w.regions[st.R[r].id].forces[st.C[c].id];
    return v ? w.countries[st.C[c].id].army * v * f.q[c] * f.supply[c][r] : 0;
  };
  const isBelli = new Uint8Array(n);
  for (const c of f.belli) isBelli[c] = 1;
  const D = new Float64Array(st.nR);
  const militia = new Float64Array(st.nR);
  const defs: { c: number; f: number }[][] = st.R.map(() => []);
  for (let e = 0; e < st.nR; e++) {
    if (!isBelli[ctrl[e]]) continue;
    let sum = 0;
    for (const c of f.belli) {
      if (c !== ctrl[e] && !ctx.F[c * n + ctrl[e]]) continue;
      const v = strength(c, e);
      if (v <= 0) continue;
      defs[e].push({ c, f: v });
      sum += v * mult(ctx, st.C[c].id, 'defense') * (st.R[e].core === st.C[c].id ? K.HOME_DEF : 1);
    }
    militia[e] = Math.min(K.MILITIA_MAX, K.MILITIA_BASE + K.MILITIA_POP * st.R[e].pop);
    D[e] = Math.max(0.01, (sum + militia[e]) * K.TERRAIN_DEF[st.R[e].terrain]);
  }
  const by: (Contribution[] | null)[] = new Array(st.nR).fill(null);
  for (let r = 0; r < st.nR; r++) {
    for (const x of defs[r]) {
      const c = x.c;
      const id = st.C[c].id;
      const focus = w.countries[id].focus?.target ?? null;
      const targets: { e: number; zone: number; wt: number; range: number }[] = [];
      for (const e of st.land[r]) if (ctx.E[c * n + ctrl[e]]) targets.push({ e, zone: -1, wt: 0, range: 1 });
      for (const l of st.sea[r]) {
        if (l.assault && ctx.E[c * n + ctrl[l.to]] && f.cross[c * NZ + l.zone] && !st.land[r].includes(l.to)) targets.push({ e: l.to, zone: l.zone, wt: 0, range: l.range });
      }
      if (!targets.length) continue;
      let avg = 0;
      for (const t of targets) avg += D[t.e];
      avg = Math.max(0.01, avg / targets.length);
      let sum = 0;
      for (const t of targets) {
        const soft = K.ATT_SOFT + D[t.e] / avg;
        t.wt = (t.range * val[t.e] * (st.C[ctrl[t.e]].id === focus ? K.ATT_FOCUS : 1)) / (soft * soft);
        sum += t.wt;
      }
      for (const t of targets) {
        let a = x.f * (t.wt / sum) * mult(ctx, id, 'attack', st.C[ctrl[t.e]].id) * w.regions[st.R[t.e].id].luck;
        if (t.zone >= 0) {
          a *= t.range * Math.min(1, K.LANDING_BASE * mult(ctx, id, 'landing') * clamp(f.seaRatio[c * NZ + t.zone] / K.LANDING_SEA_DIV, 1, K.LANDING_SEA_MAX)
            * (1 + K.LANDING_AIR * Math.max(0, f.airDiff[c])));
        }
        if (a < 0.005) continue;
        const list = by[t.e] ?? (by[t.e] = []);
        list.push({ c, r, sea: t.zone >= 0, a });
      }
    }
  }
  const out: Battle[] = [];
  for (let e = 0; e < st.nR; e++) {
    const contribs = by[e];
    if (!contribs) continue;
    let A = 0;
    for (const x of contribs) A += x.a;
    let defTotal = 0;
    for (const d of defs[e]) defTotal += d.f;
    const home = st.R[e].core;
    const vast = home !== null && home === st.C[ctrl[e]].id && st.core[ctrl[e]].length >= K.VAST_REGIONS;
    const push = clamp(K.PROGRESS_RATE * (A / D[e] - K.PROGRESS_BIAS), K.PROGRESS_MIN, K.PROGRESS_MAX);
    const delta = push > 0 && vast ? push * K.VAST_MUL : push;
    out.push({ e, def: ctrl[e], D: D[e], A, delta, contribs, defenders: defs[e], defTotal, militia: militia[e] });
  }
  return out;
}

export function topContributor(list: { c: number; a: number }[]): number {
  const sum = new Map<number, number>();
  for (const x of list) sum.set(x.c, (sum.get(x.c) ?? 0) + x.a);
  let best = list[0].c;
  for (const [c, v] of sum) if (v > (sum.get(best) ?? 0)) best = c;
  return best;
}

/** 占領する国。攻め込んだ足場の持ち主を優先する（遠くの大国が、味方の戦線の土地を取らないように）。足場が傀儡なら宗主国 */
export function occupier(ctx: Ctx, f: Field, b: Battle): CountryId {
  const id = (c: number): CountryId => ctx.st.C[c].id;
  const share = (c: number): number => b.contribs.reduce((s, y) => s + (y.c === c ? y.a : 0), 0) / b.A;
  const list = b.contribs.map((x) => {
    const host = f.ctrl[x.r];
    const boss = ctx.w.countries[id(host)].overlord;
    const owner = boss === null ? host : ctx.st.cIdx[boss];
    const v = share(owner);
    return { c: v > 0 && (ctx.st.C[owner].major || v >= K.OCCUPY_MINOR) ? owner : x.c, a: x.a };
  });
  return id(topContributor(list));
}

export function rollLuck(ctx: Ctx): void {
  for (const r of ctx.st.R) ctx.w.regions[r.id].luck = K.LUCK_MIN + (K.LUCK_MAX - K.LUCK_MIN) * nextRandom(ctx.w);
}

/** 画面用。今日の戦闘を (from, to) ごとに 1 本 */
export function frontViews(ctx: Ctx): FrontView[] {
  const { st, w } = ctx;
  if (!w.wars.length) return [];
  const out: FrontView[] = [];
  const focus = w.countries[w.player].focus;
  for (const b of battles(ctx, buildField(ctx))) {
    const groups = new Map<number, Contribution[]>();
    for (const x of b.contribs) groups.set(x.r, [...(groups.get(x.r) ?? []), x]);
    const target = st.C[b.def].id;
    for (const [r, g] of groups) {
      let a = 0;
      for (const x of g) a += x.a;
      out.push({
        from: st.R[r].id, to: st.R[b.e].id, attacker: st.C[topContributor(g)].id, defender: target, sea: g[0].sea,
        intensity: clamp((a + (b.D * a) / b.A) / K.INTENSITY_DIV, 0.05, 1),
        progress: clamp(w.regions[st.R[b.e].id].progress / 100, 0, 1),
        advancing: b.delta > 0 && a / b.A >= K.ARROW_SHARE,
        byPlayerFocus: !!focus && focus.cause.playId !== null && focus.target === target && g.some((x) => st.C[x.c].id === w.player),
      });
    }
  }
  return out;
}

/** 攻勢が届くか。land = 陸で接する / sea = 今の海軍力で渡れる / blocked = 海路はあるが渡れない / none */
export function reach(ctx: Ctx, by: CountryId, target: CountryId): 'land' | 'sea' | 'blocked' | 'none' {
  const { st, w } = ctx;
  const atWar = hostile(ctx, by, target);
  const ctrl = (r: number): CountryId => w.regions[st.R[r].id].controller;
  const friend = (o: CountryId): boolean => o === by || comrades(ctx, by, o) || cs(ctx, o).overlord === by;
  const theirs = (o: CountryId): boolean => o === target || (!atWar && cs(ctx, o).overlord === target);
  /** 開戦前の見込み: 艦隊を本土の海域に均等に置いたとみなす */
  const guess = (c: CountryId, z: number): number => {
    const s = cs(ctx, c);
    const np = mult(ctx, c, 'navalPower');
    if (inWar(ctx, c)) return w.fleets[ZONES[z]][c] ?? 0;
    return (s.navy * np) / Math.max(1, st.homeZones[st.cIdx[c]].filter(Boolean).length) + s.air * K.FLEET_AIR;
  };
  let best: 'none' | 'blocked' | 'sea' = 'none';
  for (let r = 0; r < st.nR; r++) {
    if (!friend(ctrl(r))) continue;
    for (const e of st.land[r]) if (theirs(ctrl(e))) return 'land';
    for (const x of st.sea[r]) {
      if (!x.assault || !theirs(ctrl(x.to))) continue;
      const [a, b] = atWar ? zoneSides(ctx, st.cIdx[by], x.zone) : [guess(by, x.zone), guess(target, x.zone)];
      if (a >= K.SEA_CROSS_MIN && a >= b * K.SEA_CROSS) best = 'sea';
      else if (best === 'none') best = 'blocked';
    }
  }
  return best;
}

/** 敵の国ごとの、到達できる地域の価値の合計 */
export function reachableValue(ctx: Ctx, f: Field, c: number): Float64Array {
  const { st } = ctx;
  const out = new Float64Array(st.nC);
  const seen = new Uint8Array(st.nR);
  const add = (e: number): void => {
    if (!seen[e] && ctx.E[c * st.nC + f.ctrl[e]]) { seen[e] = 1; out[f.ctrl[e]] += f.val[e]; }
  };
  for (let r = 0; r < st.nR; r++) {
    if (f.ctrl[r] !== c && !ctx.F[c * st.nC + f.ctrl[r]]) continue;
    for (const e of st.land[r]) add(e);
    for (const x of st.sea[r]) if (x.assault && f.cross[c * NZ + x.zone]) add(x.to);
  }
  return out;
}
