import type { PeaceAnswer, PeaceOffer, World } from '../types.ts';
import type { App } from './app.ts';
import { h } from './dom.ts';
import { CHOICE_LABEL, fmtDate } from './format.ts';

/** 講和の号外。地図の左側に相手国を見せるため、右寄せに置く */
export function peaceExtra(app: App, w: World, o: PeaceOffer, answer: (a: PeaceAnswer) => void): HTMLElement {
  const choice = (a: PeaceAnswer, text: string): HTMLElement =>
    h('button.peace-choice', { cls: a === o.recommended ? 'rec' : '', onclick: () => answer(a) },
      h('b', null, CHOICE_LABEL[a] ?? a), h('span', null, text),
      a === o.recommended && h('small', null, '側近の勧め'));
  const head = o.kind === 'settlement' ? `${app.names.name(o.loser)}、降伏` : `${app.names.name(o.from)}から和平の申し出`;
  return h('section.extra', { role: 'dialog', 'aria-label': head },
    h('header', null, h('b.extra-mark', null, '号外'), h('span', null, fmtDate(w.day))),
    h('h2', null, head),
    h('p', null, o.kind === 'settlement' ? 'この国をどう扱うかを決めてください。地図の国境が、選んだとおりに変わります。' : o.text),
    h('div.peace-choices', { cls: o.kind === 'white' ? 'two' : '' },
      o.kind === 'settlement'
        ? o.options.map((x) => choice(x.choice, x.text))
        : [choice('accept', '勝ち負けなしで戦いを終える。'), choice('refuse', '申し出を退け、戦いを続ける。')]),
    h('footer', null, h('button.btn', { onclick: () => answer(o.recommended) }, `任せる（${CHOICE_LABEL[o.recommended]}）`)));
}
