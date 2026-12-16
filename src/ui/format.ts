import type { CardKind, CountryId, GameData, NewsKind, TargetRule, World } from '../types.ts';
import { dateToDay, dayToDate } from '../types.ts';

export const KIND_LABEL: Record<CardKind, string> = {
  attack: '攻撃', defense: '防衛', diplomacy: '外交', industry: '工業', home: '内政', intrigue: '謀略', special: '切り札',
};
export const KIND_COLOR: Record<CardKind, string> = {
  attack: '#b02a1e', defense: '#4c6a4f', diplomacy: '#28528c', industry: '#8a6420', home: '#7a4b78', intrigue: '#4a4a4a', special: '#2a251e',
};
export const RULE_LABEL: Record<TargetRule, string> = {
  none: '', enemy: '交戦中の国', attackable: '宣戦できる国', enemyOrAttackable: '敵国か、宣戦できる国', neutral: '陣営の外の国',
  nonEnemy: '敵でない国', friend: '味方の国', friendAtWar: '戦っている味方', demandable: '要求できる国', minorNeutral: '陣営の外の小国',
};
export const NEWS_GROUPS: { id: string; label: string; kinds: NewsKind[] }[] = [
  { id: 'war', label: '戦争', kinds: ['war', 'join', 'capture', 'capital', 'landing', 'surrender'] },
  { id: 'dip', label: '外交・講和', kinds: ['peace', 'alliance', 'diplomacy'] },
  { id: 'home', label: '政治・経済', kinds: ['politics', 'economy', 'event'] },
  { id: 'own', label: '指示と目標', kinds: ['player', 'goal'] },
];
export const CHOICE_LABEL: Record<string, string> = {
  annex: '併合する', puppet: '傀儡国にする', lenient: '寛大に講和する', accept: '受ける', refuse: '断る',
};

export function fmtDate(day: number): string {
  const { y, m, d } = dayToDate(day);
  return `${y}年${m}月${d}日`;
}
export function fmtShort(day: number): string {
  const { m, d } = dayToDate(day);
  return `${m}/${d}`;
}
export function quarterName(day: number): string {
  const { y, m } = dayToDate(day);
  return `${y}年 第${Math.floor((m - 1) / 3) + 1}四半期`;
}
/** 10 未満だけ小数 1 桁 */
export function num(v: number): string {
  if (!Number.isFinite(v)) return '—';
  return Math.abs(v) < 10 && Math.abs(v - Math.round(v)) >= 0.05 ? v.toFixed(1) : String(Math.round(v));
}
export function signed(v: number): string {
  const s = num(Math.abs(v));
  return s === '0' ? '±0' : (v > 0 ? '+' : '−') + s;
}
export function tensionWord(t: number): string {
  return t >= 85 ? '破局' : t >= 65 ? '一触即発' : t >= 45 ? '緊迫' : t >= 25 ? '不穏' : '平穏';
}
export function relationWord(r: number): string {
  return r >= 60 ? '親密' : r >= 30 ? '友好' : r > -15 ? 'ふつう' : r > -50 ? '冷たい' : '険悪';
}
export function factionName(w: World, id: CountryId): string {
  return w.factions.find((f) => f.members.includes(id))?.name ?? 'なし';
}

/** 見出しがまだない時の 1 行 */
export function quietLine(w: World): string {
  return w.wars.length ? `${w.wars.map((x) => x.name).join('・')}が続いている。` : '世界は、まだ静かです。';
}

/** 枢軸の従属であるあいだのフランスの色。解放後は静的データの青に戻す */
export const VICHY_COLOR = '#6e7c8a';

/** スペイン内戦を地図に出す期間（両端を含む） */
export const CIVIL_FROM = dateToDay('1936-07-18');
export const CIVIL_TO = dateToDay('1939-03-31');

/** FRA が存続し、宗主の陣営が枢軸か宗主がドイツのあいだ。解放後はフランスの名と元の色に戻す */
export function isVichy(w: World, id: CountryId): boolean {
  if (id !== 'FRA') return false;
  const fra = w.countries.FRA;
  if (!fra || fra.status !== 'active' || fra.overlord === null) return false;
  const lord = w.countries[fra.overlord];
  return lord?.bloc === 'axis' || fra.overlord === 'GER';
}

/** 画面上の国名。ヴィシーのあいだは、view がまだ書き換えていなくてもこの名にする */
export function shownName(w: World, id: CountryId, viewName: string): string {
  if (isVichy(w, id) && viewName !== 'ヴィシー政府') return 'ヴィシー政府';
  return viewName;
}

export function shownColor(w: World, id: CountryId, base: string): string {
  return isVichy(w, id) ? VICHY_COLOR : base;
}

/** マドリードとセビリアがスペインのままの内戦期間 */
export function spainCivilWar(w: World): boolean {
  if (w.day < CIVIL_FROM || w.day > CIVIL_TO) return false;
  const spa = w.countries.SPA;
  if (!spa || spa.status !== 'active') return false;
  const madrid = w.regions.madrid;
  const seville = w.regions.seville;
  return !!madrid && !!seville && madrid.controller === 'SPA' && seville.controller === 'SPA';
}

/** 国と地域の名前・色 */
export class Names {
  private readonly c: Map<string, GameData['countries'][number]>;
  private readonly r: Map<string, GameData['regions'][number]>;
  constructor(data: GameData) {
    this.c = new Map(data.countries.map((x) => [x.id, x]));
    this.r = new Map(data.regions.map((x) => [x.id, x]));
  }
  name(id: CountryId): string { return this.c.get(id)?.name ?? id; }
  color(id: CountryId): string { return this.c.get(id)?.color ?? '#888888'; }
  region(id: string): string { return this.r.get(id)?.name ?? id; }
}
