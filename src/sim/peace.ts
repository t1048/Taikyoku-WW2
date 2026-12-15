// 降伏と講和（§6.3〜6.5）、傀儡の独立（§7）。
import type { CountryId, PeaceAnswer, SettlementChoice, War } from '../types.ts';
import { nextRandom } from '../types.ts';
import { K } from './constants.ts';
import type { Ctx } from './core.ts';
import {
  active, addMorale, addPact, addRelation, addTension, cs, def, electLeader, emit, enemiesOf, factionOf, fn, homeLost, hostile, inWar,
  isPlayer, puppetsOf, rs, setControl, sn,
} from './core.ts';
import { power } from './economy.ts';
import { addToSide, closeWars, endWar, enemyMajorsOf, joinFaction, leaveFaction, removeFromWars, revive, whitePeace } from './war.ts';

const CHOICES: SettlementChoice[] = ['annex', 'puppet', 'lenient'];

// ───────── 降伏 ─────────
function mustSurrender(ctx: Ctx, c: CountryId): boolean {
  const d = def(ctx, c);
  const s = cs(ctx, c);
  const lost = homeLost(ctx, c);
  const ctrl = rs(ctx, d.capital).controller;
  if (ctrl !== c && hostile(ctx, c, ctrl) && lost >= d.surrenderAt) return true;
  if (lost >= K.SURRENDER_ALL) return true;
  return s.morale <= 0 && (lost >= K.SURRENDER_MORALE_LOST || s.exhaustion >= K.SURRENDER_MORALE_EXH);
}
function moveCapital(ctx: Ctx, c: CountryId): void {
  const s = cs(ctx, c);
  const orig = def(ctx, c).capital;
  if (s.capital !== orig && rs(ctx, orig).controller === c) {
    s.capital = orig;
    emit(ctx, 'politics', 2, `${sn(ctx, c)}、首都を${ctx.st.R[ctx.st.rIdx[orig]].name}に戻す`, '政府の機関が元の都へ帰った。', [c], orig);
    return;
  }
  if (rs(ctx, s.capital).controller === c) return;
  let best = -1;
  for (const r of ctx.st.core[ctx.st.cIdx[c]]) {
    if (ctx.w.regions[ctx.st.R[r].id].controller === c && (best < 0 || ctx.st.coreWeight[r] > ctx.st.coreWeight[best])) best = r;
  }
  if (best < 0) return;
  s.capital = ctx.st.R[best].id;
  addMorale(ctx, c, K.RELOCATE_MORALE);
  emit(ctx, 'politics', 2, `${sn(ctx, c)}、${ctx.st.R[best].name}へ遷都`, `${fn(ctx, c)}は首都を移し、戦いを続ける。`, [c], s.capital);
}

export function surrenderDay(ctx: Ctx): void {
  for (const c of ctx.st.C) {
    if (!active(ctx, c.id)) continue;
    if (inWar(ctx, c.id) && mustSurrender(ctx, c.id)) surrender(ctx, c.id);
    else moveCapital(ctx, c.id);
  }
}

function beneficiary(ctx: Ctx, loser: CountryId, side: CountryId[], led: CountryId): CountryId {
  const sum = new Map<CountryId, number>();
  for (const r of ctx.st.core[ctx.st.cIdx[loser]]) {
    const ctrl = ctx.w.regions[ctx.st.R[r].id].controller;
    if (!side.includes(ctrl)) continue;
    const boss = cs(ctx, ctrl).overlord ?? ctrl;
    sum.set(boss, (sum.get(boss) ?? 0) + ctx.st.coreWeight[r]);
  }
  let best: CountryId | null = null;
  for (const x of ctx.st.C) if (sum.has(x.id) && (best === null || sum.get(x.id)! > sum.get(best)!)) best = x.id;
  // 小国だけが占領していても、列強が戦っていれば列強が講和をまとめる
  if (best !== null && !def(ctx, best).major) best = ctx.st.C.filter((x) => x.major && sum.has(x.id)).map((x) => x.id)[0] ?? (def(ctx, led).major ? led : best);
  const pick = best ?? led;
  return cs(ctx, pick).overlord ?? pick;
}
function aiChoice(ctx: Ctx, loser: CountryId, ben: CountryId): SettlementChoice {
  const big = def(ctx, loser).major || ctx.st.core[ctx.st.cIdx[loser]].length >= 4;
  if (big) return cs(ctx, ben).bloc === 'west' ? 'lenient' : 'puppet';
  return cs(ctx, ben).aggression >= K.GREED_AGG || def(ctx, ben).aggression >= K.GREED_AGG ? 'annex' : 'lenient';
}

/** 見出しに使う戦争の名: 勝った国と向き合う戦争のうち最大のもの */
function mainWar(wars: War[], loser: CountryId, ben: CountryId): string {
  const faced = wars.filter((x) => (x.attackers.includes(loser) ? x.defenders : x.attackers).includes(ben));
  const size = (x: War): number => x.attackers.length + x.defenders.length;
  return (faced.length ? faced : wars).reduce((a, b) => (size(b) > size(a) ? b : a)).name;
}

function surrender(ctx: Ctx, loser: CountryId): void {
  const { w } = ctx;
  const player = isPlayer(ctx, loser);
  const side = enemiesOf(ctx, loser).filter((x) => active(ctx, x));
  if (!side.length) return;
  const wars = w.wars.filter((x) => x.attackers.includes(loser) || x.defenders.includes(loser));
  const led = wars.filter((x) => x.attackLeader === loser || x.defendLeader === loser);
  const ben = beneficiary(ctx, loser, side, electLeader(ctx, side, (x) => power(ctx, x)));
  w.defeated.push({ country: loser, day: w.day, by: ben, side });
  const ours = [loser, ben].includes(w.player) || side.includes(w.player);
  emit(ctx, 'surrender', def(ctx, loser).major || ours ? 3 : 2, `${sn(ctx, loser)}、${sn(ctx, ben)}に降伏`,
    `${mainWar(wars, loser, ben)}で${fn(ctx, loser)}が武器を置いた。`, [loser, ben], def(ctx, loser).capital);

  // 傀儡は独立して一緒に抜ける。全員と停戦
  const puppets = puppetsOf(ctx, loser);
  const s = cs(ctx, loser);
  // 従属を強いられていた国は、元の立場に戻る
  if (s.overlord !== null) s.bloc = def(ctx, loser).bloc;
  s.overlord = null;
  leaveFaction(ctx, loser);
  for (const p of puppets) {
    cs(ctx, p).overlord = null;
    if (def(ctx, p).major) cs(ctx, p).bloc = def(ctx, p).bloc;
    leaveFaction(ctx, p);
  }
  w.pacts = w.pacts.filter((p) => p.a !== loser && !(p.b === loser && p.kind !== 'truce'));
  const foes = new Map([loser, ...puppets].map((g) => [g, enemiesOf(ctx, g)]));
  removeFromWars(ctx, [loser, ...puppets]);
  for (const [g, list] of foes) for (const f of list) if (active(ctx, f)) addPact(ctx, 'truce', g, f, K.TRUCE_SETTLE);
  s.focus = null;
  s.aggression *= K.AGGRESSION_DEFEATED;
  if (def(ctx, loser).major) addTension(ctx, K.T_MAJOR_FALL);

  if (player) w.end = { day: w.day, reason: 'playerDefeated', text: `${sn(ctx, ben)}に降伏` };
  const outcome = `${fn(ctx, loser)}の降伏`;
  if (isPlayer(ctx, ben)) {
    const rec = aiChoice(ctx, loser, ben);
    w.pendingPeace.push({
      id: w.nextId++, kind: 'settlement', loser, recommended: rec, options: CHOICES.map((choice) => ({ choice, text: choiceText(ctx, loser, choice) })),
    });
  } else settle(ctx, loser, ben, aiChoice(ctx, loser, ben));
  closeWars(ctx, led, outcome, ben);
}

function choiceText(ctx: Ctx, loser: CountryId, choice: SettlementChoice): string {
  const name = fn(ctx, loser);
  if (choice === 'annex') return `${name}の領土をすべて得る。国は消え、緊張度が上がり、自国は疲れ、西側諸国の反感を買う`;
  if (choice === 'puppet') return `本土は返し、${name}を従属国にする。工業の一部が届き、共に戦う。占領した植民地は得る`;
  return `領土をすべて返し、5 年の停戦を結ぶ。関係がよくなり、自国の士気が上がり、緊張度が下がる`;
}

// ───────── 講和の処理 ─────────
export function settle(ctx: Ctx, loser: CountryId, ben: CountryId, choice: SettlementChoice): void {
  const { st, w } = ctx;
  const s = cs(ctx, loser);
  const changed: string[] = [];
  const give = (id: string, to: CountryId): void => {
    const r = rs(ctx, id);
    if (r.controller !== to) changed.push(id);
    r.owner = to;
    setControl(ctx, id, to);
    r.progress = 0;
  };
  // 復活: 敗戦国が奪っていた他国の本土を返す
  const revived: CountryId[] = [];
  for (const d of st.R) {
    const r = w.regions[d.id];
    if (r.owner !== loser || !d.core || d.core === loser) continue;
    const holder = r.controller === loser ? ben : r.controller;
    if (active(ctx, d.core) && hostile(ctx, d.core, ben)) { give(d.id, holder); continue; }
    if (!active(ctx, d.core)) {
      revive(ctx, d.core, ben);
      cs(ctx, d.core).capital = d.id;
      revived.push(d.core);
    }
    give(d.id, d.core);
  }
  for (const c of revived) if (rs(ctx, def(ctx, c).capital).controller === c) cs(ctx, c).capital = def(ctx, c).capital;
  if (revived.length) {
    emit(ctx, 'politics', 2, `${revived.slice(0, 2).map((c) => fn(ctx, c)).join('・')}が独立を回復`, `${fn(ctx, loser)}の敗戦で、失われた国がよみがえった。`, revived);
  }

  for (const d of st.R) {
    const r = w.regions[d.id];
    if (r.owner !== loser) continue;
    const home = d.core === loser;
    const taken = r.controller !== loser;
    if (choice === 'annex') give(d.id, taken ? r.controller : ben);
    else if (home || choice === 'lenient') give(d.id, loser);
    else give(d.id, r.controller);
  }
  const orig = def(ctx, loser).capital;
  if (choice === 'annex') {
    const exile = enemyMajorsOf(ctx, ben).length > 0;
    bury(ctx, loser, exile ? 'exile' : 'dead');
    cs(ctx, ben).exhaustion = Math.min(100, cs(ctx, ben).exhaustion + K.ANNEX_EXH);
    addTension(ctx, K.T_ANNEX);
    for (const c of st.C) if (c.id !== ben && active(ctx, c.id) && cs(ctx, c.id).bloc === 'west') addRelation(ctx, ben, c.id, K.ANNEX_WEST_REL);
    emit(ctx, 'peace', def(ctx, loser).major ? 3 : 2, `${sn(ctx, ben)}、${sn(ctx, loser)}を併合`,
      exile ? '政府は国外に逃れ、再起を期す。' : `${fn(ctx, loser)}の名は地図から消えた。`, [ben, loser], orig);
  } else {
    if (rs(ctx, orig).controller === loser) s.capital = orig;
    s.morale = Math.max(s.morale, K.SETTLED_MORALE);
    s.exhaustion = Math.min(s.exhaustion, K.SETTLED_EXH);
    if (choice === 'puppet') {
      s.army *= K.PUPPET_ARMY;
      s.navy *= K.PUPPET_NAVY;
      s.air *= K.PUPPET_AIR;
      s.bloc = cs(ctx, ben).bloc;
      s.overlord = ben;
      const f = factionOf(w, ben);
      if (f) joinFaction(ctx, loser, f);
      // 宗主国が今戦っている戦争に加わる
      for (const war of w.wars) if (war.attackers.includes(ben) || war.defenders.includes(ben)) addToSide(ctx, war, loser, ben);
      emit(ctx, 'peace', def(ctx, loser).major ? 3 : 2, `${sn(ctx, loser)}、${sn(ctx, ben)}の従属国に`, '本土には、勝者の意に沿う政府が置かれた。', [ben, loser], orig);
    } else {
      s.army *= K.LENIENT_ARMY;
      addRelation(ctx, ben, loser, K.LENIENT_REL);
      addMorale(ctx, ben, K.LENIENT_MORALE);
      addTension(ctx, K.T_LENIENT);
      emit(ctx, 'peace', def(ctx, loser).major ? 3 : 2, `${sn(ctx, ben)}、${sn(ctx, loser)}と寛大な講和`, '本土は返され、5 年の停戦が結ばれた。', [ben, loser], orig);
    }
  }
  if (changed.length) ctx.out.fx.push({ fx: 'transfer', regions: changed, to: choice === 'annex' ? ben : loser });
  ctx.out.fx.push({ fx: 'peace', countries: [ben, loser] });
}

/** 国を地図から消す。傀儡は独立する */
export function bury(ctx: Ctx, c: CountryId, status: 'dead' | 'exile'): void {
  const { w } = ctx;
  const s = cs(ctx, c);
  for (const p of puppetsOf(ctx, c)) { cs(ctx, p).overlord = null; leaveFaction(ctx, p); }
  leaveFaction(ctx, c);
  removeFromWars(ctx, [c]);
  s.status = status;
  s.overlord = null;
  s.army = 0;
  s.navy = 0;
  s.air = 0;
  s.manpower = 0;
  s.focus = null;
  s.modifiers = s.modifiers.filter((m) => m.until === null);
  w.pacts = w.pacts.filter((p) => p.a !== c && p.b !== c);
  for (const x of ctx.st.C) {
    const o = w.countries[x.id];
    if (o.focus?.target === c) o.focus = null;
    if (o.modifiers.some((m) => m.vs === c)) o.modifiers = o.modifiers.filter((m) => m.vs !== c);
  }
  for (const d of ctx.st.R) delete w.regions[d.id].forces[c];
}

/** プレイヤーの返事 */
export function answerPeace(ctx: Ctx, offerId: number, answer: PeaceAnswer): void {
  const { w } = ctx;
  const offer = w.pendingPeace.find((o) => o.id === offerId);
  if (!offer) return;
  if (offer.kind === 'settlement') {
    const choice: SettlementChoice = answer === 'annex' || answer === 'puppet' || answer === 'lenient' ? answer : offer.recommended;
    w.pendingPeace = w.pendingPeace.filter((o) => o !== offer);
    if (active(ctx, offer.loser)) settle(ctx, offer.loser, w.player, choice);
    closeWars(ctx, [], `${fn(ctx, offer.loser)}の降伏`, w.player);
  } else {
    w.pendingPeace = w.pendingPeace.filter((o) => o !== offer);
    const war = w.wars.find((x) => x.id === offer.warId);
    const yes = answer === 'accept' || (answer !== 'refuse' && offer.recommended === 'accept');
    if (war && yes) whitePeace(ctx, war, w.player, '双方が矛を収めた');
    else if (war) emit(ctx, 'peace', 2, `${sn(ctx, w.player)}、和平の申し出を断る`, `${fn(ctx, offer.from)}からの使者は手ぶらで帰った。`, [w.player, offer.from]);
  }
  w.pendingPeace = w.pendingPeace.filter((o) => (o.kind === 'settlement' ? active(ctx, o.loser) : w.wars.some((x) => x.id === o.warId)));
}

// ───────── 膠着・期限・申し出 ─────────
export function stalemateDay(ctx: Ctx): void {
  const { w } = ctx;
  for (const war of [...w.wars]) {
    if (!w.wars.includes(war)) continue;
    const age = w.day - war.start;
    const major = [war.attackers, war.defenders].every((x) => x.some((c) => def(ctx, c).major));
    if (w.day - war.lastChange >= (major ? K.STALE_MAJOR : K.STALE_MINOR)) { endWar(ctx, war, '前線は長く動かず、双方が矛を収めた', null, K.TRUCE_WHITE); continue; }
    if (age >= K.WAR_LIMIT) { endWar(ctx, war, '長すぎた戦いに、双方が力尽きた', null, K.TRUCE_WHITE); continue; }
    const a = cs(ctx, war.attackLeader);
    const d = cs(ctx, war.defendLeader);
    if (age > 0 && age % K.AI_DAYS === 0 && a.exhaustion >= K.TIRED && d.exhaustion >= K.TIRED && nextRandom(w) < K.TIRED_CHANCE) {
      endWar(ctx, war, '国民は疲れ果て、双方が矛を収めた', null, K.TRUCE_WHITE);
      continue;
    }
    if (age > 0 && age % K.OFFER_DAYS === 0) offerPeace(ctx, war, age);
  }
}
function offerPeace(ctx: Ctx, war: War, age: number): void {
  const { w } = ctx;
  for (const [from, to] of [[war.attackLeader, war.defendLeader], [war.defendLeader, war.attackLeader]] as [CountryId, CountryId][]) {
    if (isPlayer(ctx, from) || cs(ctx, from).exhaustion < K.OFFER_EXH || homeLost(ctx, from) < K.OFFER_LOST) continue;
    if (isPlayer(ctx, to) && (age % K.OFFER_PLAYER_DAYS !== 0 || w.pendingPeace.some((o) => o.kind === 'white' && o.warId === war.id))) continue;
    if (nextRandom(w) >= K.OFFER_CHANCE) continue;
    if (isPlayer(ctx, to)) {
      w.pendingPeace.push({
        id: w.nextId++, kind: 'white', from, warId: war.id, recommended: cs(ctx, to).exhaustion >= K.OFFER_ACCEPT_EXH ? 'accept' : 'refuse',
        text: `${fn(ctx, from)}が停戦を申し出た。受ければ${war.name}は終わり、互いの占領地は元の国に戻る（停戦 3 年）。`,
      });
      return;
    }
    if (cs(ctx, to).exhaustion >= K.OFFER_ACCEPT_EXH) { endWar(ctx, war, `${fn(ctx, from)}の申し出を${fn(ctx, to)}が受け入れた`, null, K.TRUCE_WHITE); return; }
  }
}

// ───────── 傀儡の独立・亡命の終わり ─────────
export function puppetDay(ctx: Ctx): void {
  const { st, w } = ctx;
  for (const c of st.C) {
    const s = w.countries[c.id];
    if (s.status === 'exile') {
      const hope = st.core[st.cIdx[c.id]].some((r) => enemyMajorsOf(ctx, w.regions[st.R[r].id].controller).length > 0);
      if (!hope) s.status = 'dead';
      continue;
    }
    if (s.status !== 'active' || s.overlord === null || w.day % K.AI_DAYS !== 0) continue;
    const boss = s.overlord;
    if (cs(ctx, boss).morale >= K.PUPPET_FREE_MORALE || nextRandom(w) >= K.PUPPET_FREE_CHANCE) continue;
    const foes = enemiesOf(ctx, c.id);
    s.overlord = null;
    leaveFaction(ctx, c.id);
    removeFromWars(ctx, [c.id]);
    for (const f of foes) addPact(ctx, 'truce', c.id, f, K.TRUCE_FREE);
    emit(ctx, 'politics', boss === w.player ? 3 : 2, `${sn(ctx, c.id)}、${sn(ctx, boss)}から独立`, '宗主国の力が衰え、自らの道を選んだ。', [c.id, boss]);
    closeWars(ctx, [], '傀儡の離脱', null);
  }
  // 領土を 1 つも持たない国は残さない
  const owned = new Set(st.R.map((d) => w.regions[d.id].owner));
  for (const c of st.C) if (active(ctx, c.id) && !owned.has(c.id)) { bury(ctx, c.id, 'dead'); closeWars(ctx, [], `${c.name}の消滅`, null); }
}
