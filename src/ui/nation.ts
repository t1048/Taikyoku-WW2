import type { DifficultyId, PlayableId } from '../types.ts';
import type { App, Screen } from './app.ts';
import { fill, h } from './dom.ts';
import { KIND_COLOR } from './format.ts';

const SEED_CHARS = 'abcdefghijkmnpqrstuvwxyz23456789';
function randomSeed(): string {
  return [...crypto.getRandomValues(new Uint8Array(8))].map((b) => SEED_CHARS[b % SEED_CHARS.length]).join('');
}

export function nationScreen(app: App, first: PlayableId = 'JPN', seed0 = ''): Screen {
  const { cards, map, data } = app;
  app.place('nation');
  const ids = data.countries.filter((c) => c.major).map((c) => c.id as PlayableId);
  const profile = cards.loadProfile();
  let nation = first;
  let difficulty: DifficultyId = 'normal';
  let seed = seed0;
  let detailOpen = false;

  map.setInteractive(true);
  map.setPlayer(null);
  map.setTargets(null, '');
  map.showControl(app.initialControl());
  map.setInsets({ top: 0, right: 0, bottom: 0, left: 0 });

  const about = h('div.nation-about');
  const list = h('div.nation-list', { role: 'radiogroup', 'aria-label': '国' });
  const options = h('div.nation-options');
  const startBtn = h('button.btn.primary.big', { onclick: () => begin() });

  function begin(): void {
    const go = (): void => app.start(nation, difficulty, seed.trim().slice(0, 16) || randomSeed());
    const { session } = cards.load();
    if (session) app.confirm('新しく始めますか', `${app.names.name(session.run.nation)}の途中の記録は、最初の閣議で上書きされます。`, '新しく始める', go);
    else go();
  }

  function pick(id: PlayableId): void {
    if (id !== nation) app.sound.play('card');
    nation = id;
    render();
  }

  function renderOptions(): void {
    const seedIn: HTMLInputElement = h('input.seed', { id: 'seed', maxLength: 16, value: seed, placeholder: '自動', autocomplete: 'off', spellcheck: false, oninput: () => { seed = seedIn.value; } });
    fill(options,
      h('div.diffs', { role: 'radiogroup', 'aria-label': '難易度' }, cards.difficulties.map((d) => {
        const lock = cards.unlocks.find((u) => u.difficulty === d.id);
        const locked = !!lock && profile.points < lock.points;
        return h('button.diff', {
          role: 'radio', 'aria-checked': d.id === difficulty, disabled: locked,
          onclick: () => { difficulty = d.id; renderOptions(); },
        }, h('b', null, d.name), h('small', null, locked ? `歴史点 ${lock.points} で解放（いま ${profile.points}）` : d.text));
      })),
      h('div.seed-row', null, h('label', { for: 'seed' }, '世界の種（seed）'), seedIn,
        h('button.btn', { onclick: () => { seed = randomSeed(); seedIn.value = seed; } }, '引き直す')));
  }

  function render(): void {
    const n = cards.nations[nation];
    fill(list, ids.map((id) => {
      const d = cards.nations[id];
      return h('button.nation-row', { role: 'radio', 'aria-checked': id === nation, onclick: () => pick(id) },
        h('i.swatch', { style: `background:${app.names.color(id)}` }),
        h('b', null, app.names.name(id)),
        h('span', null, d.tagline),
        h('small', { title: '難しさ' }, '難 ' + '●'.repeat(d.difficultyStars) + '○'.repeat(3 - d.difficultyStars)));
    }));
    const counts = new Map<string, number>();
    for (const c of n.deck) counts.set(c, (counts.get(c) ?? 0) + 1);
    const det: HTMLDetailsElement = h('details.more', { open: detailOpen, ontoggle: () => { detailOpen = det.open; } },
      h('summary', null, 'くわしく（特性と最初の札）'),
      n.traits.map((t) => h('p', null, h('b', null, t.name), '　' + t.text)),
      h('ul.deck-list', null, [...counts].map(([id, k]) => {
        const t = cards.cardText(id, false);
        return h('li', { title: t.lines.join('\n') }, h('i.swatch', { style: `background:${KIND_COLOR[t.kind]}` }), t.name + (k > 1 ? ` ×${k}` : ''));
      })));
    fill(about,
      h('div.nation-head', null, h('h2', null, app.names.name(nation)), h('span', null, n.tagline)),
      h('p', null, n.intro),
      h('h3', null, '目標（3 つすべてで勝利）'),
      h('ol.goals', null, n.goals.map((g) => h('li', null, g.text))),
      det);
    about.scrollTop = 0;
    startBtn.textContent = `${app.names.name(nation)}を率いる`;
    map.highlight(nation);
  }

  renderOptions();
  render();
  map.focusCountries([], false);

  const more: HTMLDetailsElement = h('details.more', { open: seed0 !== '', ontoggle: () => { if (more.open) more.scrollIntoView({ block: 'nearest' }); } },
    h('summary', null, '設定を変える（難易度・seed）'), options);
  const el = h('div.nation-screen', null,
    h('div.nation-left', null, about),
    h('div.nation-right', null,
      h('header', null, h('h1', null, 'どの国を率いるか'), h('button.btn', { onclick: () => app.toTitle() }, '戻る')),
      h('div.nation-scroll', null, list, more),
      startBtn));

  return {
    name: 'nation', el,
    onClick: (m) => { if (m.country && (ids as string[]).includes(m.country)) pick(m.country as PlayableId); },
    onKey: (e) => {
      if (e.key === 'Escape') { app.toTitle(); return true; }
      if (e.key === 'Enter') { begin(); return true; }
      return false;
    },
    destroy: () => map.highlight(null),
  };
}
