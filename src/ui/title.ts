import type { App, Screen } from './app.ts';
import { h } from './dom.ts';
import { fmtDate } from './format.ts';
import { ERA_NOTE, openAbout, openHelp, openSettings } from './menu.ts';

export function titleScreen(app: App): Screen {
  const { map, cards } = app;
  app.place('title');
  map.setInteractive(false);
  map.setPlayer(null);
  map.setTargets(null, '');
  map.highlight(null);
  map.setInsets({ top: 0, right: 0, bottom: 0, left: 0 });
  map.showControl(app.initialControl());
  map.focusCountries([], false);

  const saved = cards.load();
  const profile = cards.loadProfile();
  const next = [...cards.unlocks].sort((a, b) => a.points - b.points).find((u) => u.points > profile.points);
  const s = saved.session;

  const el = h('div.title-screen', null,
    h('div.title-sheet', null,
      h('p.title-kicker', null, '1936—1948'),
      h('h1.title-name', null, '大局'),
      h('p.title-sub', null, '指示して、世界の動きを見る'),
      h('nav.title-menu', null,
        s && h('button.btn.primary.big', { onclick: () => app.resume() }, '続きから',
          h('small', null, `${app.names.name(s.run.nation)}　${fmtDate(s.world.day)}`)),
        h('button.btn.big', { cls: s ? '' : 'primary', onclick: () => app.toNation() }, '新しく始める'),
        saved.broken && h('p.small.bad', null, '前の記録は読めませんでした'),
        h('div.title-minor', null,
          h('button.btn', { onclick: () => openHelp(app) }, '遊び方'),
          h('button.btn', { onclick: () => openSettings(app) }, '設定'),
          h('button.btn', { onclick: () => openAbout(app) }, 'この作品について'))),
      h('p.title-points', null,
        `累計の歴史点 ${profile.points}`,
        next && h('span.mute', null, `あと ${next.points - profile.points} 点で解放: ${next.text}`))),
    h('p.era-note', null, ERA_NOTE));
  return { name: 'title', el };
}
