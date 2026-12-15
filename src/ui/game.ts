import type { DayResult, NewsItem, PeaceAnswer, RunSignal, Session } from '../types.ts';
import type { App, Screen } from './app.ts';
import type { MapHover } from './mapApi.ts';
import { CabinetView } from './cabinet.ts';
import { openChronicle } from './chronicle.ts';
import { HoverCard, openCountry } from './country.ts';
import { fill, h } from './dom.ts';
import { Hud } from './hud.ts';
import { peaceExtra } from './peace.ts';
import { Tutorial } from './tutorial.ts';

const DAY_MS = 300;
const MAX_DAYS_PER_FRAME = 4;
/** 「次の大事件まで任せる」で自動にする閣議の数（押した時の閣議を含む） */
const DELEGATE_CABINETS = 4;

type Mode = 'run' | 'cabinet' | 'peace';

/** ゲーム中の画面。進行の状態は持たず、毎回 World と Run から次にすることを決める（ui.md §2） */
export class GameScreen implements Screen {
  readonly name = 'game';
  readonly app: App;
  readonly session: Session;
  readonly el: HTMLElement;
  /** 右列・下端・案内の帯。閣議の間だけ CabinetView が中身を入れる */
  readonly side = h('section.side', { 'aria-label': '報告と議題' });
  readonly bottom = h('section.bottom', { 'aria-label': '手札' });
  readonly band = h('div.band');

  private readonly hud: Hud;
  private readonly hover: HoverCard;
  private readonly tutorial: Tutorial;
  private readonly peaceBox = h('div.peace-box');
  private readonly banner = h('div.banner', { hidden: true });
  private readonly strip = h('div.strip', { hidden: true });

  private mode: Mode | null = null;
  private cabinet: CabinetView | null = null;
  private peaceId = -1;
  private paused = false;
  private speed: 1 | 2 | 4;
  /** この後、自動で終える閣議の数 */
  private delegateLeft = 0;
  private last = 0;
  private acc = 0;
  private lastNews: number;
  private banners: NewsItem[] = [];
  private bannerUntil = 0;
  private dead = false;

  constructor(app: App, session: Session) {
    this.app = app;
    this.session = session;
    this.speed = app.settings.speed;
    this.lastNews = session.world.news.at(-1)?.id ?? -1;
    app.place('game');
    this.hud = new Hud(this);
    this.hover = new HoverCard(app);
    this.tutorial = new Tutorial(this);
    this.el = h('div.game', null,
      this.hud.top, this.band, this.hud.news, this.hud.right, this.hud.tools,
      this.side, this.bottom, this.peaceBox, this.strip, this.banner, this.tutorial.el, this.hover.el);

    const { map } = app;
    const me = session.run.nation;
    map.highlight(null);
    map.setTargets(null, '');
    map.setPlayer(me);
    map.setInteractive(true);
    this.applyPace();
    this.refresh();
    this.setInsets(session.run.cabinet !== null || app.cards.cabinetDue(session) ? 'cabinet' : 'run');
    map.focusCountries([me], false);
    if (!app.settings.tutorialSeen && session.run.phase === 'playing') this.startTutorial();
  }

  destroy(): void {
    this.dead = true;
    this.tutorial.stop();
    this.cabinet?.leave();
    this.app.map.setTargets(null, '');
  }

  // ── 進行 ──

  resync(): void { this.last = 0; this.acc = 0; }

  tick(now: number): void {
    const dt = this.last ? Math.min(now - this.last, 250) : 0;
    this.last = now;
    this.tickBanner(now);
    if (!this.decide() || this.paused) { this.acc = 0; return; }
    const ms = DAY_MS / this.speed;
    this.acc += dt;
    let n = 0;
    while (this.acc >= ms && n < MAX_DAYS_PER_FRAME) {
      this.acc -= ms;
      n++;
      const r = this.app.sim.stepDay(this.session.world);
      this.absorb(r);
      this.signals(this.app.cards.onDay(this.session, r));
      if (this.app.blocked() || !this.decide()) { this.acc = 0; break; }
    }
    if (this.acc > ms) this.acc = ms;
    if (n && !this.dead) this.refresh();
  }

  /** 今すべきことを決めて移る。時計を進めてよければ true */
  private decide(): boolean {
    if (this.dead) return false;
    const { world: w, run } = this.session;
    const { cards } = this.app;
    // 1. 終わり
    if (w.end && (w.end.reason === 'timeUp' || run.phase === 'playing')) {
      this.app.finish();
      return false;
    }
    // 2. 開いている閣議
    if (run.cabinet) { this.setMode('cabinet'); return false; }
    // 3. 講和
    const offer = w.pendingPeace[0];
    if (offer) {
      if (run.phase === 'observing') { this.answerPeace(offer.id, offer.recommended); return false; }
      if (this.mode !== 'peace' || this.peaceId !== offer.id) {
        this.release('講和の選択');
        this.setMode('peace');
        this.peaceId = offer.id;
        fill(this.peaceBox, peaceExtra(this.app, w, offer, (a) => { this.app.sound.play('decide'); this.answerPeace(offer.id, a); }));
        this.app.map.focusCountries([offer.kind === 'settlement' ? offer.loser : offer.from], true);
        this.refresh();
      }
      return false;
    }
    // 4. 四半期の初日
    if (cards.cabinetDue(this.session)) {
      this.absorb(cards.beginCabinet(this.session));
      this.app.save();
      if (this.delegateLeft > 0) {
        this.delegateLeft--;
        this.closeCabinet();
        if (this.delegateLeft === 0) this.release('1 年が過ぎた');
        else this.drawStrip();
      } else {
        this.setMode('cabinet');
      }
      this.refresh();
      return false;
    }
    // 5. 時計を進める
    this.setMode('run');
    return true;
  }

  private setMode(m: Mode): void {
    if (this.mode === m) return;
    this.mode = m;
    this.el.dataset.mode = m;
    this.setInsets(m);
    if (m !== 'peace') { this.peaceId = -1; this.peaceBox.replaceChildren(); }
    this.cabinet?.leave();
    this.cabinet = m === 'cabinet' ? new CabinetView(this) : null;
    if (m !== 'peace') this.tutorial.on(m);
    this.hud.setLocked(m !== 'run');
  }

  private setInsets(m: Mode): void {
    this.app.map.setInsets(
      m === 'cabinet' ? { top: 72, right: 340, bottom: 200, left: 0 }
        : m === 'peace' ? { top: 44, right: 760, bottom: 0, left: 0 }
          : { top: 44, right: 264, bottom: 0, left: 0 });
  }

  private closeCabinet(): void {
    this.absorb(this.app.cards.endCabinet(this.session));
    this.app.save();
  }

  /** 閣議を終える（残った議題は任せる） */
  endCabinet(delegate: boolean): void {
    if (!this.session.run.cabinet) return;
    this.app.sound.play('decide');
    this.delegateLeft = delegate ? DELEGATE_CABINETS - 1 : 0;
    this.closeCabinet();
    this.paused = false;
    this.hud.drawClock();
    this.drawStrip();
    this.resync();
    this.decide();
    if (!this.dead) this.refresh();
  }

  private answerPeace(id: number, a: PeaceAnswer): void {
    const r = this.app.sim.resolvePeace(this.session.world, id, a);
    this.absorb(r);
    this.signals(this.app.cards.onDay(this.session, r));
    this.app.save();
    this.resync();
    this.peaceId = -1;
    if (!this.app.blocked()) this.decide();
    if (!this.dead) this.refresh();
  }

  private signals(list: RunSignal[]): void {
    for (const s of list) {
      if (s.s === 'goal') {
        this.app.sound.play('goal');
        this.app.toast(`目標達成: ${s.goal.text}`, 'good');
        this.release('目標の達成');
      } else if (s.s === 'victory') {
        this.release('勝利');
        this.victory();
      }
      // defeat と timeUp は world.end を見て decide が結末へ移る
    }
  }

  private victory(): void {
    const { app } = this;
    const close = app.open('勝利', h('div', null,
      h('p.lede', null, `${app.names.name(this.session.run.nation)}は、掲げた 3 つの目標をすべて果たしました。`),
      h('p', null, 'この先の世界を 1948 年末まで見届けることも、ここで筆を置くこともできます。'),
      h('div.row.end', null,
        h('button.btn', { onclick: () => app.finish() }, 'ここで終える'),
        h('button.btn.primary', { 'data-focus': '1', onclick: () => close() }, '続ける'))), { closable: false });
  }

  /** 操作と日送りの結果を、地図・見出し・音へ流す */
  absorb(r: DayResult): void {
    const { app } = this;
    const me = this.session.run.nation;
    if (r.fx.length) app.map.playFx(r.fx);
    if (r.fx.some((f) => f.fx === 'capitalFall')) app.sound.play('fall');
    else if (this.speed < 4 && r.fx.some((f) => f.fx === 'capture' && f.from === me)) app.sound.play('alarm');
    // C の見出し（pushNews）も拾えるよう、戻り値でなく world.news の新しい分を見る
    const all = this.session.world.news;
    const fresh: NewsItem[] = [];
    for (let i = all.length - 1; i >= 0 && all[i]!.id > this.lastNews; i--) fresh.unshift(all[i]!);
    if (!fresh.length) return;
    this.lastNews = fresh.at(-1)!.id;
    for (const n of fresh) {
      if (n.importance === 3) {
        this.banners.push(n);
        if (this.banners.length > 3) this.banners.shift();
        if (n.countries.includes(me)) this.release('自国の大きな出来事');
      }
      if (n.importance < 2) continue;
      if (n.kind === 'war' || n.kind === 'join') app.sound.play('war');
      else if (n.kind !== 'goal' && n.kind !== 'capital') app.sound.play('news');
    }
  }

  /** 画面を今の世界に合わせる */
  refresh(): void {
    const { world: w } = this.session;
    this.app.map.update(w, this.app.sim.fronts(w));
    this.hud.update();
    this.hover.refresh(w);
  }

  private tickBanner(now: number): void {
    if (now < this.bannerUntil) return;
    const n = this.banners.shift();
    this.banner.hidden = !n;
    if (!n) return;
    fill(this.banner, h('b', null, n.headline), n.body && h('span', null, n.body));
    this.bannerUntil = now + (this.speed === 4 ? 1250 : 2500);
  }

  // ── 任せる ──

  private release(why: string): void {
    if (!this.strip.hidden) this.app.toast(`任せるのを終えました（${why}）。次の閣議で止まります`);
    this.delegateLeft = 0;
    this.drawStrip();
  }
  private drawStrip(): void {
    this.strip.hidden = this.delegateLeft === 0;
    fill(this.strip, h('span', null, `大事件まで任せています（あと ${this.delegateLeft} 回の閣議）`),
      h('button.btn', { onclick: () => this.release('中止') }, '中止'));
  }

  // ── 操作 ──

  get isPaused(): boolean { return this.paused; }
  get currentSpeed(): number { return this.speed; }
  applyPace(): void { this.app.map.setPace(this.speed, this.app.settings.reduceMotion); }

  setSpeed(v: 1 | 2 | 4): void {
    if (this.mode !== 'run') return;
    this.speed = v;
    this.paused = false;
    this.applyPace();
    this.hud.drawClock();
  }
  togglePause(): void {
    if (this.mode !== 'run') return;
    this.paused = !this.paused;
    if (this.paused) this.release('一時停止');
    this.hud.drawClock();
  }
  home(): void { this.app.map.focusCountries([this.session.run.nation], true); }
  chronicle(): void { openChronicle(this.app, this.session); }
  showNews(n: NewsItem): void {
    if (n.region) this.app.map.focusRegion(n.region, true);
    else if (n.countries.length) this.app.map.focusCountries(n.countries.slice(0, 3), true);
  }
  startTutorial(): void { this.tutorial.start(this.mode === 'run'); }
  tutorialEvent(e: 'country' | 'card'): void { this.tutorial.on(e); }

  onHover(m: MapHover): void {
    this.cabinet?.hover(m.country);
    if (m.country) this.hover.show(this.session.world, m); else this.hover.hide();
  }
  onClick(m: MapHover): void {
    if (!m.country) return;
    if (this.cabinet?.choosing) { this.cabinet.pick(m.country); return; }
    this.tutorial.on('country');
    this.hover.hide();
    openCountry(this.app, this.session.world, m.country);
  }
  onContext(): void { this.cabinet?.cancel(); }

  onKey(e: KeyboardEvent): boolean {
    if (e.repeat) return e.code === 'Space' || e.key === 'Enter';
    switch (e.code) {
      case 'Space': this.togglePause(); return true;
      case 'Digit1': case 'Numpad1': this.setSpeed(1); return true;
      case 'Digit2': case 'Numpad2': this.setSpeed(2); return true;
      case 'Digit3': case 'Numpad3': this.setSpeed(4); return true;
      case 'KeyL': this.chronicle(); return true;
      case 'KeyH': this.home(); return true;
      case 'Escape':
        if (!this.cabinet?.cancel()) this.app.openMenu();
        return true;
    }
    return this.cabinet?.key(e.code) ?? false;
  }
}
