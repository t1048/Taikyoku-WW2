// 開戦・参戦・戦争の終わり（§6.2、§6.5）、陣営の出入り、占領地の返還と解放（§6.4）。
import type { Cause, CountryId, Faction, War } from '../types.ts';
import { dateToDay, nextRandom } from '../types.ts';
import { HONOR_BONUS, WAR_NAMES, WORLD_WAR } from './aiData.ts';
import { K } from './constants.ts';
import type { Ctx } from './core.ts';
import {
  AI_CAUSE, active, addMorale, addPact, addRelation, addTension, clamp, comrades, cs, def, electLeader, emit, enemiesOf, factionOf,
  family, fn, hostile, isPlayer, nameList, pactBetween, pairKey, puppetsOf, sameFaction, setControl, sn, warsChanged,
} from './core.ts';
import { power } from './economy.ts';

// ───────── 陣営 ─────────
/** c と傀儡を陣営に入れる。加盟国の誰かと交戦中なら失敗 */
export function joinFaction(ctx: Ctx, c: CountryId, f: Faction): boolean {
  const group = [c, ...puppetsOf(ctx, c)];
  if (f.members.includes(c)) return true;
  if (group.some((g) => f.members.some((m) => hostile(ctx, g, m)))) return false;
  leaveFaction(ctx, c);
  for (const g of group) if (!f.members.includes(g)) f.members.push(g);
  return true;
}
export function leaveFaction(ctx: Ctx, c: CountryId): void {
  const f = factionOf(ctx.w, c);
  if (!f) return;
  const gone = [c, ...puppetsOf(ctx, c)];
  f.members = f.members.filter((m) => !gone.includes(m));
  const alive = f.members.filter((m) => active(ctx, m));
  const alone = alive.length <= 1 && !(f.id === 'axis' || f.id === 'comintern');
  // 列強が 1 つも残らない陣営は解散する（小国だけの「枢軸」を残さない）
  if (alone || !alive.some((m) => def(ctx, m).major)) {
    ctx.w.factions = ctx.w.factions.filter((x) => x !== f);
    return;
  }
  if (!alive.includes(f.leader)) f.leader = electLeader(ctx, alive, (x) => power(ctx, x));
}
export function ensureFaction(ctx: Ctx, leader: CountryId): Faction {
  const now = factionOf(ctx.w, leader);
  if (now) return now;
  const f: Faction = { id: 'f' + ctx.w.nextId++, name: `${fn(ctx, leader)}陣営`, leader, members: [leader, ...puppetsOf(ctx, leader)] };
  ctx.w.factions.push(f);
  return f;
}

// ───────── 開戦 ─────────
export function canDeclare(ctx: Ctx, a: CountryId, t0: CountryId): boolean {
  if (a === t0 || !active(ctx, a) || !active(ctx, t0) || cs(ctx, a).overlord !== null) return false;
  const t = cs(ctx, t0).overlord ?? t0;
  return t !== a && active(ctx, t) && !hostile(ctx, a, t) && !hostile(ctx, a, t0) && !sameFaction(ctx.w, a, t) && !pactBetween(ctx.w, a, t)
    && !pactBetween(ctx.w, a, t0);
}
/** 国と傀儡。陣営に入っていれば全員とその傀儡 */
export function blocOf(ctx: Ctx, c: CountryId): CountryId[] {
  const out: CountryId[] = [];
  const add = (x: CountryId): void => { if (active(ctx, x) && !out.includes(x)) out.push(x); };
  add(c);
  puppetsOf(ctx, c).forEach(add);
  for (const m of factionOf(ctx.w, c)?.members ?? []) { add(m); puppetsOf(ctx, m).forEach(add); }
  return out;
}
export function honorChance(ctx: Ctx, g: CountryId, a: CountryId): number {
  if (isPlayer(ctx, g) || hostile(ctx, g, a)) return 100;
  let p = K.GUARANTEE_BASE + ctx.w.tension * K.GUARANTEE_TENSION + (HONOR_BONUS[g] ?? 0);
  if (g === 'GBR' || g === 'FRA') {
    if (ctx.w.fluctuations.includes('fl_appease')) p -= 30;
    if (ctx.w.fluctuations.includes('fl_firm')) p += 25;
  }
  if (cs(ctx, a).bloc === 'comintern') p += K.GUARANTEE_RED;
  if (pactBetween(ctx.w, g, a)) p *= K.GUARANTEE_TRUCE;
  return clamp(p, 0, 100);
}
/** 保障国。すでに防衛側の陣営にいる国と、攻め手の仲間は除く */
export function guarantorsOf(ctx: Ctx, t: CountryId, a: CountryId): CountryId[] {
  const own = blocOf(ctx, t);
  const out: CountryId[] = [];
  for (const p of ctx.w.pacts) {
    if (p.kind !== 'guarantee' || p.b !== t || p.a === a || own.includes(p.a) || out.includes(p.a)) continue;
    if (active(ctx, p.a) && cs(ctx, p.a).overlord === null && !sameFaction(ctx.w, p.a, a)) out.push(p.a);
  }
  return out;
}
export function warName(ctx: Ctx, a: CountryId, b: CountryId): string {
  return WAR_NAMES[pairKey(a, b)] ?? `${sn(ctx, a)}・${sn(ctx, b)}戦争`;
}
/** 列強どうしの開戦に備えが足りない度合い 0〜1 */
export function rawness(ctx: Ctx, a: CountryId, t: CountryId): number {
  if (!def(ctx, a).major || !def(ctx, t).major) return 0;
  const from = dateToDay(K.RAW_FROM);
  const end = dateToDay(K.RAW_END);
  return clamp((end - ctx.w.day) / (end - from), 0, 1) * clamp((K.RAW_T - ctx.w.tension) / K.RAW_SPAN, 0, 1);
}
const majors = (ctx: Ctx, ids: CountryId[]): number => ids.filter((x) => def(ctx, x).major).length;
const setLeaders = (ctx: Ctx, war: War): void => {
  war.attackLeader = electLeader(ctx, war.attackers, (x) => power(ctx, x));
  war.defendLeader = electLeader(ctx, war.defenders, (x) => power(ctx, x));
};
function dropPacts(ctx: Ctx): void {
  ctx.w.pacts = ctx.w.pacts.filter((p) => !hostile(ctx, p.a, p.b));
}
const mergeHead = (a: string, b: string): string => (a.length + b.length <= 19 ? `${a}、${b}に合流` : `${a}、より大きな戦争に合流`);
/** 同じ顔ぶれの列強が両側で向き合う 2 つの戦争を 1 つにまとめる（大戦が別々の戦争に割れないように） */
function mergeWars(ctx: Ctx, first: War): War {
  let war = first;
  for (let i = 0; i < ctx.w.wars.length; i++) {
    const other = ctx.w.wars[i];
    if (other === war) continue;
    const shared = (a: CountryId[], b: CountryId[]): boolean => a.some((x) => b.includes(x) && def(ctx, x).major);
    for (const flip of [false, true]) {
      const [oa, od] = flip ? [other.defenders, other.attackers] : [other.attackers, other.defenders];
      if (!shared(war.attackers, oa) || !shared(war.defenders, od)) continue;
      if (war.attackers.some((x) => od.includes(x)) || war.defenders.some((x) => oa.includes(x))) continue;
      const allied = (a: CountryId[], b: CountryId[]): boolean => a.some((x) => b.some((y) => x !== y && hostile(ctx, x, y)));
      const treaty = (a: CountryId[], b: CountryId[]): boolean => a.some((x) => b.some((y) => sameFaction(ctx.w, x, y) || pactBetween(ctx.w, x, y) !== null));
      if (allied(war.attackers, oa) || allied(war.defenders, od) || treaty(war.attackers, od) || treaty(war.defenders, oa)) continue;
      const size = (x: War): number => (x.name === WORLD_WAR ? 100 : 0) + x.attackers.length + x.defenders.length;
      const [keep, gone] = size(war) >= size(other) ? [war, other] : [other, war];
      const same = keep === war ? [oa, od] : flip ? [war.defenders, war.attackers] : [war.attackers, war.defenders];
      for (const x of same[0]) if (!keep.attackers.includes(x)) keep.attackers.push(x);
      for (const x of same[1]) if (!keep.defenders.includes(x)) keep.defenders.push(x);
      keep.lastChange = Math.max(keep.lastChange, gone.lastChange);
      ctx.w.wars = ctx.w.wars.filter((x) => x !== gone);
      ctx.w.pastWars.push({ id: gone.id, name: gone.name, start: gone.start, end: ctx.w.day, outcome: `${keep.name}に合流`, winner: null });
      setLeaders(ctx, keep);
      warsChanged(ctx);
      emit(ctx, 'war', 2, mergeHead(gone.name, keep.name), '別々の戦いが、ひとつの大きな戦争になった。', [keep.attackLeader, keep.defendLeader]);
      war = keep;
      i = -1;
      break;
    }
  }
  return war;
}
function checkWorldWar(ctx: Ctx, joined: War): void {
  const war = mergeWars(ctx, joined);
  const a = majors(ctx, war.attackers);
  const d = majors(ctx, war.defenders);
  if (a + d < 4 || Math.max(a, d) < 2) return;
  if ([...ctx.w.wars, ...ctx.w.pastWars].some((x) => x.name === WORLD_WAR)) return;
  const old = war.name;
  war.name = WORLD_WAR;
  emit(ctx, 'war', 3, '戦火は広がり、第二次世界大戦へ', `${old}は${nameList(ctx, [...war.attackers, ...war.defenders], 4)}を巻き込む大戦になった。`,
    [war.attackLeader, war.defendLeader]);
}

export function declareWar(ctx: Ctx, a: CountryId, t0: CountryId, cause: Cause): { ok: boolean; text: string } {
  const { w } = ctx;
  if (!canDeclare(ctx, a, t0)) return { ok: false, text: `${fn(ctx, t0)}には宣戦できない` };
  const t = cs(ctx, t0).overlord ?? t0;
  const raw = rawness(ctx, a, t);
  // 参加の判定は 1 国 1 度だけ。防衛側を先に決める
  const defenders: CountryId[] = [];
  const addDef = (x: CountryId): void => {
    if (!defenders.includes(x) && active(ctx, x) && x !== a && !sameFaction(w, x, a) && !family(ctx, x, a)) defenders.push(x);
  };
  blocOf(ctx, t).forEach(addDef);
  const broke: CountryId[] = [];
  const kept: CountryId[] = [];
  for (const g of guarantorsOf(ctx, t, a)) {
    if (defenders.includes(g)) continue;
    const p = honorChance(ctx, g, a);
    if (p >= 100 || nextRandom(w) * 100 < p) { kept.push(g); blocOf(ctx, g).forEach(addDef); } else broke.push(g);
  }
  const attackers: CountryId[] = [a, ...puppetsOf(ctx, a)];
  for (const m of factionOf(w, a)?.members ?? []) {
    if (attackers.includes(m) || !active(ctx, m) || cs(ctx, m).overlord !== null || isPlayer(ctx, m)) continue;
    if (defenders.includes(m) || defenders.some((d) => sameFaction(w, d, m)) || defenders.some((d) => pactBetween(w, m, d))) continue;
    if (nextRandom(w) < K.ALLY_ATTACK_JOIN) attackers.push(m, ...puppetsOf(ctx, m));
  }
  // 防衛側の誰かがすでに a と戦っていれば、その戦争に加わる
  const sideOf = (war: War, c: CountryId): CountryId[] | null => (war.attackers.includes(c) ? war.attackers : war.defenders.includes(c) ? war.defenders : null);
  let war: War | null = null;
  for (const x of w.wars) {
    const mine = sideOf(x, a);
    if (!mine) continue;
    const foes = mine === x.attackers ? x.defenders : x.attackers;
    if (defenders.some((d) => foes.includes(d)) && (!war || x.attackers.length + x.defenders.length > war.attackers.length + war.defenders.length)) war = x;
  }
  const fresh = !war;
  const before = war ? [...war.attackers, ...war.defenders] : [];
  if (!war) {
    war = { id: w.nextId++, name: warName(ctx, a, t), start: w.day, lastChange: w.day, attackers: [], defenders: [], attackLeader: a, defendLeader: t };
    w.wars.push(war);
  }
  const mySide = fresh || war.attackers.includes(a) ? war.attackers : war.defenders;
  const foeSide = mySide === war.attackers ? war.defenders : war.attackers;
  for (const x of defenders) if (!mySide.includes(x) && !foeSide.includes(x)) foeSide.push(x);
  for (const x of attackers) if (!mySide.includes(x) && !foeSide.includes(x)) mySide.push(x);
  war.lastChange = w.day;
  setLeaders(ctx, war);
  warsChanged(ctx);
  dropPacts(ctx);

  for (const x of defenders) if (!before.includes(x)) addMorale(ctx, x, K.DEFEND_MORALE);
  if (raw > 0) {
    const until = w.day + K.RAW_DAYS;
    for (const x of [...attackers, ...defenders]) {
      if (before.includes(x) || !def(ctx, x).major) continue;
      const push = (key: 'attack' | 'defense', pct: number, label: string): void => {
        cs(ctx, x).modifiers.push({ key, pct: Math.round(pct * raw), until, vs: null, cause: { kind: 'system', id: 'raw', label, playId: null } });
      };
      push('attack', attackers.includes(x) ? K.RAW_ATTACK : K.RAW_COUNTER, '準備不足の開戦');
      push('defense', K.RAW_DEFENSE, '緊急の国境防衛');
    }
    addMorale(ctx, a, K.RAW_MORALE * raw);
  }
  const s = cs(ctx, a);
  if (!isPlayer(ctx, a)) s.focus = { target: t, until: w.day + K.FOCUS_DAYS, cause: AI_CAUSE };

  const am = def(ctx, a).major;
  const tm = def(ctx, t).major;
  addTension(ctx, am && tm ? K.T_MAJOR_MAJOR : am || tm ? K.T_MAJOR_MINOR : K.T_MINOR);
  const others = [...defenders, ...attackers].filter((x) => x !== t && x !== a && !before.includes(x));
  for (const x of others) if (def(ctx, x).major && (defenders.includes(x) ? am : tm)) addTension(ctx, K.T_MAJOR_MAJOR);

  const player = w.player;
  const mine = [...defenders, ...attackers].includes(player);
  emit(ctx, 'war', am || tm || mine ? 3 : 2, `${sn(ctx, a)}、${sn(ctx, t)}に宣戦布告`,
    fresh ? `${war.name}が始まった。` : `${war.name}に新たな戦線が開いた。`, [a, t], def(ctx, t).capital, cause);
  ctx.out.fx.push({ fx: 'war', a, b: t });
  const byDef = others.filter((x) => defenders.includes(x));
  const byAtt = others.filter((x) => !defenders.includes(x) && attackers.includes(x));
  if (byDef.length) {
    const free = byDef.filter((x) => cs(ctx, x).overlord === null);
    const show = free.length ? free : byDef;
    const why = kept.length ? `${nameList(ctx, kept)}が独立の保障を守り、仲間も続いた。` : `${sn(ctx, t)}の仲間が約束を守った。`;
    emit(ctx, 'join', majors(ctx, byDef) || byDef.includes(player) ? 3 : 2, `${nameList(ctx, show, 2)}、${sn(ctx, a)}に宣戦`, why, [...show.slice(0, 4), a]);
    const lead = electLeader(ctx, show, (x) => power(ctx, x));
    ctx.out.fx.push({ fx: 'war', a: lead, b: a });
  }
  if (byAtt.some((x) => cs(ctx, x).overlord === null)) {
    const free = byAtt.filter((x) => cs(ctx, x).overlord === null);
    emit(ctx, 'join', majors(ctx, free) ? 3 : 2, `${nameList(ctx, free, 2)}、${sn(ctx, a)}の側で参戦`, '同じ陣営の国が戦列に加わった。', [...free.slice(0, 4), a, t]);
  }
  for (const g of broke) {
    addRelation(ctx, g, t, -20);
    emit(ctx, 'diplomacy', 2, `${sn(ctx, g)}、保障を履行せず`, `${fn(ctx, t)}を守るという約束は果たされなかった。`, [g, t]);
  }
  w.pacts = w.pacts.filter((p) => !(p.kind === 'guarantee' && p.b === t && broke.includes(p.a)));
  checkWorldWar(ctx, war);
  return { ok: true, text: `${fn(ctx, t)}に宣戦布告` };
}

/** f の側で加われる最大の戦争 */
export function joinableWar(ctx: Ctx, c: CountryId, f: CountryId): War | null {
  let best: War | null = null;
  for (const x of ctx.w.wars) {
    const side = x.attackers.includes(f) ? x.attackers : x.defenders.includes(f) ? x.defenders : null;
    if (!side || side.includes(c)) continue;
    const foes = side === x.attackers ? x.defenders : x.attackers;
    if (foes.includes(c) || side.some((s) => hostile(ctx, s, c))) continue;
    if (foes.some((o) => sameFaction(ctx.w, o, c) || family(ctx, o, c) || pactBetween(ctx.w, o, c))) continue;
    if (!best || x.attackers.length + x.defenders.length > best.attackers.length + best.defenders.length) best = x;
  }
  return best;
}
export function joinWar(ctx: Ctx, c: CountryId, f: CountryId, cause: Cause): { ok: boolean; text: string } {
  const war = active(ctx, c) && cs(ctx, c).overlord === null ? joinableWar(ctx, c, f) : null;
  if (!war) return { ok: false, text: `${fn(ctx, f)}の側で加われる戦争がない` };
  addToSide(ctx, war, c, f);
  const foes = war.attackers.includes(c) ? war.defenders : war.attackers;
  const lead = war.attackers.includes(c) ? war.defendLeader : war.attackLeader;
  const big = def(ctx, c).major;
  if (big) addTension(ctx, majors(ctx, foes) ? K.T_MAJOR_MAJOR : K.T_MAJOR_MINOR);
  emit(ctx, 'join', big || [c, f, lead].includes(ctx.w.player) ? 3 : 2, `${sn(ctx, c)}、${sn(ctx, f)}の側で参戦`,
    `${fn(ctx, c)}は${war.name}に加わり、${fn(ctx, lead)}と戦う。`, [c, f, lead], null, cause);
  ctx.out.fx.push({ fx: 'war', a: c, b: lead });
  const fac = factionOf(ctx.w, f);
  if (fac && fac.leader === f && !factionOf(ctx.w, c) && joinFaction(ctx, c, fac)) {
    emit(ctx, 'alliance', 2, `${sn(ctx, c)}、${fac.name}に加わる`, `${fn(ctx, f)}と運命を共にする。`, [c, f], null, cause);
  }
  checkWorldWar(ctx, war);
  return { ok: true, text: `${fn(ctx, f)}の側で${war.name}に参戦した` };
}
/** 名簿に足すだけ。c の傀儡も加わる */
export function addToSide(ctx: Ctx, war: War, c: CountryId, f: CountryId): void {
  const side = war.attackers.includes(f) ? war.attackers : war.defenders;
  const foes = side === war.attackers ? war.defenders : war.attackers;
  for (const x of [c, ...puppetsOf(ctx, c)]) if (!side.includes(x) && !foes.includes(x)) side.push(x);
  setLeaders(ctx, war);
  warsChanged(ctx);
  dropPacts(ctx);
}

// ───────── 戦争の終わり ─────────
/** 敵対していない 2 国間の占領地を所有国に返す。講和を待つ国の領土は触らない */
export function returnOccupied(ctx: Ctx): void {
  const { st, w } = ctx;
  const waiting = w.pendingPeace.flatMap((p) => (p.kind === 'settlement' ? [p.loser] : []));
  const back = new Map<CountryId, string[]>();
  for (const d of st.R) {
    const s = w.regions[d.id];
    if (s.owner === s.controller || hostile(ctx, s.owner, s.controller) || waiting.includes(s.owner)) continue;
    if (!active(ctx, s.owner)) { s.owner = s.controller; continue; }
    setControl(ctx, d.id, s.owner);
    back.set(s.owner, [...(back.get(s.owner) ?? []), d.id]);
  }
  for (const [to, regions] of back) ctx.out.fx.push({ fx: 'transfer', regions, to });
}

/** 名簿から外す。残った戦争の後始末は closeWars */
export function removeFromWars(ctx: Ctx, ids: CountryId[], only: War | null = null): void {
  for (const war of ctx.w.wars) {
    if (only && war !== only) continue;
    if (![...war.attackers, ...war.defenders].some((x) => ids.includes(x))) continue;
    war.attackers = war.attackers.filter((x) => !ids.includes(x));
    war.defenders = war.defenders.filter((x) => !ids.includes(x));
    if (war.attackers.length && !war.attackers.includes(war.attackLeader)) war.attackLeader = electLeader(ctx, war.attackers, (x) => power(ctx, x));
    if (war.defenders.length && !war.defenders.includes(war.defendLeader)) war.defendLeader = electLeader(ctx, war.defenders, (x) => power(ctx, x));
  }
  warsChanged(ctx);
}
/** 片側が空の戦争を閉じる。led = 降伏した国が指導国だった戦争。そこに小国だけが残れば白紙和平にする */
export function closeWars(ctx: Ctx, led: War[], outcome: string, winner: CountryId | null): void {
  for (const war of [...ctx.w.wars]) {
    if (!war.attackers.length || !war.defenders.length) endWar(ctx, war, outcome, winner, K.TRUCE_WHITE);
    else if (led.includes(war) && (majors(ctx, war.attackers) === 0 || majors(ctx, war.defenders) === 0)) {
      endWar(ctx, war, outcome, winner, K.TRUCE_WHITE);
    }
  }
  returnOccupied(ctx);
}

export function endWar(ctx: Ctx, war: War, outcome: string, winner: CountryId | null, truce: number): void {
  const { w } = ctx;
  const A = war.attackers;
  const D = war.defenders;
  w.wars = w.wars.filter((x) => x !== war);
  w.pastWars.push({ id: war.id, name: war.name, start: war.start, end: w.day, outcome, winner });
  warsChanged(ctx);
  for (const a of A) for (const d of D) if (!hostile(ctx, a, d) && active(ctx, a) && active(ctx, d)) addPact(ctx, 'truce', a, d, truce);
  addTension(ctx, K.T_WAR_END);
  returnOccupied(ctx);
  const all = [...A, ...D];
  const mine = all.includes(w.player);
  if (winner !== null && A.length && D.length) {
    emit(ctx, 'peace', mine || war.name === WORLD_WAR ? 3 : 2, `${war.name}、${sn(ctx, winner)}側の勝利で終結`, `${outcome}を受け、残る国々も矛を収めた。`, [war.attackLeader, war.defendLeader]);
    ctx.out.fx.push({ fx: 'peace', countries: all });
  } else if (winner === null && A.length && D.length) {
    emit(ctx, 'peace', mine || war.name === WORLD_WAR ? 3 : 2, `${war.name}、停戦が成立`, `${outcome}。占領地は元の国に戻された。`, [war.attackLeader, war.defendLeader]);
    ctx.out.fx.push({ fx: 'peace', countries: all });
  }
}
/** c（指導国なら側の全員）を戦争から抜く */
export function whitePeace(ctx: Ctx, war: War, c: CountryId, outcome: string): void {
  if (war.attackLeader === c || war.defendLeader === c) { endWar(ctx, war, outcome, null, K.TRUCE_WHITE); return; }
  const foes = war.attackers.includes(c) ? war.defenders : war.attackers;
  const lead = war.attackers.includes(c) ? war.defendLeader : war.attackLeader;
  const group = [c, ...puppetsOf(ctx, c)];
  removeFromWars(ctx, group, war);
  for (const g of group) for (const f of foes) if (!hostile(ctx, g, f)) addPact(ctx, 'truce', g, f, K.TRUCE_WHITE);
  emit(ctx, 'peace', group.includes(ctx.w.player) ? 3 : 2, `${sn(ctx, c)}、${sn(ctx, lead)}と単独で講和`, `${war.name}から離れた。`, [c, lead]);
  ctx.out.fx.push({ fx: 'peace', countries: [...group, lead] });
  if (!war.attackers.length || !war.defenders.length) endWar(ctx, war, outcome, null, K.TRUCE_WHITE);
  returnOccupied(ctx);
}

// ───────── 解放と復活 ─────────
/** 国をよみがえらせる。戦争への参加は呼び出し側 */
export function revive(ctx: Ctx, c: CountryId, sponsor: CountryId): void {
  const s = cs(ctx, c);
  s.status = 'active';
  s.overlord = null;
  s.army = K.REVIVE_ARMY;
  s.navy = 0;
  s.air = 0;
  s.morale = K.REVIVE_MORALE;
  s.exhaustion = 0;
  s.focus = null;
  s.losses = 0;
  const f = factionOf(ctx.w, cs(ctx, sponsor).overlord ?? sponsor);
  if (f) joinFaction(ctx, c, f);
}
/** 占領した地域を誰が持つかを決める。戻り値は新しい支配国 */
export function liberate(ctx: Ctx, r: number, by: CountryId): CountryId {
  const d = ctx.st.R[r];
  const s = ctx.w.regions[d.id];
  const ally = (x: CountryId): boolean => active(ctx, x) && (comrades(ctx, by, x) || family(ctx, by, x) || sameFaction(ctx.w, by, x)) && !hostile(ctx, by, x);
  const core = d.core;
  let holder = by;
  if (core === by) s.owner = by;
  else if (core && core !== s.owner && ally(core)) { s.owner = core; holder = core; }
  else if (core && cs(ctx, core).status === 'exile' && hostile(ctx, by, s.controller)) {
    const from = s.controller;
    revive(ctx, core, by);
    s.owner = core;
    holder = core;
    cs(ctx, core).capital = d.id;
    const war = ctx.w.wars.find((x) => (x.attackers.includes(by) && x.defenders.includes(from)) || (x.defenders.includes(by) && x.attackers.includes(from)));
    if (war) addToSide(ctx, war, core, by);
    emit(ctx, 'politics', 2, `${fn(ctx, core)}、祖国に復帰`, `亡命していた政府が${d.name}に戻った。`, [core, by], d.id);
  } else if (s.owner !== by && active(ctx, s.owner) && !hostile(ctx, by, s.owner)) holder = s.owner;
  setControl(ctx, d.id, holder);
  return holder;
}
export function enemyMajorsOf(ctx: Ctx, c: CountryId): CountryId[] {
  return enemiesOf(ctx, c).filter((x) => def(ctx, x).major);
}
