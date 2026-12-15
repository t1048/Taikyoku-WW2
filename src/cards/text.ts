/** 効果型から画面の日本語を作る（C）。HoI4 を知らない人にも伝わる短い文にする */
import type { Effect, ModKey, Passive, StatKey, Who } from '../types.ts';

const MINUS = '−';

function sgn(n: number): string {
  return n < 0 ? `${MINUS}${Math.abs(n)}` : `+${n}`;
}

function pre(who: Who): string {
  if (who === 'target') return '対象国の';
  if (who === 'allies') return '同盟国の';
  return '';
}

export const MOD_LABEL: Record<ModKey, string> = {
  industry: '工業',
  armyProd: '陸軍の生産',
  navyProd: '海軍の生産',
  airProd: '空軍の生産',
  manpower: '兵に出せる人口',
  attack: '攻撃',
  defense: '防御',
  inflict: '敵に与える損害',
  supply: '補給',
  depth: '縦深（奥地で敵の補給を削る）',
  navalPower: '海軍力',
  landing: '上陸の攻撃',
  moraleRegen: '士気の回復力',
  exhaustion: '戦争の疲れの増え方',
  occupation: '占領地の工業',
  diplomacy: '外交の成功率',
};

const UNIT_LABEL: Partial<Record<StatKey, string>> = {
  army: '陸軍',
  navy: '海軍',
  air: '空軍',
  manpower: '兵に出せる人口',
};

const ADD_LABEL: Partial<Record<StatKey, string>> = {
  morale: '士気',
  exhaustion: '戦争の疲れ',
  mobilization: '動員',
  industry: '工業',
  quality: '兵の質',
};

function years(days: number): string {
  if (days >= 365 && days % 365 === 0) return `${days / 365}年`;
  return `${days}日`;
}

/** 効果 1 つを 1 行にする。cardName は gainCard 用 */
export function effectLine(e: Effect, cardName?: (id: string) => string): string {
  switch (e.t) {
    case 'stat': {
      const p = pre(e.who);
      if (e.pct !== undefined && UNIT_LABEL[e.stat]) {
        const u = e.stat === 'manpower' ? ' 万人' : '';
        const m = e.min && e.min > 0 ? `（最低 ${e.pct < 0 ? MINUS : '+'}${e.min}${u}）` : '';
        return `${p}${UNIT_LABEL[e.stat]} ${sgn(e.pct)}%${m}`;
      }
      const v = e.add ?? 0;
      const label = ADD_LABEL[e.stat] ?? e.stat;
      if (e.stat === 'industry' || e.stat === 'quality') return `${p}${label} ${sgn(v)}%（ずっと続く）`;
      return `${p}${label} ${sgn(v)}`;
    }
    case 'mod':
      return `${pre(e.who)}${MOD_LABEL[e.mod]} ${sgn(e.pct)}%（${years(e.days)}）`;
    case 'offensive':
      return `対象国へ攻勢をかけ、攻撃 ${sgn(e.pct)}%（${years(e.days)}）`;
    case 'declareWar':
      return '未交戦なら宣戦布告する';
    case 'joinWar':
      return '対象国の側に立って参戦する';
    case 'whitePeace':
      return `停戦を持ちかける（成功率の基礎 ${e.base}%。戦況と疲れで変化）`;
    case 'alliance':
      return `同盟を申し込む（成功率の基礎 ${e.base}%。関係で変化）`;
    case 'demand':
      return `領土を要求する（成功率の基礎 ${e.base}%。断られると関係が悪化）`;
    case 'coup':
      return `政変を起こし、自国寄りの政権にする（成功率の基礎 ${e.base}%。失敗で関係が悪化）`;
    case 'pact':
      if (e.pact === 'nonAggression') return `不可侵条約を結ぶ（${years(e.days)}。成功率の基礎 ${e.base}%）`;
      return `独立を保障する（${years(e.days)}）。攻められたら参戦`;
    case 'relation':
      return `対象国との関係 ${sgn(e.add)}`;
    case 'tension':
      return `世界の緊張度 ${sgn(e.add)}`;
    case 'draw':
      return `カードを ${e.n} 枚引く`;
    case 'leadershipNext':
      return `次の閣議の指導力 ${sgn(e.add)}`;
    case 'gainCard':
      return `カード「${cardName ? cardName(e.card) : e.card}」を山札に加える`;
  }
}

export function effectLines(effects: Effect[], cardName?: (id: string) => string): string[] {
  return effects.map((e) => effectLine(e, cardName));
}

/** 永続の効果（国の特性・国是）の文 */
export function passiveLines(ps: Passive[]): string[] {
  return ps.map((p) => {
    if (p.k === 'mod') return `${MOD_LABEL[p.mod]} ${sgn(p.pct)}%`;
    if (p.k === 'leadership') return `毎回の指導力 ${sgn(p.add)}`;
    return `手札 ${sgn(p.add)} 枚`;
  });
}
