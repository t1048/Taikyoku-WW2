import type { CountryId, CountryView, World } from '../types.ts';
import type { App } from './app.ts';
import type { MapHover } from './mapApi.ts';
import { fill, h } from './dom.ts';
import { fmtDate, isVichy, num, regimeFace, relationWord, shownColor, shownName, signed, spainCivilWar } from './format.ts';

const STATUS = { active: '', exile: '（亡命政府）', dead: '（滅亡）' } as const;
const DOMINION: readonly CountryId[] = ['CAN', 'AUS', 'NZL', 'SAF'];

function lordShown(app: App, w: World, id: CountryId): string {
  const st = w.countries[id];
  if (!st) return app.names.name(id);
  return shownName(w, id, app.sim.countryView(w, id).name);
}

/** 宗主が本来の相手のときの固定の立場。変わっていたら null。ヴィシー下の仏印はフランスとは書かない */
function colonyLabel(w: World, id: CountryId, lord: CountryId): string | null {
  if (id === 'DEI' && lord === 'NED') return 'オランダの植民地政府';
  if (id === 'RAJ' && lord === 'GBR') return 'イギリスの植民地政府';
  if (id === 'MAL' && lord === 'GBR') return 'イギリスの植民地政府';
  if (id === 'FIC' && lord === 'FRA') return isVichy(w, 'FRA') ? 'ヴィシー政府の植民地政府' : 'フランスの植民地政府';
  if (id === 'PHI' && lord === 'USA') return 'アメリカの自治領政府';
  return null;
}

function countryLabel(app: App, w: World, id: CountryId): string {
  return shownName(w, id, app.names.name(id));
}

function stanceOf(app: App, w: World, v: CountryView): string | null {
  if (v.overlord) {
    const lordName = lordShown(app, w, v.overlord);
    if (v.id === 'FRA' && (isVichy(w, v.id) || v.name === 'ヴィシー政府')) return `${lordName}の従属国（ヴィシー政府）`;
    if (v.id === 'CHN' && (regimeFace(w, v.id)?.name === '南京国民政府' || v.name === '南京国民政府')) return `${lordName}の従属国（南京国民政府）`;
    return colonyLabel(w, v.id, v.overlord) ?? `${lordName}の従属国`;
  }
  if (DOMINION.includes(v.id)) return '英連邦の自治領';
  return null;
}

/** 地図に触れた時の札。画面の端で切れない側に出す */
export class HoverCard {
  readonly el = h('div.hover-card', { hidden: true });
  private last: MapHover | null = null;
  private readonly app: App;
  constructor(app: App) { this.app = app; }

  hide(): void { this.last = null; this.el.hidden = true; }

  show(w: World, m: MapHover): void {
    if (!m.country) { this.hide(); return; }
    const same = this.last?.country === m.country && this.last.region === m.region && !this.el.hidden;
    this.last = { ...m };
    if (!same) this.draw(w);
    this.move();
  }
  /** 日が進んだ時 */
  refresh(w: World): void { if (this.last) { this.draw(w); this.move(); } }

  private draw(w: World): void {
    const { app } = this;
    const m = this.last!;
    // 支配国は日々変わるので、地域から引き直す
    const r = m.region ? w.regions[m.region] : undefined;
    const v = app.sim.countryView(w, r?.controller ?? m.country!);
    const line = (k: string, x: string): HTMLElement => h('span', null, h('small', null, k), x);
    const stance = stanceOf(app, w, v);
    const civil = spainCivilWar(w) && (m.region === 'madrid' || m.region === 'seville');
    fill(this.el,
      h('header', null, h('i.swatch', { style: `background:${shownColor(w, v.id, app.names.color(v.id))}` }), h('b', null, shownName(w, v.id, v.name) + STATUS[v.status]), h('span', null, v.faction?.name ?? '陣営なし')),
      stance && h('p', null, stance),
      civil && h('p', null, '内戦中'),
      h('p', null, v.situation),
      h('div.hover-stats', null, line('陸', num(v.army)), line('海', num(v.navy)), line('空', num(v.air)), line('工業', num(v.industry)), line('士気', num(v.morale))),
      v.id !== w.player && h('p', null, v.enemies.includes(w.player) ? h('b.bad', null, '自国と交戦中') : `自国との関係 ${signed(v.relation)}（${relationWord(v.relation)}）`),
      v.homeLost >= 1 && h('p.bad', null, `本土の ${Math.round(v.homeLost)}% を失っている`),
      m.region && r && h('p.hover-region', null, `${app.names.region(m.region)} — 所有: ${countryLabel(app, w, r.owner)}${r.owner === r.controller ? '' : ` / 占領: ${countryLabel(app, w, r.controller)}`}`));
    this.el.hidden = false;
  }

  private move(): void {
    const m = this.last!;
    const b = this.el.getBoundingClientRect();
    const x = m.x + 18 + b.width > innerWidth - 8 ? m.x - 18 - b.width : m.x + 18;
    const y = m.y + 18 + b.height > innerHeight - 8 ? m.y - 12 - b.height : m.y + 18;
    this.el.style.left = `${Math.max(8, x)}px`;
    this.el.style.top = `${Math.max(8, y)}px`;
  }
}

/** 国の詳細 */
export function openCountry(app: App, w: World, id: CountryId): void {
  const v = app.sim.countryView(w, id);
  const name = shownName(w, id, v.name);
  const color = shownColor(w, id, app.names.color(id));
  const stance = stanceOf(app, w, v);
  const list = (ids: CountryId[]): string => ids.map((x) => countryLabel(app, w, x)).join('、') || 'なし';
  const pacts = w.pacts.filter((p) => (p.a === id || p.b === id) && p.until >= w.day).map((p) => {
    const other = countryLabel(app, w, p.a === id ? p.b : p.a);
    const what = p.kind === 'nonAggression' ? `${other}と不可侵条約` : p.kind === 'truce' ? `${other}と休戦` : p.a === id ? `${other}の独立を保障` : `${other}が独立を保障`;
    return `${what}（${fmtDate(p.until)}まで）`;
  });
  const dt = (k: string, x: string, cls = ''): HTMLElement[] => [h('dt', null, k), h('dd', { cls }, x)];
  const stats: [string, string][] = [
    ['国力', `${num(v.power)}（${v.rank} 位）`], ['工業', num(v.industry)], ['陸軍', num(v.army)], ['海軍', num(v.navy)],
    ['空軍', num(v.air)], ['士気', num(v.morale)], ['戦争の疲れ', num(v.exhaustion)], ['兵に出せる人口', `${num(v.manpower)} 万人`],
  ];
  app.open(name + STATUS[v.status], h('div.country', null,
    h('p.lede', null, h('i.swatch', { style: `background:${color}` }), ' ', v.situation),
    h('div.stat-grid', null, stats.map(([k, x]) => h('div', null, h('small', null, k), h('b', null, x)))),
    h('dl', null,
      stance ? dt('立場', stance) : [],
      dt('陣営', v.faction?.name ?? 'なし'),
      v.overlord ? dt('宗主国', lordShown(app, w, v.overlord)) : [],
      dt('傀儡国', list(v.puppets)),
      dt('交戦中', list(v.enemies), v.enemies.length ? 'bad' : ''),
      id !== w.player ? dt('自国との関係', `${signed(v.relation)}（${relationWord(v.relation)}）`) : [],
      dt('条約', pacts.join('、') || 'なし'),
      v.homeLost >= 1 ? dt('本土の喪失', `${Math.round(v.homeLost)}%`, 'bad') : []),
    h('h3', null, '効いている施策・特性'),
    v.activeModifiers.length === 0 ? h('p.mute', null, 'なし')
      : h('ul.mods', null, v.activeModifiers.map((m) => h('li', null, h('b', null, m.label), `　${m.text}`, h('small', null, m.until === null ? '　ずっと' : `　${fmtDate(m.until)}まで`))))));
}
