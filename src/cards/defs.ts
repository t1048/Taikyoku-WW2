/** カード・常備カード・国是の定義（docs/design/cards.md §3, §4, §6）と、効果の短縮ヘルパー */
import type {
  CardDef, CardId, CardKind, DoctrineDef, Effect, ModKey, Rarity, SimEffect, StatKey, TargetRule, Who,
} from '../types.ts';
import { passiveLines } from './text.ts';

// ───────── 効果の短縮ヘルパー ─────────
export const off = (pct: number, days = 90): SimEffect => ({ t: 'offensive', pct, days });
export const mod = (who: Who, m: ModKey, pct: number, days: number): SimEffect => ({ t: 'mod', who, mod: m, pct, days });
export const sm = (m: ModKey, pct: number, days: number): SimEffect => mod('self', m, pct, days);
export const tm = (m: ModKey, pct: number, days: number): SimEffect => mod('target', m, pct, days);
type UnitStat = 'army' | 'navy' | 'air' | 'manpower';
export const unit = (stat: UnitStat, pct: number, min?: number, who: Who = 'self'): SimEffect =>
  min === undefined ? { t: 'stat', who, stat, pct } : { t: 'stat', who, stat, pct, min };
export const add = (stat: StatKey, v: number, who: Who = 'self'): SimEffect => ({ t: 'stat', who, stat, add: v });
export const rel = (v: number): SimEffect => ({ t: 'relation', add: v });
export const tension = (v: number): SimEffect => ({ t: 'tension', add: v });
export const draw = (n: number): Effect => ({ t: 'draw', n });
export const leadNext = (n: number): Effect => ({ t: 'leadershipNext', add: n });
export const declareWar: SimEffect = { t: 'declareWar' };
export const demand = (base: number): SimEffect => ({ t: 'demand', base });
export const pactNap = (days: number, base: number): SimEffect => ({ t: 'pact', pact: 'nonAggression', days, base });
export const pactGuar = (days: number, base: number): SimEffect => ({ t: 'pact', pact: 'guarantee', days, base });

function card(
  id: CardId, name: string, kind: CardKind, rarity: Rarity, cost: 1 | 2 | 3, target: TargetRule,
  effects: Effect[], upEffects: Effect[], flavor: string, o: { upCost?: 1 | 2 | 3; exhaust?: boolean } = {},
): CardDef {
  return {
    id, name, kind, rarity, cost, target, effects,
    upgraded: { cost: o.upCost ?? cost, effects: upEffects },
    exhaust: o.exhaust ?? false, flavor,
  };
}

/** 常備カード 5 種。強化はない（upgraded は同じ内容） */
function standingCard(
  id: CardId, name: string, kind: CardKind, cost: 1 | 2 | 3, target: TargetRule, effects: Effect[], flavor: string,
): CardDef {
  return card(id, name, kind, 'basic', cost, target, effects, effects, flavor);
}

export const STANDING: CardDef[] = [
  standingCard('s_declare', '宣戦布告', 'attack', 2, 'attackable', [declareWar], '最後の外交文書'),
  standingCard('s_focus', '作戦重点', 'attack', 1, 'enemy', [off(8)], '主力をどこに向けるか'),
  standingCard('s_peace', '和平打診', 'diplomacy', 1, 'enemy', [{ t: 'whitePeace', base: 10 }], '戦場の外の細い糸'),
  standingCard('s_envoy', '外交使節', 'diplomacy', 1, 'nonEnemy', [rel(10)], '握手から始める'),
  standingCard('s_tour', '国内視察', 'home', 1, 'none', [add('morale', 4)], '工場と駅を歩く'),
];

export const CARDS: CardDef[] = [
  // ── 攻撃 ──
  card('blitz', '電撃侵攻', 'attack', 'basic', 2, 'enemyOrAttackable', [declareWar, off(35)], [declareWar, off(50)], '宣戦と攻勢を一度に'),
  card('offensive', '攻勢命令', 'attack', 'basic', 1, 'enemy', [off(22)], [off(32)], '参謀本部は前を指した'),
  card('allout', '総攻撃', 'attack', 'common', 3, 'enemy', [off(60), add('exhaustion', 4)], [off(80), add('exhaustion', 4)], '後のことは後で考える'),
  card('landing', '上陸作戦', 'attack', 'basic', 2, 'enemy', [off(15, 120), sm('landing', 60, 120), sm('navalPower', 15, 120)], [off(15, 120), sm('landing', 100, 120), sm('navalPower', 15, 120)], '海の向こうに橋頭堡を'),
  card('encircle', '包囲殲滅', 'attack', 'common', 2, 'enemy', [off(20), sm('inflict', 40, 90)], [off(20), sm('inflict', 65, 90)], '両翼から閉じる'),
  card('bombing', '戦略爆撃', 'attack', 'common', 2, 'enemy', [tm('industry', -15, 180), add('morale', -3, 'target')], [tm('industry', -22, 180), add('morale', -4, 'target')], '工場の灯を落とす'),
  card('raiders', '通商破壊', 'attack', 'common', 1, 'enemy', [tm('industry', -8, 180), unit('navy', -5, 1, 'target')], [tm('industry', -12, 180), unit('navy', -8, 2, 'target')], '航路を断つ'),
  card('sortie', '艦隊決戦', 'attack', 'common', 2, 'enemy', [sm('navalPower', 40, 120), unit('navy', -8, 2, 'target'), unit('navy', -4, 1)], [sm('navalPower', 60, 120), unit('navy', -12, 3, 'target'), unit('navy', -4, 1)], '主力、出港'),
  // ── 防衛 ──
  card('fortify', '陣地構築', 'defense', 'basic', 1, 'none', [sm('defense', 20, 180)], [sm('defense', 30, 180)], '塹壕と有刺鉄線'),
  card('homeguard', '国土防衛令', 'defense', 'common', 2, 'none', [sm('defense', 30, 180), unit('army', 4, 2)], [sm('defense', 40, 180), unit('army', 7, 3)], 'すべての街に守り手を'),
  card('depth', '縦深防御', 'defense', 'basic', 1, 'none', [sm('depth', 25, 270), sm('defense', 6, 270)], [sm('depth', 40, 270), sm('defense', 6, 270)], '土地で時間を買う'),
  card('airshield', '防空網', 'defense', 'common', 1, 'none', [unit('air', 8, 2), sm('defense', 8, 180)], [unit('air', 13, 3), sm('defense', 8, 180)], '空を見張る目'),
  // ── 外交 ──
  card('goodwill', '親善外交', 'diplomacy', 'basic', 1, 'nonEnemy', [rel(20), draw(1)], [rel(30), draw(1)], 'まずは晩餐会から'),
  card('alliance', '同盟交渉', 'diplomacy', 'basic', 2, 'neutral', [{ t: 'alliance', base: 35 }], [{ t: 'alliance', base: 50 }], '署名にはペンが 2 本要る'),
  card('nap', '不可侵条約', 'diplomacy', 'basic', 1, 'neutral', [pactNap(1095, 50), rel(10)], [pactNap(1095, 70), rel(10)], '背中を空けないために'),
  card('guarantee', '独立保障', 'diplomacy', 'basic', 1, 'neutral', [pactGuar(1460, 100), rel(20), tension(-1)], [pactGuar(1460, 100), rel(30), tension(-3)], '約束は重い'),
  card('demand', '領土要求', 'diplomacy', 'basic', 2, 'demandable', [demand(40)], [demand(55)], '地図に引かれた赤い線'),
  card('lendlease', '武器援助', 'diplomacy', 'basic', 2, 'friend', [unit('army', 10, 4, 'target'), tm('industry', 10, 270), rel(15), unit('army', -2, 0)], [unit('army', 16, 6, 'target'), tm('industry', 15, 270), rel(15), unit('army', -2, 0)], '戦わずに戦う'),
  card('volunteers', '義勇軍', 'diplomacy', 'common', 1, 'friendAtWar', [unit('army', 6, 3, 'target'), add('morale', 4, 'target'), unit('army', -2, 0), tension(1)], [unit('army', 10, 5, 'target'), add('morale', 6, 'target'), unit('army', -2, 0), tension(1)], '旗のない兵士たち'),
  card('embargo', '経済制裁', 'diplomacy', 'common', 1, 'nonEnemy', [tm('industry', -10, 365), rel(-20), tension(1)], [tm('industry', -16, 365), rel(-20), tension(1)], '石油は止められる'),
  card('joinwar', '参戦', 'diplomacy', 'common', 2, 'friendAtWar', [{ t: 'joinWar' }, add('morale', 5)], [{ t: 'joinWar' }, add('morale', 5)], '傍観の終わり', { upCost: 1 }),
  card('conference', '国際会議', 'diplomacy', 'common', 2, 'none', [tension(-6), add('morale', 3)], [tension(-10), add('morale', 3)], '長い机と冷めた珈琲'),
  // ── 工業 ──
  card('factory', '工業化計画', 'industry', 'basic', 2, 'none', [add('industry', 4)], [add('industry', 6)], '煙突の数だけ未来がある'),
  card('tanks', '戦車増産', 'industry', 'basic', 1, 'none', [sm('armyProd', 35, 180), unit('army', 3, 1)], [sm('armyProd', 50, 180), unit('army', 4, 2)], '鋼は嘘をつかない'),
  card('ships', '建艦計画', 'industry', 'basic', 1, 'none', [unit('navy', 6, 2), sm('navyProd', 25, 365)], [unit('navy', 9, 3), sm('navyProd', 35, 365)], '竜骨を据える'),
  card('aircraft', '航空増産', 'industry', 'basic', 1, 'none', [unit('air', 9, 2), sm('airProd', 25, 270)], [unit('air', 13, 4), sm('airProd', 35, 270)], '翼の時代'),
  card('wareconomy', '戦時経済', 'industry', 'common', 3, 'none', [add('mobilization', 15), sm('industry', 10, 540), add('morale', -4)], [add('mobilization', 15), sm('industry', 15, 540), add('morale', -2)], 'バターより大砲'),
  card('research', '技術開発', 'industry', 'common', 2, 'none', [add('quality', 3)], [add('quality', 5)], '設計図が戦場を変える'),
  card('resources', '資源確保', 'industry', 'common', 1, 'none', [sm('supply', 15, 270), sm('industry', 4, 270)], [sm('supply', 20, 270), sm('industry', 7, 270)], '油とゴムと鉄'),
  // ── 内政 ──
  card('speech', '国民演説', 'home', 'basic', 1, 'none', [add('morale', 8)], [add('morale', 12)], 'ラジオの前の沈黙'),
  card('conscript', '徴兵拡大', 'home', 'basic', 1, 'none', [unit('manpower', 25, 30), unit('army', 5, 2), add('morale', -3)], [unit('manpower', 25, 30), unit('army', 8, 3), add('morale', -2)], '駅のホームが混みあう'),
  card('rations', '配給と休養', 'home', 'common', 1, 'none', [add('exhaustion', -6), add('morale', 3)], [add('exhaustion', -10), add('morale', 3)], '温かいスープ'),
  card('mobilize', '総動員', 'home', 'common', 2, 'none', [add('mobilization', 20), unit('army', 8, 4), add('morale', -5)], [add('mobilization', 20), unit('army', 12, 6), add('morale', -3)], '国じゅうが持ち場につく'),
  card('reshuffle', '内閣改造', 'home', 'common', 1, 'none', [leadNext(1), draw(2)], [leadNext(1), draw(3)], '椅子の数は変わらない'),
  // ── 謀略・一発もの ──
  card('spies', '諜報網', 'intrigue', 'common', 1, 'enemyOrAttackable', [tm('defense', -12, 180), draw(1)], [tm('defense', -18, 180), draw(1)], '壁にも耳がある'),
  card('coup', '政変工作', 'intrigue', 'rare', 3, 'minorNeutral', [{ t: 'coup', base: 30 }], [{ t: 'coup', base: 45 }], '官邸の裏口'),
  card('ultimatum', '最後通牒', 'special', 'rare', 2, 'demandable', [demand(65), tension(3)], [demand(80), tension(3)], '回答期限は明朝', { exhaust: true }),
  card('codebreak', '暗号解読', 'special', 'rare', 2, 'none', [sm('attack', 12, 365), sm('defense', 12, 365), sm('navalPower', 12, 365)], [sm('attack', 18, 365), sm('defense', 18, 365), sm('navalPower', 18, 365)], '敵はまだ知らない', { exhaust: true }),
];

/** 最初は未解放（解放表は nations.ts の UNLOCKS） */

function doctrine(id: string, name: string, passives: DoctrineDef['passives']): DoctrineDef {
  return { id, name, passives, text: passiveLines(passives).join('、') };
}
const pm = (m: ModKey, pct: number) => ({ k: 'mod' as const, mod: m, pct });

export const DOCTRINES: DoctrineDef[] = [
  doctrine('d_blitz', '機動戦の教義', [pm('attack', 10)]),
  doctrine('d_fort', '要塞国家', [pm('defense', 15)]),
  doctrine('d_arsenal', '工廠の国', [pm('industry', 8)]),
  doctrine('d_iron', '不屈の銃後', [pm('exhaustion', -20), pm('moraleRegen', 40)]),
  doctrine('d_sea', '海洋国家', [pm('navalPower', 20), pm('landing', 20)]),
  doctrine('d_logi', '兵站重視', [pm('supply', 12)]),
  doctrine('d_people', '国民軍', [pm('manpower', 30), pm('armyProd', 8)]),
  doctrine('d_rule', '占領地の復興', [pm('occupation', 60), pm('moraleRegen', 20)]),
  doctrine('d_air', '航空主兵', [pm('airProd', 35), pm('attack', 4)]),
  doctrine('d_quiet', '静かな外交', [pm('diplomacy', 12)]),
  doctrine('d_staff', '大きな参謀本部', [{ k: 'hand', add: 1 }]),
  doctrine('d_strong', '強い内閣', [{ k: 'leadership', add: 1 }, pm('moraleRegen', -20)]),
];
