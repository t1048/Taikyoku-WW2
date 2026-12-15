// 外交の成功率と結果（§8.1〜8.3）、対象の条件。
import type { Cause, CountryId, TargetRule, War } from '../types.ts';
import { nextRandom } from '../types.ts';
import { AMBITIONS } from './aiData.ts';
import { K } from './constants.ts';
import type { Ctx } from './core.ts';
import {
  active, addPact, addRelation, addTension, clamp, cs, def, emit, enemiesOf, factionOf, family, fn, hostile, inWar, mult,
  relation, sameFaction, setControl, sn,
} from './core.ts';
import { power, powerWithPuppets } from './economy.ts';
import { bury } from './peace.ts';
import { blocOf, canDeclare, closeWars, ensureFaction, guarantorsOf, joinFaction, joinableWar, whitePeace } from './war.ts';

export interface Outcome { ok: boolean; text: string }

// ───────── 対象の条件 ─────────
export function fits(ctx: Ctx, by: CountryId, t: CountryId, rule: TargetRule): boolean {
  if (rule === 'none' || t === by || !active(ctx, t) || !active(ctx, by)) return false;
  const foe = hostile(ctx, by, t);
  const ally = sameFaction(ctx.w, by, t);
  switch (rule) {
    case 'enemy': return foe;
    case 'attackable': return canDeclare(ctx, by, t);
    case 'enemyOrAttackable': return foe || canDeclare(ctx, by, t);
    case 'nonEnemy': return !foe;
    case 'neutral':
    case 'minorNeutral': {
      if (foe || ally || family(ctx, by, t) || cs(ctx, t).overlord !== null) return false;
      const f = factionOf(ctx.w, t);
      if (f && f.leader !== t) return false;
      return rule === 'neutral' || !def(ctx, t).major;
    }
    case 'friend': return !foe && (ally || cs(ctx, t).overlord === by || relation(ctx, by, t) >= K.FRIEND_REL);
    case 'friendAtWar':
      return !foe && (ally || cs(ctx, t).overlord === by || relation(ctx, by, t) >= K.FRIEND_REL) && inWar(ctx, t)
        && (joinableWar(ctx, by, t) !== null || enemiesOf(ctx, t).some((e) => !hostile(ctx, by, e)));
    case 'demandable': return canDeclare(ctx, by, t) && !def(ctx, t).major && cs(ctx, t).overlord === null;
  }
}

// ───────── 成功率 ─────────
/** 自国と傀儡 / (対象 + 対象の陣営と保障国 × 0.5) */
export function powerRatio(ctx: Ctx, a: CountryId, t0: CountryId): number {
  const t = cs(ctx, t0).overlord ?? t0;
  let foe = power(ctx, t);
  const seen: CountryId[] = [t, a];
  for (const x of [...blocOf(ctx, t), ...guarantorsOf(ctx, t, a)]) if (!seen.includes(x)) { seen.push(x); foe += power(ctx, x) * K.RATIO_ALLY; }
  return powerWithPuppets(ctx, a) / Math.max(foe, 0.01);
}
const diplo = (ctx: Ctx, c: CountryId): number => (mult(ctx, c, 'diplomacy') - 1) * 100;
const pct = (v: number): number => Math.round(clamp(v, 3, 95));

export function rankOf(ctx: Ctx, c: CountryId): number {
  const p = power(ctx, c);
  let n = 1;
  for (const x of ctx.st.C) if (x.id !== c && active(ctx, x.id) && power(ctx, x.id) > p) n++;
  return n;
}
export function allianceChance(ctx: Ctx, by: CountryId, t: CountryId, base: number): number {
  const common = enemiesOf(ctx, by).some((e) => hostile(ctx, t, e));
  const same = cs(ctx, by).bloc === cs(ctx, t).bloc && cs(ctx, by).bloc !== 'neutral';
  return pct(base + relation(ctx, by, t) * 0.4 + diplo(ctx, by) + (same ? 10 : 0) + (common ? 20 : 0) - (def(ctx, t).major ? 15 : 0) + (rankOf(ctx, by) <= 3 ? 5 : 0));
}
export function napChance(ctx: Ctx, by: CountryId, t: CountryId, base: number): number {
  const covets = (AMBITIONS[t] ?? []).some((x) => x.target === by);
  return pct(base + relation(ctx, by, t) * 0.3 + diplo(ctx, by) + (inWar(ctx, t) ? 15 : 0) - (covets ? 20 : 0));
}
export function demandChance(ctx: Ctx, by: CountryId, t: CountryId, base: number): number {
  const shield = [...blocOf(ctx, t), ...guarantorsOf(ctx, t, by)].some((x) => x !== t && def(ctx, x).major);
  return pct(base + diplo(ctx, by) + clamp(25 * Math.log2(Math.max(powerRatio(ctx, by, t), 0.01)), -40, 40) - (shield ? 20 : 0) - (cs(ctx, t).morale - 50) * 0.3);
}
export function coupChance(ctx: Ctx, by: CountryId, t: CountryId, base: number): number {
  return pct(base + diplo(ctx, by) + ctx.w.tension * 0.1 - (cs(ctx, t).morale - 50) * 0.4 - (factionOf(ctx.w, t) ? 20 : 0));
}
/** by と t が敵対する最大の戦争 */
export function warAgainst(ctx: Ctx, by: CountryId, t: CountryId): War | null {
  let best: War | null = null;
  for (const x of ctx.w.wars) {
    const hit = (x.attackers.includes(by) && x.defenders.includes(t)) || (x.defenders.includes(by) && x.attackers.includes(t));
    if (hit && (!best || x.attackers.length + x.defenders.length > best.attackers.length + best.defenders.length)) best = x;
  }
  return best;
}
export function whiteChance(ctx: Ctx, by: CountryId, t: CountryId, base: number): number {
  const war = warAgainst(ctx, by, t);
  if (!war) return 0;
  const att = war.attackers.includes(by);
  const mine = att ? war.attackers : war.defenders;
  const foes = att ? war.defenders : war.attackers;
  const lead = att ? war.defendLeader : war.attackLeader;
  let balance = 0;
  for (const d of ctx.st.R) {
    const r = ctx.w.regions[d.id];
    if (r.owner === r.controller) continue;
    const v = ctx.st.coreWeight[ctx.st.rIdx[d.id]];
    if (foes.includes(r.controller) && mine.includes(r.owner)) balance += v;
    if (mine.includes(r.controller) && foes.includes(r.owner)) balance -= v;
  }
  return pct(base + cs(ctx, lead).exhaustion * 0.5 + Math.min((ctx.w.day - war.lastChange) / 10, 30) + diplo(ctx, by) - (balance > 0 ? 25 : 0));
}
const roll = (ctx: Ctx, p: number): boolean => nextRandom(ctx.w) * 100 < p;

// ───────── 行動 ─────────
const GONE: Outcome = { ok: false, text: '対象がもう存在しない' };

export function doAlliance(ctx: Ctx, by: CountryId, t: CountryId, base: number, cause: Cause): Outcome {
  if (!active(ctx, t)) return GONE;
  if (!fits(ctx, by, t, 'neutral')) return { ok: false, text: `${fn(ctx, t)}とは同盟を結べない` };
  const p = allianceChance(ctx, by, t, base);
  const theirs = factionOf(ctx.w, t);
  if (roll(ctx, p)) {
    const enter = theirs && theirs.leader === t && def(ctx, t).major && !factionOf(ctx.w, by) ? theirs : null;
    const f = enter ?? ensureFaction(ctx, by);
    const who = enter ? by : t;
    if (joinFaction(ctx, who, f)) {
      emit(ctx, 'alliance', 2, `${sn(ctx, who)}、${f.name}に加わる`, `${fn(ctx, by)}と${fn(ctx, t)}が同盟を結んだ。`, [by, t], null, cause);
      return { ok: true, text: enter ? `${f.name}に加わった` : `同盟成立。${fn(ctx, t)}が${f.name}に加わった` };
    }
    if (f.members.length === 1 && f.id !== 'axis' && f.id !== 'comintern') ctx.w.factions = ctx.w.factions.filter((x) => x !== f);
    return { ok: false, text: '陣営の中に交戦中の相手がいて、同盟は成らなかった' };
  }
  emit(ctx, 'diplomacy', 1, `${sn(ctx, t)}、${sn(ctx, by)}との同盟を断る`, '', [by, t], null, cause);
  return { ok: false, text: `${fn(ctx, t)}は同盟の申し出を断った` };
}

export function doPact(ctx: Ctx, by: CountryId, t: CountryId, kind: 'nonAggression' | 'guarantee', days: number, base: number, cause: Cause): Outcome {
  if (!active(ctx, t)) return GONE;
  if (hostile(ctx, by, t)) return { ok: false, text: `${fn(ctx, t)}とは交戦中で、条約を結べない` };
  if (kind === 'guarantee') {
    addPact(ctx, 'guarantee', by, t, days);
    emit(ctx, 'diplomacy', 2, `${sn(ctx, by)}、${sn(ctx, t)}の独立を保障`, '攻められれば、共に戦うと約した。', [by, t], null, cause);
    return { ok: true, text: `${fn(ctx, t)}の独立を保障した` };
  }
  if (roll(ctx, base >= 100 ? 100 : napChance(ctx, by, t, base))) {
    addPact(ctx, 'nonAggression', by, t, days);
    emit(ctx, 'diplomacy', 2, `${sn(ctx, by)}と${sn(ctx, t)}、不可侵条約に調印`, `${Math.round(days / 365)} 年の間、互いに攻めないと約した。`, [by, t], null, cause);
    return { ok: true, text: `${fn(ctx, t)}と不可侵条約を結んだ` };
  }
  return { ok: false, text: `${fn(ctx, t)}は不可侵条約を断った` };
}

export function doDemand(ctx: Ctx, by: CountryId, t: CountryId, base: number, cause: Cause): Outcome {
  if (!active(ctx, t)) return GONE;
  if (!fits(ctx, by, t, 'demandable')) return { ok: false, text: `${fn(ctx, t)}には要求できない` };
  if (!roll(ctx, demandChance(ctx, by, t, base))) {
    addRelation(ctx, by, t, -30);
    addTension(ctx, K.T_DEMAND_NO);
    cs(ctx, by).modifiers.push({ key: 'attack', pct: 10, until: ctx.w.day + 90, vs: t, cause });
    emit(ctx, 'diplomacy', 2, `${sn(ctx, t)}、${sn(ctx, by)}の要求を拒否`, `${fn(ctx, by)}が求めた領土の割譲は退けられた。`, [by, t], null, cause);
    return { ok: false, text: `${fn(ctx, t)}は要求を拒んだ` };
  }
  addTension(ctx, K.T_DEMAND_OK);
  const { st, w } = ctx;
  const home = st.core[st.cIdx[t]].filter((r) => w.regions[st.R[r].id].owner === t);
  const take = (r: number): void => {
    const s = w.regions[st.R[r].id];
    s.owner = by;
    setControl(ctx, st.R[r].id, by);
  };
  if (home.length <= 1) {
    const all = st.R.flatMap((d, r) => (w.regions[d.id].owner === t ? [r] : []));
    all.forEach(take);
    ctx.out.fx.push({ fx: 'transfer', regions: all.map((r) => st.R[r].id), to: by });
    bury(ctx, t, 'dead');
    closeWars(ctx, [], `${fn(ctx, t)}の併合`, null);
    emit(ctx, 'politics', 3, `${sn(ctx, by)}、${sn(ctx, t)}を併合`, `${fn(ctx, t)}は要求をのみ、地図から消えた。`, [by, t], def(ctx, t).capital, cause);
    return { ok: true, text: `${fn(ctx, t)}を併合した` };
  }
  const cap = st.rIdx[cs(ctx, t).capital];
  const rest = home.filter((r) => r !== cap);
  const near = rest.filter((r) => st.land[r].some((n) => w.regions[st.R[n].id].controller === by));
  const pick = (near.length ? near : rest).reduce((a, b) => (st.coreWeight[b] < st.coreWeight[a] ? b : a));
  take(pick);
  const d = st.R[pick];
  ctx.out.fx.push({ fx: 'transfer', regions: [d.id], to: by });
  emit(ctx, 'politics', 2, `${sn(ctx, t)}、${d.name}を${sn(ctx, by)}に割譲`, '戦いを避けるため、領土が差し出された。', [by, t], d.id, cause);
  return { ok: true, text: `${fn(ctx, t)}が${d.name}を割譲した` };
}

export function doCoup(ctx: Ctx, by: CountryId, t: CountryId, base: number, cause: Cause): Outcome {
  if (!active(ctx, t)) return GONE;
  if (!fits(ctx, by, t, 'minorNeutral')) return { ok: false, text: `${fn(ctx, t)}には工作できない` };
  if (!roll(ctx, coupChance(ctx, by, t, base))) {
    addRelation(ctx, by, t, -25);
    addTension(ctx, 1);
    emit(ctx, 'politics', 2, `${sn(ctx, t)}で政変の企て、失敗`, `${fn(ctx, by)}の関与が疑われている。`, [by, t], null, cause);
    return { ok: false, text: `${fn(ctx, t)}での工作は露見した` };
  }
  cs(ctx, t).bloc = cs(ctx, by).bloc;
  addRelation(ctx, by, t, 50);
  const f = factionOf(ctx.w, by);
  const joined = f ? joinFaction(ctx, t, f) : false;
  emit(ctx, 'politics', 2, `${sn(ctx, t)}で政変、${sn(ctx, by)}寄りの政府に`, joined ? `新政府は${f!.name}に加わった。` : '新政府は外交の向きを変えた。', [by, t], null, cause);
  return { ok: true, text: `${fn(ctx, t)}に友好的な政府ができた` };
}

export function doWhitePeace(ctx: Ctx, by: CountryId, t: CountryId, base: number): Outcome {
  if (!active(ctx, t)) return GONE;
  const war = warAgainst(ctx, by, t);
  if (!war) return { ok: false, text: `${fn(ctx, t)}とは交戦していない` };
  if (!roll(ctx, whiteChance(ctx, by, t, base))) return { ok: false, text: `${fn(ctx, t)}は和平に応じなかった` };
  whitePeace(ctx, war, by, `${fn(ctx, by)}の使者が話をまとめた`);
  return { ok: true, text: `${war.name}は白紙和平で終わった` };
}
