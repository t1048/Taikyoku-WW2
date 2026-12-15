import type { GameScreen } from './game.ts';
import { fill, h } from './dom.ts';

const STEPS: { title: string; text: string }[] = [
  { title: 'ここが世界', text: '国に触れると、様子が分かります。押すと、くわしく見られます。' },
  { title: '札で指示する', text: '下の札を選び、相手の国を押すと指示になります。右下の丸印の数だけ使えます。' },
  { title: '任せてもよい', text: '右下のボタンで進みます。何も出さなくても、将軍と役人が引き受けます。' },
  { title: 'あとは眺めよう', text: '下に世界の見出しが流れます。次の閣議で、指示の結果を報告します。' },
];

/** 初回の案内。操作は止めない。該当の操作か「次へ」で進む。指している場所の縁取りは CSS（.game[data-tut]） */
export class Tutorial {
  readonly el = h('aside.tutorial', { hidden: true, 'aria-label': '案内' });
  private step = -1;
  private timer = 0;
  private readonly g: GameScreen;
  constructor(g: GameScreen) { this.g = g; }

  /** 時計が動いている時は、最後の歩だけ */
  start(running: boolean): void { this.go(running ? 3 : 0); }

  on(e: 'cabinet' | 'run' | 'country' | 'card'): void {
    if (this.step < 0) return;
    if (e === 'run') this.go(3);
    else if (e === 'cabinet' && this.step === 3) this.end();
    else if (e === 'country' && this.step === 0) this.go(1);
    else if (e === 'card' && this.step <= 1) this.go(2);
  }

  /** 画面を離れる時。見終えた扱いにはしない */
  stop(): void { clearTimeout(this.timer); }

  private go(i: number): void {
    this.step = i;
    const s = STEPS[i]!;
    const last = i === STEPS.length - 1;
    clearTimeout(this.timer);
    // 最後の歩は、眺める邪魔にならないよう自分で消える
    if (last) this.timer = setTimeout(() => this.end(), 14000);
    this.el.hidden = false;
    this.g.el.dataset.tut = String(i + 1);
    fill(this.el,
      h('header', null, h('b', null, s.title), h('small', null, `${i + 1} / ${STEPS.length}`)),
      h('p', null, s.text),
      h('div.row.end', null,
        !last && h('button.link', { onclick: () => this.end() }, 'もう出さない'),
        i < 2 && h('button.btn', { onclick: () => this.go(i + 1) }, '次へ'),
        last && h('button.btn', { onclick: () => this.end() }, '分かった')));
  }

  private end(): void {
    clearTimeout(this.timer);
    if (this.step < 0) return;
    this.step = -1;
    this.el.hidden = true;
    delete this.g.el.dataset.tut;
    const { app } = this.g;
    if (!app.settings.tutorialSeen) { app.settings.tutorialSeen = true; app.applySettings(); }
  }
}
