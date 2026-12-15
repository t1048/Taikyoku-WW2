import type { Session } from '../types.ts';
import type { App, Screen } from './app.ts';
import { h } from './dom.ts';
import { factionName, fmtDate, num } from './format.ts';

/** 開幕の新聞 1 面 */
export function briefingScreen(app: App, s: Session): Screen {
  const { map, sim, cards, names } = app;
  app.place('briefing');
  const w = s.world;
  const n = cards.nations[s.run.nation];
  const v = sim.countryView(w, s.run.nation);
  map.setInteractive(false);
  map.setPlayer(s.run.nation);
  map.update(w, sim.fronts(w));
  map.setInsets({ top: 0, right: 0, bottom: 0, left: 0 });
  map.focusCountries([s.run.nation], false);

  const enemies = v.enemies.map((id) => names.name(id)).join('・');
  const flucts = w.fluctuations.flatMap((id) => sim.fluctuationDefs.find((f) => f.id === id) ?? []);
  const go = (): void => { app.sound.play('decide'); app.toGame(); };

  const el = h('div.briefing-screen', null,
    h('article.paper-front', null,
      h('header', null, h('span', null, fmtDate(w.day)), h('b', null, '大局新聞'), h('span', null, `seed ${w.seed}`)),
      h('h1', null, `${names.name(v.id)}、新しい年へ`),
      h('p.lede', null, n.intro),
      h('div.front-cols', null,
        h('section', null,
          h('h3', null, '自国の状況'),
          h('p', null, `国力は世界 ${v.rank} 位。工業 ${num(v.industry)}、陸軍 ${num(v.army)}、海軍 ${num(v.navy)}、航空 ${num(v.air)}。`),
          h('p', null, `${enemies ? `${enemies}と交戦中` : 'いまは平時'}。陣営は${factionName(w, v.id)}。`),
          h('h3', null, 'あなたの目標（3 つで勝利）'),
          h('ol.goals', null, n.goals.map((g) => h('li', null, g.text)))),
        h('section', null,
          h('h3', null, '今回の歴史のゆらぎ'),
          flucts.map((f) => h('p.fluct', null, h('b', null, f.name), h('br'), f.text)))),
      h('footer', null, h('button.btn.primary.big', { onclick: go }, '閣議を始める'))));
  return {
    name: 'briefing', el,
    onKey: (e) => { if (e.key === 'Enter') { go(); return true; } return false; },
  };
}
