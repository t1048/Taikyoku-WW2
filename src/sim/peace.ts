// 降伏と講和（§6.3〜6.5）、傀儡の独立（§7）。分割講和はヴィシー・ポーランド・イタリア休戦と、枢軸・ソ連・日本の史実の講和。
import type { CountryId, PeaceAnswer, SettlementChoice, War, World } from '../types.ts';
import { nextRandom } from '../types.ts';
import { K } from './constants.ts';
import type { Ctx } from './core.ts';
import {
  active, addMorale, addPact, addRelation, addTension, cs, def, electLeader, emit, enemiesOf, factionOf, fn, homeLost, hostile, inWar,
  isPlayer, nameList, puppetsOf, rs, setControl, sn,
} from './core.ts';
import { power } from './economy.ts';
import { addToSide, closeWars, endWar, enemyMajorsOf, joinFaction, leaveFaction, removeFromWars, revive, whitePeace } from './war.ts';

const CHOICES: SettlementChoice[] = ['annex', 'puppet', 'lenient'];

/** ヴィシー政府がそのまま治める地域。連合国がすでに抑えていれば渡さない */
const VICHY_KEEP = ['lyon', 'marseille', 'algiers', 'tunis', 'rabat', 'dakar', 'damascus', 'antananarivo'];
/** 勝者が直接取るフランス本土 */
const AXIS_TAKE = ['paris', 'bordeaux'];
/** 連合国へ渡す拠点 */
const FREE_FR = ['brazzaville'];
/** 仏印。FIC がいるときだけ使い、ドイツには渡さない */
const INDOCHINA = ['hanoi', 'saigon'];
const POLAND_EAST = ['lwow', 'brest'];
/** 枢軸が傀儡にしたとき、受益国が直接取る地域と従属政府が残す地域 */
const SLOVAK_TAKE = ['prague'];
const SLOVAK_KEEP = ['bratislava'];
const CROAT_TAKE = ['belgrade'];
const CROAT_KEEP = ['zagreb'];
/** 南京国民政府が持つ沿岸。日本が直接持つ都市。戦い続ける側へ渡す奥地 */
const NANJING_KEEP = ['nanjing', 'beiping', 'qingdao'];
const JAPAN_DIRECT = ['guangzhou', 'wuhan'];
const CHINA_HINTER = ['chongqing', 'xian', 'kunming', 'lanzhou', 'lhasa', 'urumqi'];
const PACT_BREAK_REL = -40;
const PACT_BREAK_TENSION = 4;

/** 降伏の瞬間の陣営・従属・敵。settle まで残す（プレイヤーの選択は日を止めて後から来る） */
interface Snap {
  leader: CountryId | null;
  members: CountryId[];
  puppets: CountryId[];
  enemies: CountryId[];
  allies: CountryId[];
  foes: Partial<Record<CountryId, CountryId[]>>;
}

const snapByOffer = new WeakMap<World, Map<number, Snap>>();

function rememberSnap(w: World, offerId: number, snap: Snap): void {
  let m = snapByOffer.get(w);
  if (!m) { m = new Map(); snapByOffer.set(w, m); }
  m.set(offerId, snap);
}
function takeSnap(w: World, offerId: number): Snap | null {
  const m = snapByOffer.get(w);
  if (!m) return null;
  const s = m.get(offerId) ?? null;
  m.delete(offerId);
  return s;
}

function present(ctx: Ctx, id: CountryId): boolean {
  return ctx.st.cIdx[id] !== undefined && ctx.w.countries[id] != null;
}
function alive(ctx: Ctx, id: CountryId): boolean {
  return present(ctx, id) && ctx.w.countries[id].status === 'active';
}
function hasRegion(ctx: Ctx, id: string): boolean {
  return ctx.st.rIdx[id] !== undefined && ctx.w.regions[id] != null;
}
function holdsLand(ctx: Ctx, c: CountryId): boolean {
  for (const d of ctx.st.R) if (ctx.w.regions[d.id].controller === c) return true;
  return false;
}
function axisVictor(ctx: Ctx, ben: CountryId): boolean {
  return ben === 'GER' || cs(ctx, ben).bloc === 'axis';
}
/** 独ソ不可侵が有効で、ドイツがポーランドを降し、ソ連はまだドイツと戦っていない */
function polandSplit(ctx: Ctx, loser: CountryId, ben: CountryId): boolean {
  if (loser !== 'POL' || ben !== 'GER' || !alive(ctx, 'SOV') || hostile(ctx, 'GER', 'SOV')) return false;
  return ctx.w.pacts.some((p) => p.kind === 'nonAggression' && p.until >= ctx.w.day
    && ((p.a === 'GER' && p.b === 'SOV') || (p.a === 'SOV' && p.b === 'GER')));
}
function captureSnap(ctx: Ctx, loser: CountryId): Snap {
  const { w } = ctx;
  const fac = factionOf(w, loser);
  const allies: CountryId[] = [];
  for (const war of w.wars) {
    const side = war.attackers.includes(loser) ? war.attackers : war.defenders.includes(loser) ? war.defenders : null;
    if (!side) continue;
    for (const m of side) if (m !== loser && !allies.includes(m)) allies.push(m);
  }
  const puppets = puppetsOf(ctx, loser);
  const foes: Partial<Record<CountryId, CountryId[]>> = { [loser]: enemiesOf(ctx, loser) };
  for (const p of puppets) foes[p] = enemiesOf(ctx, p);
  return {
    leader: fac?.leader ?? null, members: fac ? [...fac.members] : [], puppets,
    enemies: foes[loser] ?? [], allies, foes,
  };
}
/** 同じ側に残る生存中の列強。陣営の盟主を優先し、いなければ同じ戦争の味方から選ぶ */
function sameSideMajor(ctx: Ctx, loser: CountryId, snap: Snap, ban: CountryId | null = null): CountryId | null {
  const skip = new Set<CountryId>([loser, ...snap.puppets]);
  if (ban) skip.add(ban);
  const ok = (m: CountryId): boolean => !skip.has(m) && alive(ctx, m) && def(ctx, m).major && cs(ctx, m).overlord === null;
  if (snap.leader && ok(snap.leader)) return snap.leader;
  const fromFac = snap.members.filter(ok);
  if (fromFac.length) return electLeader(ctx, fromFac, (x) => power(ctx, x));
  const fromWar = snap.allies.filter(ok);
  if (fromWar.length) return electLeader(ctx, fromWar, (x) => power(ctx, x));
  return null;
}
/** 未占領の植民地の受け取り手。同じ陣営、いなければ敗者を攻めていた列強（受益国以外）、いなければ null（亡命に残す） */
function colonyHeir(ctx: Ctx, loser: CountryId, ben: CountryId, snap: Snap): CountryId | null {
  const same = sameSideMajor(ctx, loser, snap, ben);
  if (same) return same;
  const foes = snap.enemies.filter((m) => m !== ben && alive(ctx, m) && def(ctx, m).major && cs(ctx, m).overlord === null);
  if (!foes.length) return null;
  return electLeader(ctx, foes, (x) => power(ctx, x));
}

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
  if (loser === 'FRA' && axisVictor(ctx, ben)) return 'puppet';
  if (loser === 'ITA' && cs(ctx, ben).bloc === 'west') return 'puppet';
  // 史実の講和。小国は侵略で併合されやすいので、ここで上書きする。プレイヤーは 3 択のまま
  if (loser === 'FIN' && ben === 'SOV') return 'lenient';
  if (loser === 'ROM' && ben === 'SOV') return 'lenient';
  if ((loser === 'CHN' || loser === 'PHI') && ben === 'JPN') return 'puppet';
  if (axisVictor(ctx, ben) && (loser === 'CZE' || loser === 'YUG' || loser === 'NOR' || loser === 'GRE' || loser === 'DEN')) return 'puppet';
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

/** 領土を残す従属国は戦争に残す。宗主は同じ側の列強へ付け替える。すべて奪われた国は従来どおり解放する */
function detachPuppets(ctx: Ctx, loser: CountryId, snap: Snap): CountryId[] {
  const continuing: CountryId[] = [];
  const heir = sameSideMajor(ctx, loser, snap, null);
  for (const p of snap.puppets) {
    if (!alive(ctx, p)) continue;
    if (!holdsLand(ctx, p)) {
      cs(ctx, p).overlord = null;
      if (def(ctx, p).major) cs(ctx, p).bloc = def(ctx, p).bloc;
      leaveFaction(ctx, p);
      continue;
    }
    continuing.push(p);
    if (heir && heir !== p) {
      cs(ctx, p).overlord = heir;
      const f = factionOf(ctx.w, heir);
      if (f && !f.members.includes(p)) joinFaction(ctx, p, f);
    } else {
      cs(ctx, p).overlord = null;
      if (def(ctx, p).major) cs(ctx, p).bloc = def(ctx, p).bloc;
    }
  }
  if (continuing.length) {
    const hot = continuing.includes(ctx.w.player) || heir === ctx.w.player || loser === ctx.w.player;
    emit(ctx, 'politics', hot ? 3 : 2, `${nameList(ctx, continuing, 2)}、降伏後も継戦`,
      heir ? `${fn(ctx, heir)}の下で、元の敵との戦いを続ける。` : '宗主を失っても独立し、元の敵との戦いを続ける。',
      [loser, ...continuing]);
  }
  return continuing;
}

function surrender(ctx: Ctx, loser: CountryId): void {
  const { w } = ctx;
  const player = isPlayer(ctx, loser);
  const side = enemiesOf(ctx, loser).filter((x) => active(ctx, x));
  if (!side.length) return;
  const wars = w.wars.filter((x) => x.attackers.includes(loser) || x.defenders.includes(loser));
  const led = wars.filter((x) => x.attackLeader === loser || x.defendLeader === loser);
  const ben = beneficiary(ctx, loser, side, electLeader(ctx, side, (x) => power(ctx, x)));
  // 陣営から外すより前に取る。プレイヤーの選択は settle が後から使う
  const snap = captureSnap(ctx, loser);
  w.defeated.push({ country: loser, day: w.day, by: ben, side });
  const ours = [loser, ben].includes(w.player) || side.includes(w.player);
  emit(ctx, 'surrender', def(ctx, loser).major || ours ? 3 : 2, `${sn(ctx, loser)}、${sn(ctx, ben)}に降伏`,
    `${mainWar(wars, loser, ben)}で${fn(ctx, loser)}が武器を置いた。`, [loser, ben], def(ctx, loser).capital);

  const continuing = detachPuppets(ctx, loser, snap);
  const released = snap.puppets.filter((p) => !continuing.includes(p));
  const s = cs(ctx, loser);
  // 従属を強いられていた国は、元の立場に戻る
  if (s.overlord !== null) s.bloc = def(ctx, loser).bloc;
  s.overlord = null;
  leaveFaction(ctx, loser);
  w.pacts = w.pacts.filter((p) => p.a !== loser && !(p.b === loser && p.kind !== 'truce'));
  removeFromWars(ctx, [loser, ...released]);
  for (const g of [loser, ...released]) for (const f of snap.foes[g] ?? []) if (alive(ctx, f)) addPact(ctx, 'truce', g, f, K.TRUCE_SETTLE);
  s.focus = null;
  s.aggression *= K.AGGRESSION_DEFEATED;
  if (def(ctx, loser).major) addTension(ctx, K.T_MAJOR_FALL);

  if (player) w.end = { day: w.day, reason: 'playerDefeated', text: `${sn(ctx, ben)}に降伏` };
  const outcome = `${fn(ctx, loser)}の降伏`;
  if (isPlayer(ctx, ben)) {
    const rec = aiChoice(ctx, loser, ben);
    const id = w.nextId++;
    rememberSnap(w, id, snap);
    w.pendingPeace.push({
      id, kind: 'settlement', loser, recommended: rec, options: CHOICES.map((choice) => ({ choice, text: choiceText(ctx, loser, ben, choice) })),
    });
  } else settle(ctx, loser, ben, aiChoice(ctx, loser, ben), snap);
  // 領土を残す従属国がまだ側にいる戦争は、小国だけでも白紙和平にしない
  const ledOpen = led.filter((war) => !continuing.some((p) => war.attackers.includes(p) || war.defenders.includes(p)));
  closeWars(ctx, ledOpen, outcome, ben);
}

function choiceText(ctx: Ctx, loser: CountryId, ben: CountryId, choice: SettlementChoice): string {
  const name = fn(ctx, loser);
  const benName = fn(ctx, ben);
  if (polandSplit(ctx, loser, ben)) {
    if (choice === 'annex') return `${name}の領土を得る。東部はソ連へ渡る。国は消え、緊張度が上がり、自国は疲れ、西側諸国の反感を買う`;
    if (choice === 'puppet') return `本土は返し、${name}を従属国にする。東部はソ連へ渡る。工業の一部が届き、共に戦う`;
    return `領土をすべて返す。寛大な講和は協定の破棄を招く。関係がよくなり、自国の士気が上がり、緊張度が下がる`;
  }
  if (loser === 'CHN' && ben === 'JPN' && choice === 'puppet') {
    return '沿岸は日本と南京の政府、奥地は戦い続ける側に渡す。中華民国は従属政府として残り、共に戦う';
  }
  if (loser === 'PHI' && ben === 'JPN' && choice === 'puppet') {
    return 'マニラは従属国に残し、フィリピン共和国を置く。併合して地図から消さない';
  }
  if (loser === 'FIN' && ben === 'SOV' && choice === 'lenient') {
    return `領土を返し、${name}の独立を残す。寛大な講和では独立が残り、関係がよくなり、自国の士気が上がり、緊張度が下がる`;
  }
  if (loser === 'ROM' && ben === 'SOV' && choice === 'lenient') {
    return '本体は独立のまま返すが、寛大な講和でもキシナウはソ連へ渡る。関係がよくなり、自国の士気が上がり、緊張度が下がる';
  }
  if (loser === 'ROM' && ben === 'SOV' && choice === 'puppet') {
    return `ブカレストは返し、${name}を従属国にする。キシナウはソ連が直接持つ。工業の一部が届き、共に戦う`;
  }
  if (choice === 'puppet' && axisVictor(ctx, ben)) {
    if (loser === 'CZE') return `プラハは${benName}が取り、ブラチスラバにスロバキア政府が残る。工業の一部が届き、共に戦う`;
    if (loser === 'YUG') return `ベオグラードは占領し、ザグレブにクロアチアの従属政府が残る。工業の一部が届き、共に戦う`;
    if (loser === 'NOR') return '領土は分けず、ノルウェー国民政府を従属国として残す。工業の一部が届き、共に戦う';
    if (loser === 'GRE') return 'アテネは従属国に残し、ギリシャ国を置く。工業の一部が届き、共に戦う';
    if (loser === 'DEN') return '政府を残して従属国にする。デンマークは消えず、工業の一部が届き、共に戦う';
  }
  if (choice === 'annex') return `${name}の領土をすべて得る。国は消え、緊張度が上がり、自国は疲れ、西側諸国の反感を買う`;
  if (choice === 'puppet') return `本土は返し、${name}を従属国にする。工業の一部が届き、共に戦う。占領した植民地は得る`;
  return `領土をすべて返し、5 年の停戦を結ぶ。関係がよくなり、自国の士気が上がり、緊張度が下がる`;
}

function alliedHold(ctx: Ctx, id: CountryId, loser: CountryId, snap: Snap): boolean {
  if (!alive(ctx, id) || id === loser) return false;
  if (snap.members.includes(id) || snap.allies.includes(id)) return true;
  const s = ctx.w.countries[id];
  return s.bloc === 'west' && !snap.enemies.includes(id);
}
function winnerHold(ctx: Ctx, id: CountryId, ben: CountryId, snap: Snap): boolean {
  if (id === ben || snap.enemies.includes(id)) return true;
  if (alive(ctx, id) && cs(ctx, id).overlord === ben) return true;
  const f = factionOf(ctx.w, ben);
  return !!f && f.members.includes(id);
}
function alliedRecipient(ctx: Ctx, controller: CountryId, loser: CountryId, snap: Snap): CountryId | null {
  if (alliedHold(ctx, controller, loser, snap)) return controller;
  if (alive(ctx, 'GBR')) return 'GBR';
  return sameSideMajor(ctx, loser, snap, null);
}
/** フランスをヴィシーと連合国と勝者で分ける。FIC がいれば仏印は仏印のまま */
function assignVichy(ctx: Ctx, loser: CountryId, ben: CountryId, snap: Snap, give: (id: string, to: CountryId) => void): void {
  for (const d of ctx.st.R) {
    const r = ctx.w.regions[d.id];
    if (r.owner !== loser) continue;
    const id = d.id;
    if (AXIS_TAKE.includes(id)) { give(id, ben); continue; }
    if (VICHY_KEEP.includes(id)) {
      give(id, alliedHold(ctx, r.controller, loser, snap) ? r.controller : loser);
      continue;
    }
    if (INDOCHINA.includes(id) && alive(ctx, 'FIC')) {
      give(id, alliedHold(ctx, r.controller, loser, snap) ? r.controller : 'FIC');
      continue;
    }
    if (FREE_FR.includes(id) || alliedHold(ctx, r.controller, loser, snap)) {
      give(id, alliedRecipient(ctx, r.controller, loser, snap) ?? loser);
      continue;
    }
    if (r.controller !== loser && winnerHold(ctx, r.controller, ben, snap) && alive(ctx, r.controller)) {
      give(id, r.controller);
      continue;
    }
    give(id, loser);
  }
}
function placeVichyCapital(ctx: Ctx, loser: CountryId): void {
  const s = cs(ctx, loser);
  if (hasRegion(ctx, 'lyon') && rs(ctx, 'lyon').controller === loser) { s.capital = 'lyon'; return; }
  for (const id of VICHY_KEEP) {
    if (!hasRegion(ctx, id) || rs(ctx, id).controller !== loser) continue;
    if (ctx.st.R[ctx.st.rIdx[id]].core === loser) { s.capital = id; return; }
  }
  for (const id of VICHY_KEEP) if (hasRegion(ctx, id) && rs(ctx, id).controller === loser) { s.capital = id; return; }
  if (hasRegion(ctx, 'lyon')) s.capital = 'lyon';
}
/** 仏印はヴィシーの従属のまま枢軸に合わせ、連合国の陣営と戦争からは外す */
function alignIndochina(ctx: Ctx, ben: CountryId): void {
  if (!alive(ctx, 'FIC')) return;
  const fic = cs(ctx, 'FIC');
  removeFromWars(ctx, ['FIC']);
  leaveFaction(ctx, 'FIC');
  fic.overlord = 'FRA';
  fic.bloc = 'axis';
  const friends = new Set<CountryId>([ben, 'FRA']);
  const f = factionOf(ctx.w, ben);
  if (f) for (const m of f.members) friends.add(m);
  ctx.w.pacts = ctx.w.pacts.filter((p) => {
    const other = p.a === 'FIC' ? p.b : p.b === 'FIC' ? p.a : null;
    return other === null || !friends.has(other);
  });
}
function breakSovietPact(ctx: Ctx): void {
  ctx.w.pacts = ctx.w.pacts.filter((p) => !(p.kind === 'nonAggression'
    && ((p.a === 'GER' && p.b === 'SOV') || (p.a === 'SOV' && p.b === 'GER'))));
  addRelation(ctx, 'GER', 'SOV', PACT_BREAK_REL);
  addTension(ctx, PACT_BREAK_TENSION);
}
/** 受益国の側。同じ陣営で敗者の敵だった国もこちらに数える */
function victorSide(ctx: Ctx, id: CountryId, ben: CountryId, snap: Snap): boolean {
  if (id === ben) return true;
  if (alive(ctx, id) && cs(ctx, id).overlord === ben) return true;
  const f = factionOf(ctx.w, ben);
  if (f && f.members.includes(id)) return true;
  const bloc = cs(ctx, ben).bloc;
  return bloc !== 'neutral' && snap.enemies.includes(id) && alive(ctx, id) && cs(ctx, id).bloc === bloc;
}
/** 連合国、または受益国の敵がすでに支配している。受益国の側は除く */
function foeHolds(ctx: Ctx, ctrl: CountryId, loser: CountryId, ben: CountryId, snap: Snap): boolean {
  if (!alive(ctx, ctrl) || ctrl === loser || ctrl === ben) return false;
  if (victorSide(ctx, ctrl, ben, snap)) return false;
  if (alliedHold(ctx, ctrl, loser, snap)) return true;
  if (hostile(ctx, ben, ctrl)) return true;
  return snap.enemies.includes(ctrl);
}
/** 傀儡が残す地域と、受益国が直接取る地域。敵が抑えている地域は渡さない */
function assignKeepTake(
  ctx: Ctx, loser: CountryId, ben: CountryId, snap: Snap, give: (id: string, to: CountryId) => void,
  take: readonly string[], keep: readonly string[],
): void {
  for (const d of ctx.st.R) {
    const r = ctx.w.regions[d.id];
    if (r.owner !== loser) continue;
    const id = d.id;
    const foe = foeHolds(ctx, r.controller, loser, ben, snap) ? r.controller : null;
    if (take.includes(id)) { give(id, foe ?? ben); continue; }
    if (keep.includes(id)) { give(id, foe ?? loser); continue; }
    if (foe) { give(id, foe); continue; }
    if (d.core === loser || r.controller === loser || !alive(ctx, r.controller)) give(id, loser);
    else give(id, r.controller);
  }
}
function placeKeptCapital(ctx: Ctx, loser: CountryId, prefer: string, keep: readonly string[]): void {
  const s = cs(ctx, loser);
  const held = (id: string): boolean => hasRegion(ctx, id) && rs(ctx, id).controller === loser;
  if (held(prefer)) { s.capital = prefer; return; }
  for (const id of keep) if (held(id)) { s.capital = id; return; }
  if (hasRegion(ctx, prefer)) s.capital = prefer;
}
/** 日本とまだ戦っている生存中の列強。優先は米、英、ソ */
function chinaHeir(ctx: Ctx, ben: CountryId): CountryId | null {
  const order: CountryId[] = ['USA', 'GBR', 'SOV'];
  for (const id of order) {
    if (!alive(ctx, id) || !def(ctx, id).major || cs(ctx, id).overlord !== null) continue;
    if (hostile(ctx, id, ben) || hostile(ctx, id, 'JPN')) return id;
  }
  return null;
}
/** 日本と、日本の従属と、中国と戦っていた枢軸 */
function japanSide(ctx: Ctx, id: CountryId, ben: CountryId, snap: Snap): boolean {
  if (id === 'JPN' || id === ben) return true;
  if (!alive(ctx, id) || id === 'CHN') return false;
  if (cs(ctx, id).overlord === 'JPN' || cs(ctx, id).overlord === ben) return true;
  const f = factionOf(ctx.w, 'JPN') ?? factionOf(ctx.w, ben);
  if (f && f.members.includes(id)) return true;
  return snap.enemies.includes(id) && cs(ctx, id).bloc === 'axis';
}
/** 中国を南京国民政府・日本・戦い続ける側で分ける */
function assignNanjing(
  ctx: Ctx, loser: CountryId, ben: CountryId, snap: Snap, give: (id: string, to: CountryId) => void,
): { heir: CountryId | null; japanKept: boolean; foeKept: boolean } {
  const heir = chinaHeir(ctx, ben);
  let handed: CountryId | null = null;
  let japanKept = false;
  let foeKept = false;
  for (const d of ctx.st.R) {
    const r = ctx.w.regions[d.id];
    if (r.owner !== loser) continue;
    const id = d.id;
    const ctrl = r.controller;
    const foe = foeHolds(ctx, ctrl, loser, ben, snap);
    if (NANJING_KEEP.includes(id)) { give(id, foe ? ctrl : loser); continue; }
    if (JAPAN_DIRECT.includes(id)) { give(id, foe ? ctrl : ben); continue; }
    if (CHINA_HINTER.includes(id)) {
      if (foe) { foeKept = true; give(id, ctrl); continue; }
      if (japanSide(ctx, ctrl, ben, snap)) { japanKept = true; give(id, alive(ctx, ctrl) ? ctrl : ben); continue; }
      if (heir) { handed = heir; give(id, heir); continue; }
      give(id, loser);
      continue;
    }
    if (foe) { give(id, ctrl); continue; }
    if (japanSide(ctx, ctrl, ben, snap) && ctrl !== loser && alive(ctx, ctrl)) { give(id, ctrl); continue; }
    give(id, ben);
  }
  return { heir: handed, japanKept, foeKept };
}

// ───────── 講和の処理 ─────────
export function settle(ctx: Ctx, loser: CountryId, ben: CountryId, choice: SettlementChoice, prior: Snap | null = null): void {
  const { st, w } = ctx;
  const s = cs(ctx, loser);
  const snap = prior ?? captureSnap(ctx, loser);
  const moved = new Map<CountryId, string[]>();
  const give = (id: string, to: CountryId): void => {
    if (!alive(ctx, to) || !hasRegion(ctx, id)) return;
    const r = rs(ctx, id);
    const prev = r.controller;
    r.owner = to;
    setControl(ctx, id, to);
    r.progress = 0;
    if (prev === to) return;
    const list = moved.get(to) ?? [];
    list.push(id);
    moved.set(to, list);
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

  const vichy = choice === 'puppet' && loser === 'FRA' && axisVictor(ctx, ben);
  const split = polandSplit(ctx, loser, ben);
  const deferEast = split && choice !== 'lenient';
  const axisPuppet = choice === 'puppet' && axisVictor(ctx, ben);
  const slovak = axisPuppet && loser === 'CZE';
  const croat = axisPuppet && loser === 'YUG';
  const nanjing = choice === 'puppet' && loser === 'CHN' && ben === 'JPN';
  const bessarabia = loser === 'ROM' && ben === 'SOV' && choice !== 'annex';
  const heir = choice === 'annex' ? colonyHeir(ctx, loser, ben, snap) : null;
  let seized: CountryId | null = null;
  let keptColony = false;
  let china: { heir: CountryId | null; japanKept: boolean; foeKept: boolean } | null = null;
  if (vichy) assignVichy(ctx, loser, ben, snap, give);
  else if (slovak) assignKeepTake(ctx, loser, ben, snap, give, SLOVAK_TAKE, SLOVAK_KEEP);
  else if (croat) assignKeepTake(ctx, loser, ben, snap, give, CROAT_TAKE, CROAT_KEEP);
  else if (nanjing) china = assignNanjing(ctx, loser, ben, snap, give);
  else {
    for (const d of st.R) {
      const r = w.regions[d.id];
      if (r.owner !== loser) continue;
      if (deferEast && POLAND_EAST.includes(d.id)) continue;
      const home = d.core === loser;
      if (choice === 'annex') {
        if (home) give(d.id, ben);
        else if (r.controller !== loser) give(d.id, r.controller);
        else if (heir) { give(d.id, heir); seized = heir; }
        else keptColony = true;
      } else if (home || choice === 'lenient') give(d.id, loser);
      else give(d.id, r.controller);
    }
  }
  // ポーランド東部は他の割り当てより後に上書きする
  if (deferEast) for (const id of POLAND_EAST) if (hasRegion(ctx, id)) give(id, 'SOV');
  if (bessarabia && hasRegion(ctx, 'chisinau')) give('chisinau', 'SOV');

  const orig = def(ctx, loser).capital;
  const armistice = choice === 'puppet' && loser === 'ITA' && cs(ctx, ben).bloc === 'west';
  if (choice === 'annex') {
    const kept = keptColony || st.R.some((d) => w.regions[d.id].owner === loser);
    const exile = kept || enemyMajorsOf(ctx, ben).length > 0;
    bury(ctx, loser, exile ? 'exile' : 'dead');
    cs(ctx, ben).exhaustion = Math.min(100, cs(ctx, ben).exhaustion + K.ANNEX_EXH);
    addTension(ctx, K.T_ANNEX);
    for (const c of st.C) if (c.id !== ben && active(ctx, c.id) && cs(ctx, c.id).bloc === 'west') addRelation(ctx, ben, c.id, K.ANNEX_WEST_REL);
    let head = `${sn(ctx, ben)}、${sn(ctx, loser)}を併合`;
    let body = exile ? '政府は国外に逃れ、再起を期す。' : `${fn(ctx, loser)}の名は地図から消えた。`;
    if (seized) body += `未占領の植民地は${fn(ctx, seized)}が接収した。`;
    else if (keptColony) body += '未占領の植民地は亡命政府が保つ。';
    if (split) { head = `${sn(ctx, ben)}、${sn(ctx, loser)}を併合し東部をソ連へ`; body += '東部はソ連に渡り、不可侵は続いている。'; }
    emit(ctx, 'peace', def(ctx, loser).major ? 3 : 2, head, body, [ben, loser], orig);
  } else {
    if (rs(ctx, orig).controller === loser) s.capital = orig;
    s.morale = Math.max(s.morale, K.SETTLED_MORALE);
    s.exhaustion = Math.min(s.exhaustion, K.SETTLED_EXH);
    if (choice === 'puppet') {
      if (vichy) alignIndochina(ctx, ben);
      s.army *= K.PUPPET_ARMY;
      s.navy *= K.PUPPET_NAVY;
      s.air *= K.PUPPET_AIR;
      s.bloc = vichy ? 'axis' : cs(ctx, ben).bloc;
      s.overlord = ben;
      const f = factionOf(w, ben);
      if (f) joinFaction(ctx, loser, f);
      // 宗主国が今戦っている戦争に加わる（仏印も従属として付く）
      for (const war of w.wars) if (war.attackers.includes(ben) || war.defenders.includes(ben)) addToSide(ctx, war, loser, ben);
      if (vichy) placeVichyCapital(ctx, loser);
      else if (slovak) placeKeptCapital(ctx, loser, 'bratislava', SLOVAK_KEEP);
      else if (croat) placeKeptCapital(ctx, loser, 'zagreb', CROAT_KEEP);
      else if (nanjing) placeKeptCapital(ctx, loser, 'nanjing', NANJING_KEEP);
      const where = vichy || slovak || croat || nanjing ? s.capital : orig;
      const imp = def(ctx, loser).major ? 3 : 2;
      if (vichy) {
        emit(ctx, 'peace', 3, 'ヴィシー政府が成立',
          `北部と大西洋岸は${fn(ctx, ben)}が抑え、南部と海外の一部はヴィシー政府が治める。赤道アフリカは連合国が確保した。`,
          [ben, loser], where);
      } else if (armistice) {
        emit(ctx, 'peace', 3, `${sn(ctx, loser)}、連合国と休戦`,
          `${fn(ctx, loser)}は戦いをやめ、${fn(ctx, ben)}の側に転じた。`, [ben, loser], orig);
      } else if (split) {
        emit(ctx, 'peace', 2, `${sn(ctx, loser)}を分割し、東部はソ連へ`,
          `西部は${fn(ctx, ben)}の従属国となり、ルヴフとブレストはソ連に渡った。不可侵は続いている。`, [ben, loser], hasRegion(ctx, 'lwow') ? 'lwow' : orig);
      } else if (slovak) {
        emit(ctx, 'peace', imp, 'スロバキア政府が残る',
          `プラハは${fn(ctx, ben)}が抑え、ブラチスラバにはスロバキア政府が残った。`, [ben, loser], where);
      } else if (croat) {
        emit(ctx, 'peace', imp, 'セルビアは占領、クロアチアが従属政府',
          `ベオグラードは${fn(ctx, ben)}が抑え、ザグレブにクロアチアの従属政府が置かれた。`, [ben, loser], where);
      } else if (nanjing && china) {
        const heirName = china.heir ? fn(ctx, china.heir) : '';
        const hinter = china.heir && china.japanKept
          ? `奥地は${heirName}が戦いを続け、日本が取った分は日本側のまま。`
          : china.heir ? `奥地は${heirName}が戦いを続ける。`
            : china.foeKept ? '奥地は戦い続ける側が確保した。'
              : china.japanKept ? '奥地は日本側の支配が残った。'
                : '奥地は南京の政府が治める。';
        const who: CountryId[] = [ben, loser];
        if (china.heir) who.push(china.heir);
        emit(ctx, 'peace', imp, '南京国民政府が成立',
          `沿岸は${fn(ctx, ben)}と南京の政府が治める。${hinter}`, who, where);
      } else if (axisPuppet && loser === 'NOR') {
        emit(ctx, 'peace', imp, 'ノルウェー国民政府が成立',
          'オスロとナルヴィクは従属政府が治め、国は残った。', [ben, loser], where);
      } else if (axisPuppet && loser === 'GRE') {
        emit(ctx, 'peace', imp, 'ギリシャ国が成立',
          `アテネはギリシャ国が治め、${fn(ctx, ben)}の従属となった。`, [ben, loser], where);
      } else if (axisPuppet && loser === 'DEN') {
        emit(ctx, 'peace', imp, '政府を残して降伏',
          `デンマークの政府は残り、${fn(ctx, ben)}の従属となった。`, [ben, loser], where);
      } else if (loser === 'PHI' && ben === 'JPN') {
        emit(ctx, 'peace', imp, 'フィリピン共和国が成立',
          `マニラはフィリピン共和国が治め、${fn(ctx, ben)}の従属となった。`, [ben, loser], where);
      } else if (bessarabia) {
        emit(ctx, 'peace', imp, 'ベッサラビアを割譲し従属国に',
          `ルーマニアは${fn(ctx, ben)}の従属国となり、キシナウはソ連が直接治める。`, [ben, loser], hasRegion(ctx, 'chisinau') ? 'chisinau' : where);
      } else {
        emit(ctx, 'peace', imp, `${sn(ctx, loser)}、${sn(ctx, ben)}の従属国に`, '本土には、勝者の意に沿う政府が置かれた。', [ben, loser], orig);
      }
    } else {
      s.army *= K.LENIENT_ARMY;
      addRelation(ctx, ben, loser, K.LENIENT_REL);
      addMorale(ctx, ben, K.LENIENT_MORALE);
      addTension(ctx, K.T_LENIENT);
      if (split) {
        breakSovietPact(ctx);
        emit(ctx, 'peace', 3, '独ソの不可侵協定が壊れた',
          `${fn(ctx, loser)}へ領土を返したため、協定は破棄され、独ソの関係が冷え込んだ。`, [ben, loser, 'SOV'], orig);
      } else if (loser === 'FIN' && ben === 'SOV') {
        emit(ctx, 'peace', def(ctx, loser).major ? 3 : 2, '冬戦争の講和',
          `${fn(ctx, loser)}は独立を保ち、ヘルシンキは返された。`, [ben, loser], orig);
      } else if (bessarabia) {
        emit(ctx, 'peace', def(ctx, loser).major ? 3 : 2, 'ベッサラビアを割譲',
          'キシナウはソ連に渡り、ブカレストとルーマニア本体は独立のまま残った。', [ben, loser], hasRegion(ctx, 'chisinau') ? 'chisinau' : orig);
      } else {
        emit(ctx, 'peace', def(ctx, loser).major ? 3 : 2, `${sn(ctx, ben)}、${sn(ctx, loser)}と寛大な講和`, '本土は返され、5 年の停戦が結ばれた。', [ben, loser], orig);
      }
    }
  }
  for (const [to, regions] of moved) if (regions.length) ctx.out.fx.push({ fx: 'transfer', regions, to });
  const peaceWith: CountryId[] = [ben, loser];
  if ((deferEast || bessarabia) && ben !== 'SOV') peaceWith.push('SOV');
  if (china?.heir && !peaceWith.includes(china.heir)) peaceWith.push(china.heir);
  ctx.out.fx.push({ fx: 'peace', countries: peaceWith });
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
    const snap = takeSnap(w, offer.id);
    w.pendingPeace = w.pendingPeace.filter((o) => o !== offer);
    if (active(ctx, offer.loser)) settle(ctx, offer.loser, w.player, choice, snap);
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
      const holds = st.R.some((d) => w.regions[d.id].owner === c.id || w.regions[d.id].controller === c.id);
      const hope = holds || st.core[st.cIdx[c.id]].some((r) => enemyMajorsOf(ctx, w.regions[st.R[r].id].controller).length > 0);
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
