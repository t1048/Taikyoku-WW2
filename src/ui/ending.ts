import type { RunResult, Session, World } from '../types.ts';
import type { App, Screen } from './app.ts';
import { chronicleList, historyList, tabbed } from './chronicle.ts';
import { h, setText } from './dom.ts';
import { fmtDate, signed } from './format.ts';

const OUTCOME = { victory: '勝利', survived: '存続', defeat: '敗戦' } as const;
/** 再生にかける秒数 */
const REPLAY_SEC = 24;

function defeatText(w: World): string {
  const d = w.defeated.find((x) => x.country === w.player);
  return d ? `${fmtDate(d.day)}、国は敗れた。` : w.end?.text ?? '国は敗れた。';
}

export function endingScreen(app: App, s: Session, r: RunResult): Screen {
  const { map, sim, names, data } = app;
  app.place('ending');
  const w = s.world;
  const me = s.run.nation;
  const lastDay = w.day;
  map.setInteractive(true);
  map.setTargets(null, '');
  map.highlight(null);
  map.setPlayer(null);
  map.setInsets({ top: 0, right: 0, bottom: 0, left: 0 });

  // 世界地図の再生
  let day = lastDay;
  let shown = -1;
  let playing = false;
  let last = 0;
  const dateEl = h('b.replay-date');
  const playBtn = h('button.btn', { onclick: () => { playing = !playing; if (playing && day >= lastDay) day = 0; draw(); } });
  const jump = (d: number): void => { playing = false; day = d; draw(); };
  const slider: HTMLInputElement = h('input', { type: 'range', min: '0', max: String(lastDay), 'aria-label': '日付', oninput: () => jump(Number(slider.value)) });
  function draw(): void {
    const d = Math.floor(day);
    setText(playBtn, playing ? '止める' : '再生');
    if (d === shown) return;
    shown = d;
    setText(dateEl, fmtDate(d));
    slider.value = String(d);
    map.showControl(sim.controlAt(w, d));
  }
  // つまみの上の大事件の印。近いものは省く
  const marks: HTMLElement[] = [];
  let prev = -Infinity;
  for (const n of w.news) {
    if (n.importance !== 3 || n.day - prev < lastDay / 50) continue;
    prev = n.day;
    marks.push(h('button.mark', { title: `${fmtDate(n.day)}　${n.headline}`, 'aria-label': `${fmtDate(n.day)} ${n.headline}`, style: `left:${(n.day / Math.max(1, lastDay)) * 100}%`, onclick: () => jump(n.day) }));
  }

  const score = (): HTMLElement => h('div.score', null,
    h('table', null, h('tbody', null, r.lines.map((l) => h('tr', null, h('td', null, l.label), h('td', null, signed(l.points)))),
      h('tr.total', null, h('td', null, '今回の歴史点'), h('td', null, String(r.total))))),
    h('p', null, `累計 ${r.before.points} → ${r.after.points}`),
    h('h3', null, '新しい解放'),
    r.newUnlocks.length ? h('ul', null, r.newUnlocks.map((u) => h('li', null, u.text))) : h('p.mute', null, '今回はありません。'));
  const epilogue = (): HTMLElement => h('div.epilogue', null, sim.epilogue(w).map((e) => h('div', null, h('h3', null, e.title), h('p', null, e.text))));

  // 観戦で年末まで進むと world.end は timeUp に変わるので、得点を数えた時の結果で見る
  const defeated = r.outcome === 'defeat';
  const summary = defeated ? defeatText(w) : r.outcome === 'victory' ? '掲げた 3 つの目標をすべて果たした。' : `${fmtDate(lastDay)}まで国を保った。`;
  const majors = data.countries.filter((c) => c.major).map((c) => c.id);

  const el = h('div.ending-screen', null,
    h('header.ending-head', null,
      h('b.stamp', { cls: r.outcome }, OUTCOME[r.outcome]),
      h('div', null, h('h1', null, `${names.name(me)}の 1936—${fmtDate(lastDay).slice(0, 4)}`), h('p', null, summary)),
      h('div.ending-points', null, h('small', null, '歴史点'), h('b', null, String(r.total)))),
    h('div.replay', null, playBtn, dateEl, h('div.slider', null, h('div.marks', null, marks), slider)),
    h('div.ending-chart', null, h('h3', null, '勢力の推移'),
      w.statLog.length > 1 ? app.charts.powerLines(w.statLog, data, majors, { width: Math.max(1280, innerWidth) - 510, height: 128 }) : h('p.mute', null, '記録が短く、線を描けません。')),
    h('div.ending-right', null,
      tabbed([
        { label: 'その後の世界', make: epilogue },
        { label: '歴史点', make: score },
        { label: '年表', make: () => chronicleList(app, w) },
        { label: 'あなたの指示', make: () => historyList(app, s) },
      ]),
      h('footer', null,
        w.end?.reason === 'playerDefeated' && s.run.phase === 'playing' && h('button.btn.wide-btn', { onclick: () => app.observe() }, 'この後の世界を眺める'),
        h('button.btn', { onclick: () => app.toNation(me, w.seed) }, '同じ seed でもう一度'),
        h('button.btn.primary', { onclick: () => app.toNation() }, '別の国で'),
        h('button.btn', { onclick: () => app.toTitle() }, 'タイトルへ'))));
  draw();
  map.focusCountries([], false);

  return {
    name: 'ending', el,
    tick: (now) => {
      const dt = last ? Math.min(now - last, 100) : 0;
      last = now;
      if (!playing) return;
      day += (lastDay / (REPLAY_SEC * 1000)) * dt;
      if (day >= lastDay) { day = lastDay; playing = false; }
      draw();
    },
    resync: () => { last = 0; },
    onKey: (e) => {
      if (e.code === 'Space') { playBtn.click(); return true; }
      if (e.code === 'Escape') { app.openMenu(); return true; }
      return false;
    },
  };
}
