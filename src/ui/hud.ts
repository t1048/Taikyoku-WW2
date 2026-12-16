import type { NewsItem, PlayerStats } from '../types.ts';
import type { GameScreen } from './game.ts';
import { fill, h, setText } from './dom.ts';
import { fmtDate, fmtShort, num, quietLine, shownColor, shownName, signed, tensionWord } from './format.ts';

const STATS: { key: keyof PlayerStats; label: string; title: string }[] = [
  { key: 'industry', label: '工業', title: '工業力。軍備の増える速さ' },
  { key: 'army', label: '陸', title: '陸軍の大きさ' },
  { key: 'navy', label: '海', title: '海軍の大きさ' },
  { key: 'air', label: '空', title: '空軍の大きさ' },
  { key: 'morale', label: '士気', title: '士気。0 に近づくと降伏が近い' },
  { key: 'exhaustion', label: '疲れ', title: '戦争の疲れ。高いほど士気が下がる' },
];

/** 地域がある、または世相でない見出しは地図へ寄る。地域の無い世相は寄せない */
function newsPlace(n: NewsItem): 'region' | 'capital' | null {
  if (n.region) return 'region';
  if (!n.countries.length) return null;
  if (!n.cause && (n.kind === 'event' || n.kind === 'economy' || n.kind === 'politics')) return null;
  return 'capital';
}

function focusNews(g: GameScreen, n: NewsItem): void {
  const map = g.app.map;
  if (n.region) { map.focusRegion(n.region, true); return; }
  const id = n.countries[0];
  if (!id) return;
  const w = g.session.world;
  const cap = w.countries[id]?.capital;
  if (cap && w.regions[cap]) map.focusRegion(cap, true);
  else map.focusCountries([id], true);
}

/** 目標の進み */
export function goalList(g: GameScreen): HTMLElement {
  return h('ol.goal-state', null, g.app.cards.goalStatus(g.session).map((x) =>
    h('li', { cls: x.done ? 'done' : '' }, h('span', null, x.goal.text), h('small', null, x.done ? '達成' : x.text))));
}

/** 上端・見出し・通常時の右列・地図の移動 */
export class Hud {
  readonly top: HTMLElement;
  readonly news: HTMLElement;
  readonly right: HTMLElement;
  readonly tools: HTMLElement;

  private readonly g: GameScreen;
  private readonly date = h('b.date');
  private readonly tensionBar = h('i');
  private readonly tensionText = h('b');
  private readonly stats = new Map<keyof PlayerStats, { box: HTMLElement; val: HTMLElement; dif: HTMLElement }>();
  private readonly clock = h('div.clock', { role: 'group', 'aria-label': '時計' });
  private readonly newsList = h('div.news-list');
  private readonly bars = h('div.bars');
  private readonly goals = h('div');
  private readonly trend = h('div.trend');
  private readonly trendBox: HTMLDetailsElement;
  private newsKey = -2;
  private barsDay = -99;
  private trendLen = -1;
  private locked = false;
  private readonly meSwatch: HTMLElement;
  private readonly meName: HTMLElement;

  constructor(g: GameScreen) {
    this.g = g;
    const me = g.session.run.nation;
    this.meSwatch = h('i.swatch', { style: `background:${g.app.names.color(me)}` });
    this.meName = h('b', null, g.app.names.name(me));
    this.top = h('header.top', null,
      this.date,
      h('div.tension', { title: '世界の緊張度。高いほど大きな戦争が起きやすい' },
        h('small', null, '緊張'), h('span.gauge', null, this.tensionBar), this.tensionText),
      h('div.me', null, this.meSwatch, this.meName),
      h('div.stats', null, STATS.map((s) => {
        const val = h('b'), dif = h('em');
        const box = h('span.stat', { title: `${s.title}。右は前の閣議からの変化` }, h('small', null, s.label), val, dif);
        this.stats.set(s.key, { box, val, dif });
        return box;
      })),
      this.clock,
      h('button.btn', { onclick: () => g.app.openMenu() }, 'メニュー'));
    this.news = h('section.news', { 'aria-label': '見出し' },
      h('header', null, h('h2', null, '見出し'), h('button.link', { onclick: () => g.chronicle() }, '年表を開く')), this.newsList);
    this.trendBox = h('details.more', { ontoggle: () => { this.trendLen = -1; this.drawTrend(); } }, h('summary', null, '推移'), this.trend);
    this.right = h('section.right', { 'aria-label': '勢力と目標' },
      h('h2', null, '勢力比'), this.bars, this.trendBox,
      h('h2', null, '目標'), this.goals);
    const { map } = g.app;
    const tool = (label: string, title: string, on: () => void): HTMLElement => h('button.btn', { title, onclick: on }, label);
    this.tools = h('div.tools', { role: 'group', 'aria-label': '地図の移動' },
      tool('拡大', '地図を大きく（ホイールでも）', () => map.zoomBy(1.5)),
      tool('縮小', '地図を小さく（ホイールでも）', () => map.zoomBy(1 / 1.5)),
      tool('全体', '世界全体を見る', () => map.focusCountries([], true)),
      tool('自国', '自国へ移動（H）', () => g.home()));
    this.drawClock();
  }

  /** 閣議と講和の間、速さは変えられない */
  setLocked(on: boolean): void {
    if (this.locked !== on) { this.locked = on; this.drawClock(); }
  }

  drawClock(): void {
    const { g } = this;
    const b = (label: string, title: string, on: boolean, act: () => void): HTMLElement =>
      h('button.btn', { title, 'aria-pressed': on && !this.locked, disabled: this.locked, onclick: act }, label);
    fill(this.clock,
      b('停止', '一時停止（Space）', g.isPaused, () => g.togglePause()),
      ([1, 2, 4] as const).map((v, i) => b(`${v}x`, `速さ ${v}x（${i + 1}）`, !g.isPaused && g.currentSpeed === v, () => g.setSpeed(v))));
  }

  update(): void {
    const { g } = this;
    const { world: w, run } = g.session;
    setText(this.date, fmtDate(w.day));
    this.tensionBar.style.width = `${Math.max(0, Math.min(100, w.tension))}%`;
    setText(this.tensionText, tensionWord(w.tension));
    this.tensionText.className = w.tension >= 65 ? 'bad' : '';
    const v = g.app.sim.countryView(w, run.nation);
    setText(this.meName, shownName(w, run.nation, v.name));
    this.meSwatch.style.background = shownColor(w, run.nation, g.app.names.color(run.nation));
    for (const s of STATS) {
      const el = this.stats.get(s.key)!;
      if (s.key === 'exhaustion') el.box.hidden = v.enemies.length === 0;
      setText(el.val, num(v[s.key]));
      const d = run.lastStats ? v[s.key] - run.lastStats[s.key] : 0;
      const show = Math.abs(d) >= 0.5;
      setText(el.dif, show ? signed(d) : '');
      el.dif.className = show ? ((s.key === 'exhaustion' ? d < 0 : d > 0) ? 'good' : 'bad') : '';
    }
    this.drawNews();
    if (Math.abs(w.day - this.barsDay) >= 5) { this.barsDay = w.day; this.drawBars(); }
    fill(this.goals, goalList(g));
    this.drawTrend();
  }

  private drawNews(): void {
    const { g } = this;
    const rows = g.session.world.news.slice(-6).reverse();
    const key = rows[0]?.id ?? -1;
    if (key === this.newsKey) return;
    this.newsKey = key;
    fill(this.newsList, rows.length === 0 && h('p.mute', null, quietLine(g.session.world)),
      rows.map((n) => {
        const place = newsPlace(n);
        const cls = `i${n.importance}${n.countries.includes(g.session.run.nation) ? ' own' : ''}`;
        const when = h('time', null, fmtShort(n.day));
        if (!place) return h('div.news-row', { cls, title: n.body ? `${n.headline}\n${n.body}` : n.headline }, when, h('span', null, n.headline));
        return h('button.news-row', {
          cls, title: '地図で見る', onclick: () => focusNews(g, n),
        }, when, h('span', { style: 'text-decoration:underline;text-underline-offset:2px' }, n.headline),
          h('small', { style: 'flex:none;font:11px var(--gothic);color:var(--ink-sub)' }, '地図で見る'));
      }));
  }

  private drawBars(): void {
    const { g } = this;
    const me = g.session.run.nation;
    const all = g.app.sim.ranking(g.session.world);
    const top = all.slice(0, 6);
    const mine = all.find((x) => x.id === me);
    if (mine && !top.includes(mine)) top.push(mine);
    fill(this.bars, g.app.charts.powerBars(top.map((x) => ({
      label: shownName(g.session.world, x.id, g.app.sim.countryView(g.session.world, x.id).name),
      value: x.power, color: shownColor(g.session.world, x.id, g.app.names.color(x.id)), self: x.id === me,
    }))));
  }

  private drawTrend(): void {
    const { g } = this;
    const log = g.session.world.statLog;
    if (!this.trendBox.open || log.length === this.trendLen) return;
    this.trendLen = log.length;
    const ids = g.app.sim.ranking(g.session.world).slice(0, 4).map((x) => x.id);
    if (!ids.includes(g.session.run.nation)) ids.push(g.session.run.nation);
    fill(this.trend, log.length < 2 ? h('p.mute', null, '数か月たつと線が出ます。')
      : g.app.charts.powerLines(log, g.app.data, ids, { width: 216, height: 130 }));
  }
}
