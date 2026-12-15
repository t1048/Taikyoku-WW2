import type { Session, World } from '../types.ts';
import type { App } from './app.ts';
import { fill, h } from './dom.ts';
import { fmtDate, NEWS_GROUPS } from './format.ts';

/** 年表。種類で絞れる */
export function chronicleList(app: App, w: World): HTMLElement {
  const off = new Set<string>();
  const body = h('div.chron');
  const bar = h('div.chips', { role: 'group', 'aria-label': '種類で絞る' });
  const render = (): void => {
    fill(bar, NEWS_GROUPS.map((g) => h('button.chip', {
      'aria-pressed': !off.has(g.id),
      onclick: () => { if (!off.delete(g.id)) off.add(g.id); render(); },
    }, g.label)));
    const hide = new Set(NEWS_GROUPS.filter((g) => off.has(g.id)).flatMap((g) => g.kinds));
    const rows = w.news.filter((n) => n.importance >= 2 && !hide.has(n.kind)).reverse();
    fill(body, rows.length === 0 && h('p.mute', null, '年表に残る出来事は、まだありません。'),
      rows.map((n) => h('div.chron-row', { cls: (n.importance === 3 ? 'big ' : '') + (n.countries.includes(w.player) ? 'own' : '') },
        h('time', null, fmtDate(n.day)),
        h('div', null, h('b', null, n.headline), n.body && h('p', null, n.body)))));
  };
  render();
  return h('div.chron-wrap', null, bar, h('p.small.mute', null, `新しい順。赤い線は${app.names.name(w.player)}が関わる出来事。`), body);
}

/** あなたの指示 */
export function historyList(app: App, s: Session): HTMLElement {
  return h('div.chron', null,
    s.run.history.length === 0 && h('p.mute', null, 'まだ指示を出していません。'),
    [...s.run.history].reverse().map((p) => h('div.chron-row', null,
      h('time', null, fmtDate(p.day)),
      h('div', null,
        h('b', null, app.cards.cardText(p.card, p.upgraded).name + (p.target ? ` → ${app.names.name(p.target)}` : '')),
        p.outcomes.map((o) => h('p', { cls: o.ok ? '' : 'bad' }, o.text))))));
}

/** 見出しのタブと中身 */
export function tabbed(tabs: { label: string; make: () => HTMLElement }[]): HTMLElement {
  const bar = h('div.tabs', { role: 'tablist' });
  const pane = h('div.tab-pane', { role: 'tabpanel' });
  const show = (i: number): void => {
    fill(bar, tabs.map((t, k) => h('button.tab', { role: 'tab', 'aria-selected': k === i, onclick: () => show(k) }, t.label)));
    fill(pane, tabs[i]!.make());
    pane.scrollTop = 0;
  };
  show(0);
  return h('div.tabbed', null, bar, pane);
}

export function openChronicle(app: App, s: Session): void {
  app.open('年表', tabbed([
    { label: '世界の出来事', make: () => chronicleList(app, s.world) },
    { label: 'あなたの指示', make: () => historyList(app, s) },
  ]), { wide: true });
}
