import type { CardId, CardsApi, CountryId, GameData, PlayableId, RunResult, Session, SimApi } from '../types.ts';
import type { ChartsApi, CreateMapView, MapHover, MapView } from './mapApi.ts';
import { fill, h } from './dom.ts';
import { runErrorPanel } from './failure.ts';
import { Names } from './format.ts';
import { GameScreen } from './game.ts';
import { loadSettings, saveSettings, type Settings } from './settings.ts';
import { Sound } from './sound.ts';
import { titleScreen } from './title.ts';
import { nationScreen } from './nation.ts';
import { briefingScreen } from './briefing.ts';
import { endingScreen } from './ending.ts';
import { menuOverlay } from './menu.ts';

export interface Modules {
  data: GameData;
  sim: SimApi;
  cards: CardsApi;
  createMapView: CreateMapView;
  charts: ChartsApi;
  /** その札を使うと始まる戦争の種類（効果型から） */
  warKind(id: CardId): 'declareWar' | 'joinWar' | null;
}

export interface Screen {
  name: 'title' | 'nation' | 'briefing' | 'game' | 'ending';
  el: HTMLElement;
  onHover?(m: MapHover): void;
  onClick?(m: MapHover): void;
  onContext?(): void;
  /** 使ったら true */
  onKey?(e: KeyboardEvent): boolean;
  /** 毎フレーム */
  tick?(now: number): void;
  /** 止まっていた時。貯まった時間を捨てる */
  resync?(): void;
  destroy?(): void;
}

interface Overlay { el: HTMLElement; closable: boolean; onClose?: () => void }

/** 画面の切り替え・重ねた画面・キー・異常時。ゲームの進行は GameScreen が受け持つ */
export class App {
  readonly data: GameData;
  readonly sim: SimApi;
  readonly cards: CardsApi;
  readonly charts: ChartsApi;
  readonly warKind: Modules['warKind'];
  readonly names: Names;
  readonly settings: Settings;
  readonly sound: Sound;
  readonly map: MapView;
  session: Session | null = null;
  /** 今の周回の結果（得点を数えた後）。観戦の後の結末でも同じものを見せる */
  result: RunResult | null = null;

  private readonly root: HTMLElement;
  private readonly host = h('div.map-host');
  private readonly layer = h('div.layer');
  private readonly over = h('div.overlays');
  private readonly toasts = h('div.toasts', { 'aria-live': 'polite' });
  private screen: Screen | null = null;
  private overlays: Overlay[] = [];
  private failed = false;
  private warnedSave = false;

  constructor(root: HTMLElement, m: Modules) {
    this.root = root;
    this.data = m.data;
    this.sim = m.sim;
    this.cards = m.cards;
    this.charts = m.charts;
    this.warKind = m.warKind;
    this.names = new Names(m.data);
    this.settings = loadSettings();
    this.sound = new Sound(this.settings);
    fill(root, this.host, this.layer, this.over, this.toasts);
    root.dataset.screen = 'title';
    this.map = m.createMapView({
      host: this.host,
      data: m.data,
      onHover: (x) => {
        // 画面の札は窓の座標で置く
        const b = this.host.getBoundingClientRect();
        this.screen?.onHover?.({ ...x, x: x.x + b.left, y: x.y + b.top });
      },
      onClick: (x) => { if (!this.blocked()) this.screen?.onClick?.(x); },
      onContextMenu: () => { if (!this.blocked()) this.screen?.onContext?.(); },
    });
    this.applySettings();
    this.toTitle();
    this.bindWindow();
    if (innerWidth < 1280 || innerHeight < 720) this.toast('1280×720 以上の画面で快適に遊べます');
    requestAnimationFrame(this.frame);
  }

  // ── 画面 ──

  toTitle(): void {
    this.session = null;
    this.result = null;
    this.show(() => titleScreen(this));
  }
  toNation(nation?: PlayableId, seed?: string): void { this.show(() => nationScreen(this, nation, seed)); }
  start(nation: PlayableId, difficulty: Session['world']['difficulty'], seed: string): void {
    this.result = null;
    const s = this.session = this.cards.newSession({ seed, nation, difficulty });
    this.show(() => briefingScreen(this, s));
  }
  toGame(): void {
    const s = this.session;
    if (s) this.show(() => new GameScreen(this, s));
  }

  /** 保存した閣議から。成功したら true */
  resume(): boolean {
    const { session } = this.cards.load();
    if (!session) return false;
    this.session = session;
    this.result = null;
    this.toGame();
    return true;
  }

  /** 周回を締めて結末へ。観戦の後は最初の結果のまま */
  finish(): void {
    const s = this.session;
    if (!s) return;
    if (!this.result) {
      this.result = this.cards.finish(s);
      this.cards.clearSave();
    }
    const r = this.result;
    this.show(() => endingScreen(this, s, r));
  }

  observe(): void {
    if (!this.session) return;
    this.cards.startObserving(this.session);
    this.toGame();
  }

  /** 前の画面を片づけてから次を作る（どちらも同じ地図を使うため） */
  private show(make: () => Screen): void {
    this.closeAll();
    this.toasts.replaceChildren();
    this.screen?.destroy?.();
    this.screen = null;
    const s = make();
    this.screen = s;
    this.root.dataset.screen = s.name;
    fill(this.layer, s.el);
  }
  /** 地図の置き場所（CSS）は画面の名前で決まる。寸法を使う前に呼ぶ */
  place(name: Screen['name']): void { this.root.dataset.screen = name; }

  // ── 重ねた画面 ──

  /** 開いている間、時計は止まる */
  open(title: string, body: HTMLElement, o: { wide?: boolean; closable?: boolean } = {}): () => void {
    const closable = o.closable !== false;
    const close = (): void => this.close(item);
    const el = h('div.veil', null,
      h('section.sheet', { cls: o.wide ? 'wide' : '', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
        h('header.sheet-head', null, h('h2', null, title),
          closable && h('button.btn', { onclick: close }, '閉じる')),
        h('div.sheet-body', null, body)));
    if (closable) el.addEventListener('pointerdown', (e) => { if (e.target === el) close(); });
    const back = document.activeElement as HTMLElement | null;
    const item: Overlay = { el, closable, onClose: () => { if (back?.isConnected) back.focus({ preventScroll: true }); } };
    this.overlays.push(item);
    this.over.append(el);
    (el.querySelector<HTMLElement>('[data-focus]') ?? el.querySelector<HTMLElement>('button'))?.focus({ preventScroll: true });
    return close;
  }
  private close(item: Overlay): void {
    const i = this.overlays.indexOf(item);
    if (i < 0) return;
    this.overlays.splice(i, 1);
    item.el.remove();
    item.onClose?.();
    this.screen?.resync?.();
  }
  closeAll(): void { for (const o of [...this.overlays].reverse()) this.close(o); }
  blocked(): boolean { return this.overlays.length > 0 || this.failed; }

  confirm(title: string, text: string, yes: string, onYes: () => void): void {
    const close = this.open(title, h('div', null,
      h('p', null, text),
      h('div.row.end', null,
        h('button.btn', { onclick: () => close() }, 'やめる'),
        h('button.btn.primary', { 'data-focus': '1', onclick: () => { close(); onYes(); } }, yes))));
  }

  toast(text: string, tone: 'info' | 'good' | 'bad' = 'info'): void {
    const el = h('div.toast', { cls: tone }, text);
    this.toasts.append(el);
    while (this.toasts.childElementCount > 3) this.toasts.firstElementChild!.remove();
    setTimeout(() => el.remove(), 4200);
  }

  // ── 設定・保存 ──

  applySettings(): void {
    this.sound.apply();
    this.root.classList.toggle('calm', this.settings.reduceMotion);
    if (this.screen instanceof GameScreen) this.screen.applyPace();
    else this.map.setPace(1, this.settings.reduceMotion);
    saveSettings(this.settings);
  }

  save(): void {
    if (!this.session || this.session.run.phase === 'observing') return;
    if (!this.cards.save(this.session) && !this.warnedSave) {
      this.warnedSave = true;
      this.toast('自動保存できません。閉じると失われます', 'bad');
    }
  }

  // ── 異常 ──

  /** 進行中の例外。時計を止めて、再開の道を出す */
  fail(e: unknown): void {
    console.error('進行中の例外', e);
    if (this.failed) return;
    this.failed = true;
    let canResume = false;
    try { canResume = this.cards.load().session !== null; } catch { /* 再開できない扱い */ }
    const el = h('div.veil');
    const leave = (go: () => void) => (): void => {
      el.remove();
      this.failed = false;
      try { go(); } catch (x) { this.fail(x); }
    };
    el.append(runErrorPanel(canResume, leave(() => { if (!this.resume()) this.toTitle(); }), leave(() => this.toTitle())));
    this.over.append(el);
  }

  // ── 窓全体の出来事 ──

  private readonly frame = (now: number): void => {
    requestAnimationFrame(this.frame);
    if (this.blocked()) { this.screen?.resync?.(); return; }
    try { this.screen?.tick?.(now); } catch (e) { this.fail(e); }
  };

  private bindWindow(): void {
    // 押した時の例外もここに届く。ResizeObserver の通知など、例外を伴わないものは無視する
    addEventListener('error', (e) => { if (e.error) this.fail(e.error); });
    addEventListener('unhandledrejection', (e) => this.fail(e.reason));
    document.addEventListener('visibilitychange', () => this.screen?.resync?.());
    addEventListener('pointerdown', () => this.sound.unlock(), true);
    addEventListener('keydown', () => this.sound.unlock(), true);
    // マウスで押したボタンに焦点を残さない（Space が一時停止として効くように）
    addEventListener('click', (e) => {
      if (e.detail > 0 && e.target instanceof Element) e.target.closest('button')?.blur();
    }, true);
    addEventListener('keydown', (e) => this.key(e));
  }

  private key(e: KeyboardEvent): void {
    if (e.isComposing || e.ctrlKey || e.metaKey || e.altKey || this.failed) return;
    const t = e.target;
    const top = this.overlays.at(-1);
    if (top) {
      if (e.key === 'Escape' && top.closable) { e.preventDefault(); this.close(top); }
      if (e.key === 'Tab') this.trapTab(e, top.el);
      return;
    }
    if (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement) {
      if (e.key === 'Escape') t.blur();
      return;
    }
    if (t instanceof Element && t.closest('button, summary') && (e.key === ' ' || e.key === 'Enter')) return;
    if (e.code === 'KeyM') {
      if (e.repeat) return;
      this.settings.mute = !this.settings.mute;
      this.applySettings();
      this.toast(this.settings.mute ? '音を消しました' : '音を出します');
      return;
    }
    if (this.screen?.onKey?.(e)) e.preventDefault();
  }

  private trapTab(e: KeyboardEvent, box: HTMLElement): void {
    const f = [...box.querySelectorAll<HTMLElement>('button:not(:disabled), input, select')];
    if (!f.length) return;
    const i = f.indexOf(document.activeElement as HTMLElement);
    if (i < 0 || (e.shiftKey ? i === 0 : i === f.length - 1)) {
      e.preventDefault();
      f[e.shiftKey ? f.length - 1 : 0]!.focus();
    }
  }

  openMenu(): void { menuOverlay(this, this.screen instanceof GameScreen ? this.screen : null); }

  initialControl(): CountryId[] { return this.data.regions.map((r) => r.owner); }
}

export function startApp(root: HTMLElement, m: Modules): App { return new App(root, m); }
