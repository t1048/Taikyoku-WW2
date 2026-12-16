// AI の月次の行動（§8.4〜8.5）。
import type { Bloc, CountryId } from '../types.ts';
import { dateToDay, hashSeed, nextRandom } from '../types.ts';
import type { Ambition } from './aiData.ts';
import { AMBITIONS } from './aiData.ts';
import { K } from './constants.ts';
import type { Ctx } from './core.ts';
import {
  AI_CAUSE, active, addPact, addMorale, addRelation, clamp, cs, def, emit, enemiesOf, factionOf, fn, hostile, inWar, isPlayer,
  relation, rs, sameFaction, sn,
} from './core.ts';
import { doDemand, fits, powerRatio } from './diplomacy.ts';
import { power, powerWithPuppets } from './economy.ts';
import type { Field } from './field.ts';
import { reach, reachableValue } from './field.ts';
import { blocOf, canDeclare, declareWar, joinFaction, joinWar, joinableWar } from './war.ts';

const fluct = (ctx: Ctx, id: string): boolean => ctx.w.fluctuations.includes(id);
/** 隣国への欲では宣戦しない緩衝国。野心の表とプレイヤーのカードは別 */
const GREED_EXEMPT: CountryId[] = ['TUR', 'SWI', 'SWE', 'SPA', 'POR'];

/** seed で決まる野心の揺れ（World に保存しない） */
export function ambition(ctx: Ctx, c: CountryId, a: Ambition): { from: number; weight: number } {
  const h = hashSeed(`${ctx.w.seed}|${c}|${a.target}`);
  let weight = a.weight;
  if (c === 'JPN' && fluct(ctx, 'fl_north')) {
    if (a.target === 'SOV' || a.target === 'MON') weight = 0.9;
    else if (a.target === 'NED' || a.target === 'GBR' || a.target === 'USA') weight = 0.2;
  }
  weight *= 1 - K.JITTER_W + 2 * K.JITTER_W * ((h % 1009) / 1008);
  let from = dateToDay(a.from) + Math.round(K.JITTER_D * (2 * (((h >>> 12) % 1009) / 1008) - 1));
  if (c === 'GER' && fluct(ctx, 'fl_hawk_ger')) from -= 240;
  return { from, weight };
}
/** プレイヤーを巻き込む開戦をまだしてはいけない時期か */
function graced(ctx: Ctx, t0: CountryId): boolean {
  const { w } = ctx;
  if (w.end !== null) return false;
  const limit = w.difficulty === 'easy' ? K.GRACE_EASY : K.GRACE;
  if (w.day > dateToDay(limit)) return false;
  const t = cs(ctx, t0).overlord ?? t0;
  return blocOf(ctx, t).includes(w.player);
}

/** x の地域が c の本土と陸で接する */
const touches = (ctx: Ctx, c: CountryId, x: CountryId): boolean => ctx.st.core[ctx.st.cIdx[c]]
  .some((r) => ctx.st.land[r].some((e) => ctx.w.regions[ctx.st.R[e].id].controller === x));
/** 共通の敵を理由に手を組める陣営か（枢軸と、ほかの陣営は組まない） */
const blocsMix = (a: Bloc, b: Bloc): boolean => a === b || (a !== 'axis' && b !== 'axis');

/** 1〜5。どれかを実行したら true */
function act(ctx: Ctx, c: CountryId): boolean {
  const { w } = ctx;
  const s = cs(ctx, c);
  const d = def(ctx, c);
  const chance = (p: number): boolean => nextRandom(w) < p;

  // 1. 参戦
  const early = c === 'USA' && fluct(ctx, 'fl_us_early');
  const lateUs = c === 'USA' && fluct(ctx, 'fl_us_late') && w.day < dateToDay('1942-06-01');
  if (d.major && !lateUs && w.tension >= K.JOIN_TENSION - (early ? 10 : 0) && s.exhaustion < K.JOIN_EXH) {
    for (const x of ctx.st.C) {
      if (x.id === c || !x.major || !active(ctx, x.id) || cs(ctx, x.id).overlord !== null || !inWar(ctx, x.id)) continue;
      const ally = sameFaction(w, c, x.id);
      const kin = s.bloc === 'west' && cs(ctx, x.id).bloc === 'west';
      const common = blocsMix(s.bloc, cs(ctx, x.id).bloc) && enemiesOf(ctx, c).some((e) => def(ctx, e).major && hostile(ctx, x.id, e));
      if (!(ally || kin || common) || !joinableWar(ctx, c, x.id)) continue;
      const fallen = rs(ctx, x.capital).controller !== x.id;
      const p = ((w.tension - (early ? 40 : K.JOIN_OFFSET)) * K.JOIN_RATE + (fallen ? K.JOIN_CAPITAL : 0)) * (early ? 2 : 1) * (ally ? K.JOIN_ALLY : 1);
      if (chance(p / 100)) return joinWar(ctx, c, x.id, AI_CAUSE).ok;
    }
  }
  // 2. 陣営に入る
  const inF = factionOf(w, c);
  if (!inF && s.bloc !== 'neutral') {
    for (const f of w.factions) {
      if (f.leader === c || cs(ctx, f.leader).bloc !== s.bloc || relation(ctx, c, f.leader) < K.FACTION_REL) continue;
      if (w.tension < (d.major ? K.FACTION_MAJOR_T : K.FACTION_MINOR_T)) continue;
      if (f.members.some((m) => hostile(ctx, m, c))) continue;
      if (chance(d.major ? K.FACTION_MAJOR : K.FACTION_MINOR) && joinFaction(ctx, c, f)) {
        emit(ctx, 'alliance', d.major || isPlayer(ctx, f.leader) ? 3 : 2, `${sn(ctx, c)}、${f.name}に加わる`, `${fn(ctx, f.leader)}と同盟を結んだ。`, [c, f.leader], null, AI_CAUSE);
        return true;
      }
    }
  }
  // 3. 保障
  if (d.major && s.bloc === 'west' && w.tension >= K.GUAR_T && w.pacts.filter((p) => p.kind === 'guarantee' && p.a === c).length < K.GUAR_MAX) {
    const soon = w.day + K.GUAR_LOOKAHEAD;
    for (const x of ctx.st.C) {
      for (const a of AMBITIONS[x.id] ?? []) {
        const t = a.target;
        if (def(ctx, t).major || !x.major || !fits(ctx, c, t, 'neutral') || !active(ctx, x.id) || inWar(ctx, t)) continue;
        if (ambition(ctx, x.id, a).from > soon || w.pacts.some((p) => p.kind === 'guarantee' && p.a === c && p.b === t) || sameFaction(w, c, x.id)) continue;
        if (!chance(K.GUAR_CHANCE * (c === 'USA' ? K.GUAR_USA : 1) * (cs(ctx, x.id).bloc === 'comintern' ? K.GUAR_RED : 1))) continue;
        addPact(ctx, 'guarantee', c, t, K.GUAR_DAYS);
        addRelation(ctx, c, t, 20);
        emit(ctx, 'diplomacy', 2, `${sn(ctx, c)}、${sn(ctx, t)}の独立を保障`, `${fn(ctx, x.id)}の動きを警戒し、攻められれば戦うと約した。`, [c, t], null, AI_CAUSE);
        return true;
      }
    }
  }
  // 4. 野心
  let foes = 0;
  for (const e of enemiesOf(ctx, c)) if (reach(ctx, c, e) !== 'none') foes += power(ctx, e) * (reach(ctx, c, e) === 'land' ? 1 : K.AMB_SEA_FOE);
  const own = powerWithPuppets(ctx, c);
  if (foes >= own * K.AMB_ENEMY || s.exhaustion >= K.AMB_EXH) return false;
  const T = clamp((w.tension - K.AMB_T0) / K.AMB_T1, 0, K.AMB_TMAX);
  const R = (t: CountryId): number => clamp((powerRatio(ctx, c, t) - K.AMB_R0) / K.AMB_R1, 0, 1);
  for (const a of AMBITIONS[c] ?? []) {
    if (!active(ctx, a.target) || !canDeclare(ctx, c, a.target) || graced(ctx, a.target)) continue;
    const { from, weight } = ambition(ctx, c, a);
    if (w.day < from) continue;
    const can = reach(ctx, c, a.target);
    if (can === 'none') continue;
    if (!chance(s.aggression * T * Math.max(a.nerve ?? 0, R(a.target)) * weight)) continue;
    const asked = (w.relations[c < a.target ? `${c}|${a.target}` : `${a.target}|${c}`] ?? 0) <= K.AMB_REFUSED_REL;
    if (a.how === 'demand' && !asked && fits(ctx, c, a.target, 'demandable')) { doDemand(ctx, c, a.target, K.AMB_DEMAND_BASE, AI_CAUSE); return true; }
    if (can === 'blocked') continue;
    return declareWar(ctx, c, a.target, AI_CAUSE).ok;
  }
  // 5. 隣国への欲（高緊張かつ 1941 年以降。緩衝国は対象外）
  if (s.aggression >= K.GREED_AGG && w.tension >= K.GREED_T && w.day >= dateToDay('1941-01-01') && !inWar(ctx, c)) {
    for (const x of ctx.st.C) {
      if (GREED_EXEMPT.includes(x.id) || x.major || cs(ctx, x.id).bloc !== 'neutral' || factionOf(w, x.id) || !canDeclare(ctx, c, x.id) || graced(ctx, x.id) || !touches(ctx, c, x.id)) continue;
      if (chance(s.aggression * T * R(x.id) * K.GREED_W)) return declareWar(ctx, c, x.id, AI_CAUSE).ok;
    }
  }
  return false;
}

/** 6. 焦点 */
function chooseFocus(ctx: Ctx, f: Field, c: CountryId): void {
  const s = cs(ctx, c);
  const i = ctx.st.cIdx[c];
  if (!f.belli.includes(i)) return;
  const val = reachableValue(ctx, f, i);
  let best: CountryId | null = null;
  let score = 0;
  for (const e of enemiesOf(ctx, c)) {
    const v = val[ctx.st.cIdx[e]] / (1 + power(ctx, e));
    if (v > score) { score = v; best = e; }
  }
  if (!best) return;
  const until = ctx.w.day + K.FOCUS_DAYS;
  s.focus = { target: best, until, cause: AI_CAUSE };
  const old = s.modifiers.find((m) => m.key === 'attack' && m.vs === best && m.cause.kind === 'ai' && m.cause.id === 'focus');
  if (s.exhaustion > K.FOCUS_EXH) return;
  if (old) { old.until = until; return; }
  s.modifiers = s.modifiers.filter((m) => !(m.cause.kind === 'ai' && m.cause.id === 'focus'));
  s.modifiers.push({ key: 'attack', pct: K.FOCUS_PCT, until, vs: best, cause: { kind: 'ai', id: 'focus', label: '参謀本部の重点', playId: null } });
}

/** 90 日ごとの政策（§8.5） */
function policy(ctx: Ctx, c: CountryId): void {
  const s = cs(ctx, c);
  const big = def(ctx, c).major;
  const k = big ? 1 : K.POLICY_MINOR;
  const r = nextRandom(ctx.w);
  let text: string;
  // 人的資源が足りる分だけ増える
  const grow = (p: number): void => {
    const add = Math.min((s.army * p) / 100, s.manpower / K.MANPOWER_PER_ARMY);
    s.army += add;
    s.manpower -= add * K.MANPOWER_PER_ARMY;
  };
  if (inWar(ctx, c)) {
    if (s.morale < K.POLICY_LOW_MORALE || r < 0.5) { addMorale(ctx, c, K.POLICY_MORALE * k); text = '国民に結束を訴える'; }
    else { grow(K.POLICY_ARMY_WAR * k); text = '新たな師団を編成'; }
  } else if (r < 0.5) { s.industryBonus += K.POLICY_IND * k; text = '工場の増設を進める'; }
  else { grow(K.POLICY_ARMY * k); text = '陸軍の拡充を決定'; }
  if (big) emit(ctx, inWar(ctx, c) ? 'politics' : 'economy', 1, `${sn(ctx, c)}、${text}`, '', [c], null, AI_CAUSE);
}

export function aiDay(ctx: Ctx, field: () => Field): void {
  const { st, w } = ctx;
  for (let i = 0; i < st.nC; i++) {
    if (w.day % K.AI_DAYS !== i % K.AI_DAYS) continue;
    const c = st.C[i].id;
    if (!active(ctx, c) || isPlayer(ctx, c)) continue;
    if (cs(ctx, c).overlord === null) act(ctx, c);
    if (!active(ctx, c)) continue;
    if (inWar(ctx, c)) chooseFocus(ctx, field(), c);
    if (Math.floor(w.day / K.AI_DAYS) % K.POLICY_EVERY === i % K.POLICY_EVERY) policy(ctx, c);
  }
}
/** 関係の差分は 30 日ごとに 0 へ近づく */
export function relationDecay(ctx: Ctx): void {
  const { w } = ctx;
  if (w.day % K.AI_DAYS !== 0) return;
  for (const k of Object.keys(w.relations)) {
    const v = w.relations[k];
    const n = v > 0 ? Math.max(0, v - 1) : Math.min(0, v + 1);
    if (n === 0) delete w.relations[k];
    else w.relations[k] = n;
  }
}
