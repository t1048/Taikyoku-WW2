import type { ActionResult, Cabinet, CardInst, CardRef, CardText, CountryId, Prompt, PromptAnswer, ReportLine, TargetPreview } from '../types.ts';
import type { GameScreen } from './game.ts';
import { fill, h, keepParens } from './dom.ts';
import { KIND_COLOR, KIND_LABEL, num, quarterName, quietLine, RULE_LABEL, signed } from './format.ts';
import { goalList } from './hud.ts';

type Tab = 'hand' | 'standing';
type ReformAct = 'add' | 'upgrade' | 'remove' | 'skip';
interface Target { id: CountryId; pre: TargetPreview; far: boolean }
interface Selection { ref: CardRef; text: CardText; war: 'declareWar' | 'joinWar' | null; targets: Target[]; showFar: boolean }

/** 今の軍では届かない相手か（B の見込みの注意。simulation.md の previewTarget） */
const isFar = (p: TargetPreview): boolean => p.warnings.some((x) => x.includes('接する前線がない') || x.includes('制海権がなく'));

const sameRef = (a: CardRef, b: CardRef): boolean =>
  a.from === 'hand' ? b.from === 'hand' && a.uid === b.uid : b.from === 'standing' && a.id === b.id;

/** 閣議の間だけ生きる画面。右列（報告・議題・候補）と下端（札）を描く */
export class CabinetView {
  private readonly g: GameScreen;
  private tab: Tab = 'hand';
  private sel: Selection | null = null;
  private hovered: CountryId | null = null;
  private confirming: CountryId | null = null;
  private reformAct: ReformAct = 'add';
  private reformPick: string | null = null;
  /** 議題の答えの結果 */
  private notes: { ok: boolean; text: string }[] = [];
  private readonly pop = h('div.card-pop', { hidden: true });
  private readonly detail = h('div.target-detail');

  constructor(g: GameScreen) {
    this.g = g;
    this.render();
  }

  get choosing(): boolean { return this.sel !== null; }
  private get cab(): Cabinet { return this.g.session.run.cabinet!; }

  /** 片づけ */
  leave(): void {
    this.g.app.map.setTargets(null, '');
    this.g.side.replaceChildren();
    this.g.bottom.replaceChildren();
    this.g.band.replaceChildren();
  }

  private render(): void {
    if (!this.g.session.run.cabinet) return;
    this.renderBand();
    this.renderSide();
    this.renderBottom();
  }

  // ── 帯 ──

  private renderBand(): void {
    const { g, sel } = this;
    if (sel) {
      fill(g.band, h('b', null, `「${sel.text.name}」を使う国を選ぶ`), h('span', null, '明るい国か、右の一覧を押してください'));
      return;
    }
    if (this.cab.prompts.length) {
      fill(g.band, h('b', null, '先に、右の議題に答えてください'), h('span', null, '答えると、下の札を使えます'));
      return;
    }
    const n = g.session.world.news.at(-1);
    fill(g.band, h('button.band-news', { onclick: () => g.chronicle(), title: '年表を開く' },
      h('small', null, '最新の見出し'), n ? n.headline : quietLine(g.session.world)));
  }

  // ── 右列 ──

  private renderSide(): void {
    if (this.sel) { this.renderTargets(this.sel); return; }
    const p = this.cab.prompts[0];
    if (p) this.renderPrompt(p); else this.renderReport();
  }

  private sideFrame(kicker: string, title: string, body: (HTMLElement | null | false)[], foot?: HTMLElement): void {
    fill(this.g.side,
      h('header', null, h('small', null, kicker), h('h2', null, title)),
      h('div.side-body', null, body),
      foot && h('footer', null, foot));
  }

  private notesBlock(): HTMLElement | null {
    const { names, cards } = this.g.app;
    const rows = [
      ...this.notes.map((n) => h('li', { cls: n.ok ? '' : 'bad' }, n.text)),
      ...this.cab.plays.map((p) => {
        const ok = p.outcomes.length === 0 || p.outcomes.some((o) => o.ok);
        return h('li', { cls: ok ? '' : 'bad' },
          h('b', null, cards.cardText(p.card, p.upgraded).name + (p.target ? ` → ${names.name(p.target)}` : '')),
          p.outcomes.length > 0 && h('span', null, p.outcomes.map((o) => o.text).join('／')));
      }),
    ];
    return rows.length ? h('div.decided', null, h('h3', null, 'この閣議で決めたこと'), h('ul', null, rows)) : null;
  }

  private renderReport(): void {
    const r = this.cab.report;
    const line = (l: ReportLine): HTMLElement => h('li', { cls: l.tone },
      l.region ? h('button.link', { title: '地図で見る', onclick: () => this.g.app.map.focusRegion(l.region!, true) }, l.text) : l.text);
    const goals = h('div', null, h('h3', null, '目標の進み'), goalList(this.g));
    if (!r) {
      this.sideFrame(quarterName(this.cab.day), '最初の閣議', [
        this.notesBlock(),
        h('p', null, '下の札から、国の方針を選んでください。指導力の数だけ使えます。'),
        h('p', null, '迷ったら、何も出さずに「任せて進む」でも大丈夫です。'),
        goals]);
      return;
    }
    const diffs = ([['工業', 'industry'], ['陸', 'army'], ['海', 'navy'], ['空', 'air'], ['士気', 'morale'], ['戦争の疲れ', 'exhaustion']] as const)
      .filter(([, k]) => k !== 'exhaustion' || r.after[k] > 0 || r.before[k] > 0)
      .map(([label, k]) => {
        const d = r.after[k] - r.before[k];
        const tone = signed(d) === '±0' ? '' : (k === 'exhaustion' ? d < 0 : d > 0) ? 'good' : 'bad';
        return h('span', null, h('small', null, label), num(r.after[k]), h('em', { cls: tone }, signed(d)));
      });
    this.sideFrame(quarterName(r.from), '前の四半期の報告', [
      this.notesBlock(),
      h('h3', null, 'あなたの指示の結果'),
      r.mine.length ? h('ul.report', null, r.mine.map(line)) : h('p.mute', null, '前の閣議では、指示を出していません。'),
      r.world.length > 0 && h('h3', null, '世界の出来事'),
      r.world.length > 0 && h('ul.report', null, r.world.map(line)),
      h('h3', null, '国力の変化'),
      h('div.diffs-row', null, diffs),
      goals]);
  }

  private renderPrompt(p: Prompt): void {
    const { app } = this.g;
    const auto = h('button.btn', { onclick: () => this.answer({ p: 'auto' }) }, '任せる');
    const left = this.cab.prompts.length;
    const kicker = (s: string): string => (left > 1 ? `${s}（ほかに議題 ${left - 1} 件）` : s);
    const option = (title: string, lines: string[], on: () => void, rec: boolean): HTMLElement =>
      h('button.choice', { onclick: on }, h('b', null, title, rec && h('small', null, '任せるとこれ')), lines.map((l) => h('span.effect', null, l)));

    if (p.p === 'event') {
      const e = app.cards.eventDef(p.event);
      this.sideFrame(kicker('出来事'), e.title, [
        this.notesBlock(),
        h('p.lede', null, e.body),
        p.target && h('p.small.mute', null, `相手: ${app.names.name(p.target)}`),
        ...e.choices.map((c, i) => option(c.text, app.cards.effectLines(c.effects), () => this.answer({ p: 'event', choice: i }), i === e.defaultChoice)),
      ], auto);
    } else if (p.p === 'doctrine') {
      this.sideFrame(kicker('国是を 1 つ選ぶ'), p.reason, [
        this.notesBlock(),
        h('p.small.mute', null, '国是は、この周回のあいだずっと効きます。'),
        ...p.options.map((id, i) => {
          const d = app.cards.doctrineDef(id);
          return option(d.name, [d.text], () => this.answer({ p: 'doctrine', id }), i === 0);
        }),
      ], auto);
    } else {
      this.renderReform(p, kicker('年次改革'), auto);
    }
  }

  private renderReform(p: Extract<Prompt, { p: 'reform' }>, kicker: string, auto: HTMLElement): void {
    const { cards } = this.g.app;
    const { deck } = this.g.session.run;
    const act = this.reformAct;
    const pick = this.reformPick;
    const bar = h('div.tabs', { role: 'tablist' }, ([['add', '追加'], ['upgrade', '強化'], ['remove', '除去'], ['skip', '見送る']] as const).map(([k, label]) =>
      h('button.tab', { role: 'tab', 'aria-selected': act === k, onclick: () => { this.reformAct = k; this.reformPick = null; this.renderSide(); } }, label)));
    const row = (key: string, t: CardText, lines: string[]): HTMLElement =>
      h('button.pick-row', { 'aria-pressed': pick === key, onclick: () => { this.reformPick = key; this.renderSide(); } },
        h('i.swatch', { style: `background:${KIND_COLOR[t.kind]}` }), h('b', null, t.name), h('small', null, `費用 ${t.cost}`),
        lines.map((l) => h('span.effect', null, l)));
    const key = (c: CardInst): string => String(c.uid);

    let body: HTMLElement[];
    let answer: PromptAnswer | null = null;
    let label: string;
    let hint = '';
    if (act === 'add') {
      hint = '新しい札を 1 枚、山札に加えます。';
      label = 'この札を加える';
      body = p.addOptions.map((id) => { const t = cards.cardText(id, false); return row(id, t, t.lines); });
      if (pick) answer = { p: 'reform', act: 'add', card: pick };
    } else if (act === 'upgrade') {
      hint = '持っている札を 1 枚、強くします。';
      label = 'この札を強くする';
      body = deck.filter((c) => !c.upgraded).map((c) => {
        const now = cards.cardText(c.id, false), up = cards.cardText(c.id, true);
        const changed = up.lines.filter((l) => !now.lines.includes(l)).map((l) => `強化後: ${l}`);
        return row(key(c), now, up.cost !== now.cost ? [`費用 ${now.cost} → ${up.cost}`, ...changed] : changed);
      });
      if (pick) answer = { p: 'reform', act: 'upgrade', uid: Number(pick) };
    } else if (act === 'remove') {
      label = 'この札を除く';
      if (deck.length <= 7) {
        body = [h('p.mute', null, '札が少ないため、これ以上は除けません。')];
      } else {
        hint = '要らない札を除くと、残りの札を引きやすくなります。';
        body = deck.map((c) => { const t = cards.cardText(c.id, c.upgraded); return row(key(c), t, []); });
      }
      if (pick) answer = { p: 'reform', act: 'remove', uid: Number(pick) };
    } else {
      label = '見送る';
      body = [h('p', null, '今年は札を変えずに進みます。')];
      answer = { p: 'reform', act: 'skip' };
    }
    const scroll = this.g.side.querySelector('.side-body')?.scrollTop ?? 0;
    this.sideFrame(kicker, '札を 1 つだけ見直す', [bar, hint ? h('p.small.mute', null, hint) : null, ...body],
      h('div.row', null, auto, h('button.btn.primary.grow', { disabled: !answer, onclick: () => { if (answer) this.answer(answer); } }, label)));
    if (pick) this.g.side.querySelector('.side-body')!.scrollTop = scroll;
  }

  private answer(a: PromptAnswer): void {
    const { g } = this;
    g.app.sound.play('decide');
    const r = g.app.cards.answerPrompt(g.session, a);
    if (r.message) this.notes.push({ ok: r.ok, text: r.message });
    // うまくいかなかった効果は、結びの文とは別に出す
    for (const o of r.outcomes) if (!o.ok) this.notes.push({ ok: false, text: o.text });
    this.reformAct = 'add';
    this.reformPick = null;
    this.after(r);
  }

  /** 操作の後: 地図・見出し・保存・描き直し */
  private after(r: ActionResult): void {
    this.g.absorb(r);
    if (r.ok) this.g.app.save();
    this.g.refresh();
    this.render();
  }

  // ── 対象選び ──

  private choose(ref: CardRef, text: CardText, ids: CountryId[]): void {
    const { app, session } = this.g;
    const order = new Map(app.sim.ranking(session.world).map((x, i) => [x.id, i]));
    const me = session.run.nation;
    // 交戦中 → 仲の悪い国 → そのほか。同じ組の中は国力順
    const group = (id: CountryId): number => app.sim.atWar(session.world, me, id) ? 0 : app.sim.countryView(session.world, id).relation <= -15 ? 1 : 2;
    const rank = new Map(ids.map((id) => [id, group(id) * 100 + (order.get(id) ?? 99)]));
    const targets = [...ids].sort((a, b) => rank.get(a)! - rank.get(b)!)
      .map((id) => { const pre = app.cards.previewPlay(session, ref, id); return { id, pre, far: isFar(pre) }; });
    const near = targets.filter((t) => !t.far).map((t) => t.id);
    const card = ref.from === 'standing' ? ref.id : this.cab.hand.find((c) => c.uid === ref.uid)!.id;
    // 届く国が 1 つもなければ、畳まずに見せる
    this.sel = { ref, text, war: app.warKind(card), targets, showFar: near.length === 0 };
    this.hovered = null;
    this.confirming = null;
    const lit = near.length ? near : ids;
    app.map.setTargets(lit, KIND_COLOR[text.kind]);
    app.map.focusCountries(lit.length <= 12 ? [me, ...lit] : [], true);
    this.render();
  }

  private renderTargets(sel: Selection): void {
    const { names } = this.g.app;
    const near = sel.targets.filter((t) => !t.far), far = sel.targets.filter((t) => t.far);
    const row = ({ id, pre }: Target): HTMLElement => {
      const ratio = pre.lines.find((l) => l.includes('戦力比'));
      return h('button.target-row', {
        'data-id': id,
        onmouseenter: () => this.hover(id), onfocus: () => this.hover(id), onclick: () => this.pick(id),
      }, h('i.swatch', { style: `background:${names.color(id)}` }), h('b', null, names.name(id)),
      ratio && h('small', null, ratio),
      pre.chance !== null && h('em', null, `成功 ${Math.round(pre.chance)}%`),
      pre.warnings.length > 0 && h('i.warn', { title: pre.warnings.join('\n') }, '注意'));
    };
    const fold: HTMLDetailsElement | false = far.length > 0 && h('details.far', { open: sel.showFar, ontoggle: () => this.toggleFar(fold && fold.open) },
      h('summary', null, `軍が届かない国（${far.length}）`), far.map(row));
    fill(this.g.side,
      h('div.target-top', null,
        h('header', null, h('small', null, `相手: ${RULE_LABEL[sel.text.target]}`),
          h('h2', null, far.length && near.length ? `軍が届く国 ${near.length} か国` : `候補 ${sel.targets.length} か国`)),
        h('div.target-list', null, near.map(row), fold)),
      this.detail);
    this.renderDetail();
  }

  /** 届かない国の一覧を開いている間は、地図でも明るくする */
  private toggleFar(open: boolean): void {
    const { sel } = this;
    if (!sel || sel.showFar === open) return;
    sel.showFar = open;
    const { map } = this.g.app;
    const ids = sel.targets.filter((t) => open || !t.far).map((t) => t.id);
    map.setTargets(ids.length ? ids : sel.targets.map((t) => t.id), KIND_COLOR[sel.text.kind]);
    if (open) map.focusCountries([], true);
  }

  private renderDetail(): void {
    const { sel } = this;
    if (!sel) return;
    const { names } = this.g.app;
    const shown = this.confirming ?? this.hovered;
    const t = sel.targets.find((x) => x.id === shown);
    for (const el of this.g.side.querySelectorAll<HTMLElement>('.target-row')) el.classList.toggle('on', el.dataset.id === shown);
    this.detail.classList.toggle('confirm', this.confirming !== null);
    if (!t) {
      fill(this.detail, h('p.mute', null, '国に触れると、ここに見込みが出ます。'));
      return;
    }
    const joining = sel.war === 'joinWar';
    const asking = this.confirming !== null;
    fill(this.detail,
      h('div.detail-head', null,
        h('b', null, names.name(t.id) + (!asking ? '' : joining ? 'の側で参戦します' : 'に宣戦布告します')),
        t.pre.chance !== null && h('em', null, `成功 ${Math.round(t.pre.chance)}%`)),
      h('div.detail-body', null,
        t.pre.warnings.map((x) => h('p.warning', null, x)),
        t.pre.lines.map((x) => h('p', null, x)),
        t.pre.lines.length + t.pre.warnings.length === 0 && sel.text.lines.map((x) => h('p', null, x))),
      h('div.row.foot', null, asking
        ? [h('button.btn', { onclick: () => this.cancel() }, '選び直す'),
          h('button.btn.primary.grow', { onclick: () => this.commit(t.id) }, joining ? '参戦する' : '宣戦布告する')]
        : h('small.mute', null, this.startsWar(sel, t.id) ? '押すと、確認に進みます' : '押すと決まります')));
  }

  /** 地図か一覧で触れた */
  hover(id: CountryId | null): void {
    if (!this.sel || this.confirming || id === null || id === this.hovered) return;
    if (!this.sel.targets.some((t) => t.id === id)) return;
    this.hovered = id;
    this.g.app.map.highlight(id);
    this.renderDetail();
  }

  /** 地図か一覧で押した */
  pick(id: CountryId): void {
    const { sel } = this;
    if (!sel || this.confirming === id) return;
    if (!sel.targets.some((t) => t.id === id)) {
      this.g.app.toast(`${this.g.app.names.name(id)}には使えません（相手: ${RULE_LABEL[sel.text.target]}）`);
      return;
    }
    if (!this.startsWar(sel, id)) { this.commit(id); return; }
    this.hovered = id;
    this.confirming = id;
    this.g.app.sound.play('alarm');
    this.g.app.map.highlight(id);
    this.renderDetail();
    this.g.side.querySelector(`[data-id="${id}"]`)?.scrollIntoView({ block: 'nearest' });
  }

  /** この札をこの国に使うと、新しい戦争に入るか */
  private startsWar(sel: Selection, id: CountryId): boolean {
    const { world, run } = this.g.session;
    return sel.war !== null && !this.g.app.sim.atWar(world, run.nation, id);
  }

  private commit(id: CountryId): void {
    const ref = this.sel?.ref;
    if (!ref) return;
    this.clearSel();
    this.play(ref, id);
  }

  private clearSel(): void {
    this.sel = null;
    this.hovered = null;
    this.confirming = null;
    this.g.app.map.setTargets(null, '');
    this.g.app.map.highlight(null);
  }

  /** 1 段戻る。戻るものがなければ false */
  cancel(): boolean {
    if (!this.sel) return false;
    if (this.confirming) { this.confirming = null; this.renderDetail(); return true; }
    this.leaveSel();
    return true;
  }

  /** 対象選びをやめて、自国の周りへ戻る */
  private leaveSel(): void {
    this.clearSel();
    this.g.home();
    this.render();
  }

  // ── 下端 ──

  private items(tab: Tab): { ref: CardRef; text: CardText }[] {
    const { cards } = this.g.app;
    return tab === 'hand'
      ? this.cab.hand.map((c) => ({ ref: { from: 'hand', uid: c.uid }, text: cards.cardText(c.id, c.upgraded) }))
      : cards.standing.map((id) => ({ ref: { from: 'standing', id }, text: cards.cardText(id, false) }));
  }

  private renderBottom(): void {
    const { g } = this;
    const { cards } = g.app;
    this.pop.hidden = true;
    const playable = (t: Tab): boolean => this.items(t).some((x) => cards.canPlay(g.session, x.ref).ok);
    const mark = this.tab === 'hand' && this.cab.prompts.length === 0 && !playable('hand') && playable('standing');
    const tab = (t: Tab, label: string, sub: string, cls = ''): HTMLElement =>
      h('button.side-tab', { role: 'tab', 'aria-selected': this.tab === t, cls, onclick: () => this.setTab(t) }, h('b', null, label), h('small', null, sub));
    const items = this.items(this.tab);
    const width = Math.min(168, Math.max(120, Math.floor((888 - 8 * (items.length - 1)) / Math.max(1, items.length))));
    const lead = this.cab.leadership, max = Math.max(this.cab.leadershipMax, lead);
    fill(g.bottom,
      h('div.side-tabs', { role: 'tablist' }, tab('hand', '手札', `${this.cab.hand.length} 枚`), tab('standing', '常備', 'いつでも使える', mark ? 'mark' : '')),
      h('div.cards', { cls: `${items.length > 5 ? 'slim' : ''} ${items.length > 7 ? 'scroll' : ''}`, style: `--w:${width}px` },
        items.length === 0 && h('p.mute.no-cards', null, '手札を使い切りました。指導力が残っていれば「常備」の札を使えます。'),
        items.map((x, i) => this.cardEl(x.ref, x.text, i))),
      h('div.end-box', null,
        h('div.lead', { title: '指導力。札の左上の数字だけ減ります' }, h('small', null, '指導力'),
          h('span.dots', null, Array.from({ length: max }, (_, i) => h('i', { cls: i < lead ? 'on' : '' }))), h('b', null, `${lead} / ${max}`)),
        this.sel
          ? h('button.btn.big.end-btn', { onclick: () => this.leaveSel() }, 'やめる')
          : [
            h('button.btn.big.end-btn', { cls: this.cab.prompts.length ? '' : 'primary', onclick: () => g.endCabinet(false) }, this.cab.plays.length ? '閣議を終える' : '任せて進む'),
            h('button.btn', { title: '1 年のあいだ、または自国に大きな出来事があるまで、閣議を自動で進めます', onclick: () => g.endCabinet(true) }, '次の大事件まで任せる'),
          ]),
      this.pop);
    // 入りきらない札は下端をぼかす（触れると全文が出る）
    for (const x of g.bottom.querySelectorAll('.card-lines')) x.classList.toggle('cut', x.scrollHeight > x.clientHeight + 2);
  }

  private cardEl(ref: CardRef, t: CardText, index: number): HTMLElement {
    const can = this.g.app.cards.canPlay(this.g.session, ref);
    const on = this.sel !== null && sameRef(this.sel.ref, ref);
    const show = (): void => this.showPop(el, t, can.ok ? '' : can.reason);
    const hide = (): void => { this.pop.hidden = true; };
    const el: HTMLButtonElement = h('button.card', {
      cls: [can.ok ? '' : 'off', on ? 'on' : '', this.sel && !on ? 'dim' : ''].filter(Boolean).join(' '),
      'aria-disabled': !can.ok,
      style: `--kind:${KIND_COLOR[t.kind]}`,
      onclick: () => this.pressCard(ref, t),
      onmouseenter: show, onmouseleave: hide, onfocus: show, onblur: hide,
    },
    h('span.card-band', null, KIND_LABEL[t.kind], h('kbd', null, 'QWERT'[index] ?? '')),
    h('span.card-cost', { title: '費用（指導力）' }, String(t.cost)),
    h('b.card-name', null, t.name),
    h('span.card-lines', null, t.lines.map((l) => h('span', null, keepParens(l)))),
    h('span.card-foot', null, t.target === 'none' ? '押すとすぐ使う' : `相手: ${RULE_LABEL[t.target]}`));
    return el;
  }

  /** 札の上に出す全文。使えない札は理由を先に */
  private showPop(card: HTMLElement, t: CardText, why: string): void {
    if (this.sel) return;
    fill(this.pop,
      why && h('p.warning', null, `いまは使えません: ${why}`),
      h('b', null, t.name),
      t.lines.map((l) => h('p', null, l)),
      t.target !== 'none' && h('p.small', null, `相手: ${RULE_LABEL[t.target]}`),
      t.exhaust && h('p.small', null, '使うと、この周回の山札から消えます'),
      t.flavor && h('p.flavor', null, t.flavor));
    this.pop.hidden = false;
    const c = card.getBoundingClientRect();
    const b = this.g.bottom.getBoundingClientRect();
    this.pop.style.left = `${Math.max(8, Math.min(c.left - b.left + c.width / 2 - 140, b.width - 288))}px`;
  }

  private pressCard(ref: CardRef, t: CardText): void {
    const { app, session } = this.g;
    if (this.sel && sameRef(this.sel.ref, ref)) { this.leaveSel(); return; }
    const can = app.cards.canPlay(session, ref);
    if (!can.ok) { app.toast(`「${t.name}」: ${can.reason}`); return; }
    app.sound.play('card');
    if (this.sel) this.clearSel();
    if (t.target === 'none') this.play(ref, null);
    else this.choose(ref, t, can.targets);
  }

  private play(ref: CardRef, target: CountryId | null): void {
    const { app, session } = this.g;
    const r = app.cards.playCard(session, ref, target);
    app.sound.play('decide');
    if (r.ok) this.g.tutorialEvent('card'); else app.toast(r.message, 'bad');
    // 候補を見るために引いた地図を、効いた所へ戻す
    if (target) app.map.focusCountries([session.run.nation, target], true);
    this.after(r);
  }

  private setTab(t: Tab): void {
    if (this.tab === t) return;
    this.tab = t;
    this.g.app.sound.play('card');
    if (this.sel) { this.clearSel(); this.render(); } else this.renderBottom();
  }

  key(code: string): boolean {
    const i = ['KeyQ', 'KeyW', 'KeyE', 'KeyR', 'KeyT'].indexOf(code);
    if (i >= 0) {
      const x = this.items(this.tab)[i];
      if (x) this.pressCard(x.ref, x.text);
      return true;
    }
    if (code === 'KeyG') { this.setTab(this.tab === 'hand' ? 'standing' : 'hand'); return true; }
    if (code === 'Enter' || code === 'NumpadEnter') {
      if (!this.sel && this.cab.prompts.length === 0) this.g.endCabinet(false);
      return true;
    }
    return false;
  }
}
