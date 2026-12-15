// カード・イベントの効果の適用と、出す前の見込み（§10、§13）。
import type { Cause, CountryId, Credit, EffectOutcome, ModKey, SimEffect, StatKey, TargetPreview, Who } from '../types.ts';
import { K } from './constants.ts';
import type { Ctx } from './core.ts';
import {
  active, addRelation, addTension, clamp, cs, def, factionOf, fn, hostile, inWar, nameList, pactBetween, puppetsOf,
  relation, round1, sameFaction,
} from './core.ts';
import type { Outcome } from './diplomacy.ts';
import {
  allianceChance, coupChance, demandChance, doAlliance, doCoup, doDemand, doPact, doWhitePeace, napChance, powerRatio, whiteChance,
} from './diplomacy.ts';
import { reach } from './field.ts';
import { blocOf, canDeclare, declareWar, guarantorsOf, joinWar, joinableWar, rawness } from './war.ts';

export const MOD_NAME: Record<ModKey, string> = {
  industry: '工業', armyProd: '陸軍の生産', navyProd: '海軍の生産', airProd: '空軍の生産', manpower: '兵に出せる人口', attack: '攻撃', defense: '防御',
  inflict: '敵に与える損失', supply: '補給', depth: '縦深', navalPower: '海軍力', landing: '上陸', moraleRegen: '士気の回復', exhaustion: '戦争の疲れの増え方',
  occupation: '占領地の工業', diplomacy: '外交',
};
const STAT_NAME: Record<StatKey, string> = {
  army: '陸軍', navy: '海軍', air: '空軍', manpower: '兵に出せる人口', morale: '士気', exhaustion: '戦争の疲れ', mobilization: '動員', industry: '工業', quality: '兵の質',
};
const sign = (v: number): string => (v > 0 ? `+${v}` : v < 0 ? `−${-v}` : '±0');

function whoList(ctx: Ctx, by: CountryId, target: CountryId | null, who: Who): CountryId[] {
  if (who === 'self') return [by];
  if (who === 'target') return target && active(ctx, target) ? [target] : [];
  const out = puppetsOf(ctx, by);
  for (const m of factionOf(ctx.w, by)?.members ?? []) if (m !== by && active(ctx, m) && !out.includes(m)) out.push(m);
  return out;
}

function applyStat(ctx: Ctx, c: CountryId, e: Extract<SimEffect, { t: 'stat' }>): string {
  const s = cs(ctx, c);
  const show = (a: number, b: number): string => {
    const f = Math.abs(a) < 20 && Math.abs(b) < 20 ? round1 : Math.round;
    return `${STAT_NAME[e.stat]} ${f(a)} → ${f(b)}`;
  };
  if (e.stat === 'army' || e.stat === 'navy' || e.stat === 'air' || e.stat === 'manpower') {
    const a = s[e.stat];
    const p = e.pct ?? 0;
    const step = Math.max(Math.abs((a * p) / 100), e.min ?? 0) * (p < 0 ? -1 : 1) + (e.add ?? 0);
    const b = Math.max(0, a + step);
    if (e.stat === 'army' && b > a) s.manpower = Math.max(0, s.manpower - (b - a) * K.MANPOWER_PER_ARMY);
    s[e.stat] = b;
    return show(a, b);
  }
  const add = e.add ?? e.pct ?? 0;
  if (e.stat === 'industry') { s.industryBonus = clamp(s.industryBonus + add, -90, 900); return `工業が恒久に ${sign(add)}%`; }
  if (e.stat === 'quality') { s.qualityBonus = clamp(s.qualityBonus + add, -50, 200); return `兵の質が恒久に ${sign(add)}%`; }
  const a = s[e.stat];
  const b = clamp(a + add, 0, 100);
  s[e.stat] = b;
  return show(a, b);
}

/** 効果を 1 つ適用する。quiet = 成果の文（notes）に書かない */
function applyOne(ctx: Ctx, by: CountryId, target: CountryId | null, e: SimEffect, cause: Cause): Outcome & { note?: boolean } {
  const { w } = ctx;
  const gone: Outcome = { ok: false, text: '対象がもう存在しない' };
  const needs = e.t !== 'tension' && !((e.t === 'stat' || e.t === 'mod') && e.who !== 'target');
  if (needs && (target === null || !active(ctx, target))) return gone;
  const t = target as CountryId;
  switch (e.t) {
    case 'stat': {
      const list = whoList(ctx, by, target, e.who);
      if (!list.length) return { ok: false, text: '対象になる国がない' };
      const lines = list.map((c) => ({ c, text: applyStat(ctx, c, e) }));
      if (list.length > 1) return { ok: true, text: `仲間 ${list.length} か国の${STAT_NAME[e.stat]}が動いた`, note: true };
      return { ok: true, text: e.who === 'self' ? lines[0].text : `${fn(ctx, lines[0].c)}の${lines[0].text}`, note: true };
    }
    case 'mod': {
      const list = whoList(ctx, by, target, e.who);
      if (!list.length) return { ok: false, text: '対象になる国がない' };
      for (const c of list) cs(ctx, c).modifiers.push({ key: e.mod, pct: e.pct, until: w.day + e.days, vs: null, cause });
      return { ok: true, text: `${e.who === 'self' ? '' : `${nameList(ctx, list)}の`}${MOD_NAME[e.mod]} ${sign(e.pct)}%（${e.days} 日）` };
    }
    case 'offensive': {
      if (!hostile(ctx, by, t)) return { ok: false, text: `${fn(ctx, t)}とは交戦していない` };
      const s = cs(ctx, by);
      const until = w.day + e.days;
      let far = until;
      for (const m of s.modifiers) if (m.key === 'attack' && m.vs === t && m.until !== null && m.cause.playId !== null) far = Math.max(far, m.until);
      for (const m of s.modifiers) if (m.key === 'attack' && m.vs === t && m.until !== null && m.cause.playId !== null) m.until = far;
      s.modifiers.push({ key: 'attack', pct: e.pct, until: far, vs: t, cause });
      s.focus = { target: t, until: s.focus?.target === t ? Math.max(s.focus.until, far) : far, cause };
      return { ok: true, text: `${fn(ctx, t)}への攻勢を開始` };
    }
    case 'declareWar':
      if (hostile(ctx, by, t)) return { ok: true, text: `${fn(ctx, t)}とはすでに交戦中` };
      { const r = declareWar(ctx, by, t, cause); return { ...r, note: true }; }
    case 'joinWar': return { ...joinWar(ctx, by, t, cause), note: true };
    case 'whitePeace': return { ...doWhitePeace(ctx, by, t, e.base), note: true };
    case 'alliance': return { ...doAlliance(ctx, by, t, e.base, cause), note: true };
    case 'demand': return { ...doDemand(ctx, by, t, e.base, cause), note: true };
    case 'coup': return { ...doCoup(ctx, by, t, e.base, cause), note: true };
    case 'pact': return { ...doPact(ctx, by, t, e.pact, e.days, e.base, cause), note: true };
    case 'relation': {
      if (hostile(ctx, by, t)) return { ok: false, text: `${fn(ctx, t)}とは交戦中で、関係は動かない` };
      const a = Math.round(relation(ctx, by, t));
      addRelation(ctx, by, t, e.add);
      return { ok: true, text: `${fn(ctx, t)}との関係 ${a} → ${Math.round(relation(ctx, by, t))}`, note: true };
    }
    case 'tension': {
      const a = Math.round(w.tension);
      addTension(ctx, e.add);
      return { ok: true, text: `緊張度 ${a} → ${Math.round(w.tension)}`, note: true };
    }
  }
}

export function applyAll(ctx: Ctx, by: CountryId, target: CountryId | null, effects: SimEffect[], cause: Cause): EffectOutcome[] {
  const { w } = ctx;
  let credit: Credit | null = null;
  if (cause.playId !== null && by === w.player) {
    credit = { cause, target, start: w.day, captured: [], enemyLosses: 0, produced: 0, threatened: [], until: null, notes: [] };
    w.credits.push(credit);
  }
  const out: EffectOutcome[] = [];
  for (const e of effects) {
    const r = applyOne(ctx, by, target, e, cause);
    out.push({ ok: r.ok, text: r.text });
    if (!credit) continue;
    if ((r.note || !r.ok) && !credit.notes.includes(r.text)) credit.notes.push(r.text);
    if (r.ok && (e.t === 'mod' || e.t === 'offensive')) credit.until = Math.max(credit.until ?? 0, w.day + e.days);
  }
  return out;
}

// ───────── 見込み ─────────
export function preview(ctx: Ctx, by: CountryId, t: CountryId, effects: SimEffect[]): TargetPreview {
  const out: TargetPreview = { chance: null, lines: [], warnings: [] };
  if (!active(ctx, t)) { out.warnings.push('対象がもう存在しない'); return out; }
  const { w } = ctx;
  const name = fn(ctx, t);
  const foe = hostile(ctx, by, t);
  const ratio = (): string => {
    const v = powerRatio(ctx, by, t);
    return `戦力比 ${v >= 10 ? Math.round(v) : round1(v)} : 1${v < 0.8 ? '（不利）' : v > 1.8 ? '（優勢）' : ''}`;
  };
  const alone = (extra: string): void => { if (!out.warnings.includes(extra)) out.warnings.push(extra); };
  const line = (s: string): void => { if (!out.lines.includes(s)) out.lines.push(s); };
  const setChance = (p: number): void => { if (out.chance === null) out.chance = p; };
  const checkFront = (): void => {
    const r = reach(ctx, by, t);
    // 画面（src/ui）が「接する前線がない」「制海権がなく」の文言で、軍の届かない国を畳む。この 2 つは変えない
    if (r === 'none') alone('接する前線がない。攻勢は届かない');
    if (r === 'blocked') alone('制海権がなく、上陸できない見込み');
  };
  for (const e of effects) {
    switch (e.t) {
      case 'declareWar': {
        if (foe) break;
        if (!canDeclare(ctx, by, t)) { alone(pactBetween(w, by, t) ? '条約の期間中で、宣戦できない' : '宣戦できない相手'); break; }
        line(ratio());
        const boss = cs(ctx, t).overlord;
        const raw = rawness(ctx, by, boss ?? t);
        if (raw > 0) alone(`世界がまだ平穏で、開戦の準備が足りない。1 年半の間、攻撃 −${Math.round(-K.RAW_ATTACK * raw)}%、相手の守りも固い。士気 −${Math.round(-K.RAW_MORALE * raw)}`);
        if (boss) alone(`${name}は${fn(ctx, boss)}の従属国。${fn(ctx, boss)}との戦争になる`);
        const lead = boss ?? t;
        const guards = guarantorsOf(ctx, lead, by);
        const friends = [...new Set([...blocOf(ctx, lead), ...guards.flatMap((g) => blocOf(ctx, g))])]
          .filter((x) => x !== t && x !== lead && x !== by && !sameFaction(w, x, by));
        if (guards.length) line(`${nameList(ctx, guards)}が参戦する見込み（独立保障）`);
        else if (friends.length) line(`${nameList(ctx, friends)}が参戦する（同盟）`);
        if (friends.length === 1) alone(`${fn(ctx, friends[0])}も敵に回りうる`);
        else if (friends.length) alone(`${nameList(ctx, friends, 2).replace(/など\d+か国$/, '')}など ${friends.length} か国が敵に回りうる`);
        checkFront();
        break;
      }
      case 'offensive':
        line(ratio());
        checkFront();
        break;
      case 'joinWar': {
        const war = joinableWar(ctx, by, t);
        if (!war) { alone('加われる戦争がない'); break; }
        const foes = war.attackers.includes(t) ? war.defenders : war.attackers;
        line(`${war.name}に加わり、${nameList(ctx, foes)}と戦う`);
        break;
      }
      case 'whitePeace': {
        setChance(whiteChance(ctx, by, t, e.base));
        line('成立すれば占領地は元の国に戻り、3 年の停戦になる');
        break;
      }
      case 'alliance': {
        setChance(allianceChance(ctx, by, t, e.base));
        line(`関係 ${Math.round(relation(ctx, by, t))}`);
        const f = factionOf(w, t);
        if (f && f.leader === t && !factionOf(w, by)) line(`成立すれば${f.name}に加わる`);
        alone('相手が攻められると自動で参戦する');
        if (inWar(ctx, t)) line(`${name}は戦争中。参戦は別に選ぶ`);
        break;
      }
      case 'demand': {
        setChance(demandChance(ctx, by, t, e.base));
        line(ratio());
        const home = ctx.st.core[ctx.st.cIdx[t]].filter((r) => w.regions[ctx.st.R[r].id].owner === t).length;
        line(home <= 1 ? `通れば${name}を併合する` : `通れば${name}の 1 地域を得る`);
        alone('断られると関係が下がり、緊張度が上がる');
        break;
      }
      case 'coup':
        setChance(coupChance(ctx, by, t, e.base));
        line(`${name}の士気 ${Math.round(cs(ctx, t).morale)}（低いほど成功しやすい）`);
        break;
      case 'pact':
        if (e.pact === 'guarantee') alone('相手が攻められると自動で参戦する');
        else { setChance(e.base >= 100 ? 95 : napChance(ctx, by, t, e.base)); line(`${Math.round(e.days / 365)} 年の間、互いに攻められない`); }
        break;
      case 'relation':
        if (!foe) line(`関係 ${Math.round(relation(ctx, by, t))} → ${Math.round(clamp(relation(ctx, by, t) + e.add, -100, 100))}`);
        break;
      case 'stat':
        if (e.who === 'target' && (e.stat === 'army' || e.stat === 'navy')) line(`${name}の${STAT_NAME[e.stat]} ${round1(cs(ctx, t)[e.stat])}`);
        break;
      case 'mod':
        if (e.who === 'target' && e.mod === 'industry') line(`${name}は${inWar(ctx, t) ? '戦争中' : '平時'}`);
        break;
      case 'tension': break;
    }
  }
  if (!out.lines.length) line(`${def(ctx, t).major ? '列強' : '小国'}。関係 ${Math.round(relation(ctx, by, t))}`);
  out.lines = out.lines.slice(0, 3);
  return out;
}
