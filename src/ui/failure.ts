import { fill, h } from './dom.ts';

/** 起動できなかった時の紙面 */
export function showBootError(root: HTMLElement, e: unknown): void {
  console.error('起動に失敗しました', e);
  const why = (e instanceof Error ? e.message : String(e)).slice(0, 160);
  fill(root, h('div.failure', { role: 'alert' },
    h('h1', null, '地図を広げられませんでした'),
    h('p', null, '読み込み直しても直らないときは、別のブラウザでお試しください。'),
    h('p.small.mute', null, '原因: ' + why),
    h('div.row', null, h('button.btn.primary', { onclick: () => location.reload() }, '読み込み直す'))));
}

/** 進行中の例外 */
export function runErrorPanel(canResume: boolean, onResume: () => void, onTitle: () => void): HTMLElement {
  return h('div.failure', { role: 'alertdialog' },
    h('h1', null, '記録に乱れがありました'),
    h('p', null, canResume ? '最後に閣議を閉じた時点から再開できます。' : '再開できる記録が見つかりませんでした。'),
    h('div.row', null,
      canResume && h('button.btn.primary', { onclick: onResume }, '再開する'),
      h('button.btn', { onclick: onTitle }, 'タイトルへ')));
}
