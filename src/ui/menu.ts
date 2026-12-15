import type { App } from './app.ts';
import type { GameScreen } from './game.ts';
import { dayToDate } from '../types.ts';
import { openChronicle } from './chronicle.ts';
import { h } from './dom.ts';
import type { Settings } from './settings.ts';

export const ERA_NOTE = 'この作品は、戦争と人道に対する罪によって数千万の人が命を落とした時代を、大きく簡略化して扱っています。特定の国や思想をたたえるものではありません。';

export function menuOverlay(app: App, game: GameScreen | null): void {
  const item = (label: string, on: () => void, cls = ''): HTMLElement => h('button.btn.big', { cls, onclick: on }, label);
  const s = game?.session;
  const canEnd = !!s && s.run.phase === 'playing' && (s.run.victoryDay !== null || dayToDate(s.world.day).y >= 1940);
  const close = app.open('メニュー', h('div.menu', null,
    item('ゲームに戻る', () => close(), 'primary'),
    s && item('年表', () => openChronicle(app, s)),
    item('遊び方', () => openHelp(app, game)),
    item('設定', () => openSettings(app)),
    item('この作品について', () => openAbout(app)),
    canEnd && item('ここで終える（結末へ）', () => app.confirm('ここで終えますか', 'この周回を締めくくり、歴史点を数えます。続きは遊べません。', '終える', () => app.finish())),
    s?.run.phase === 'observing' ? item('結末に戻る', () => app.finish())
      : s && item('タイトルへ', () => app.confirm('タイトルへ戻りますか', '「続きから」で、最後に閣議を閉じた時点から再開できます。閣議や講和の最中なら、決めたところまで残ります。', '戻る', () => app.toTitle()))));
}

export function openSettings(app: App): void {
  const s = app.settings;
  const check = (label: string, note: string, key: 'mute' | 'reduceMotion'): HTMLElement =>
    h('label.setting', null,
      h('span', null, label, h('small', null, note)),
      h('input', { type: 'checkbox', checked: s[key], onchange: (e: Event) => { s[key] = (e.target as HTMLInputElement).checked; app.applySettings(); } }));
  const speeds = h('div.row', { role: 'radiogroup', 'aria-label': '始めた時の速さ' });
  const draw = (): void => speeds.replaceChildren(...([1, 2, 4] as Settings['speed'][]).map((v) =>
    h('button.btn', { role: 'radio', 'aria-checked': s.speed === v, onclick: () => { s.speed = v; app.applySettings(); draw(); } }, `${v}x`)));
  draw();
  const volume: HTMLInputElement = h('input', {
    type: 'range', min: '0', max: '100', value: String(Math.round(s.volume * 100)),
    oninput: () => { s.volume = Number(volume.value) / 100; app.applySettings(); },
    onchange: () => app.sound.play('decide'),
  });
  app.open('設定', h('div.settings', null,
    h('label.setting', null, h('span', null, '音量'), volume),
    check('音を消す', 'M キーでも切り替わります', 'mute'),
    check('動きを減らす', '地図の脈動・滲み・点滅を止めます', 'reduceMotion'),
    h('div.setting', null, h('span', null, '始めた時の速さ', h('small', null, '1x で四半期が約 27 秒')), speeds)));
}

export function openHelp(app: App, game: GameScreen | null = null): void {
  const step = (t: string, x: string): HTMLElement => h('li', null, h('b', null, t), h('p', null, x));
  const key = (k: string, x: string): HTMLElement => h('div', null, h('dt', null, k), h('dd', null, x));
  app.open('遊び方', h('div.help', null,
    h('ol.help-steps', null,
      step('四半期に一度、閣議で指示する', '下の札を押し、相手が要る札なら地図か一覧で国を押します。丸印（指導力）の数だけ使えます。何も出さずに「任せて進む」でも構いません。'),
      step('あとは世界を眺める', '軍の動き、上陸、生産、補給は、将軍と役人が引き受けます。赤い矢印は自国の攻勢、青い矢印は敵の攻勢、墨の矢印は他国どうしの戦いです。'),
      step('次の閣議で結果を聞く', '右の報告に、自分の指示が何を起こしたかが 1 行ずつ出ます。'),
      step('首都と本土を失った国は降伏する', '自国が勝ち取った降伏なら、併合・傀儡・寛大な講和から選びます。どの戦争も、長引けば白紙和平で終わります。'),
      step('目標は 3 つ', 'すべて果たせば勝利。果たせなくても、1948 年末まで生き延びれば歴史点が残り、次の周回で新しい札が開きます。')),
    h('h3', null, 'キー'),
    h('dl.keys', null,
      key('Space', '一時停止'), key('1 / 2 / 3', '速さ 1x・2x・4x'), key('Enter', '閣議を終える'), key('Esc', 'やめる・メニュー'),
      key('Q W E R T', '札 1〜5'), key('G', '手札と常備'), key('M', '消音'), key('L', '年表'), key('H', '自国へ移動')),
    game && game.session.run.phase === 'playing' && h('div.row.end', null,
      h('button.btn', { onclick: () => { app.closeAll(); game.startTutorial(); } }, '最初の案内をもう一度見る'))), { wide: true });
}

export function openAbout(app: App): void {
  app.open('この作品について', h('div.about', null,
    h('p', null, ERA_NOTE),
    h('p', null, '国の数・国境・軍備・出来事は、遊びやすさのために大きく簡略化し、年や結果も周回ごとに変わります。史実の記録ではありません。記章や、実在の人物の肖像は使っていません。'),
    h('p', null, '占領や戦闘の裏には、ここに数字として現れない人びとの暮らしと死があります。'),
    h('p.small.mute', null, '地図は Natural Earth（パブリックドメイン）の国境をもとに作りました。この作品は外部と通信せず、記録はこのブラウザの中だけに残ります。')));
}
