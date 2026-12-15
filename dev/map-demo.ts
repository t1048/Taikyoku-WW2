/** 地図と図表を単独で見るための開発用の画面。本番のビルドには入らない。npm run dev → /dev/map-demo.html */
import { gameData } from '../src/data/index.ts';
import type { CountryId, FrontView, MapFx, RegionId, StatPoint, World } from '../src/types.ts';
import { charts } from '../src/ui/charts.ts';
import { createMapView } from '../src/ui/map.ts';

const regions = Object.fromEntries(gameData.regions.map((r) => [r.id, { owner: r.owner, controller: r.owner }]));
const countries = Object.fromEntries(gameData.countries.map((c) => [c.id, { capital: c.capital, overlord: c.overlord }]));
const world = { regions, countries, wars: [], factions: [] } as unknown as World;
const shape = new Map(gameData.shapes.regions.map((s) => [s.id, s]));

const take = (by: CountryId, ids: RegionId[]): void => { for (const id of ids) world.regions[id]!.controller = by; };
const war = (attackers: CountryId[], defenders: CountryId[]): void => { world.wars.push({ attackers, defenders } as World['wars'][number]); };
const hostile = (a: CountryId, b: CountryId): boolean => world.wars.some((w) =>
  (w.attackers.includes(a) && w.defenders.includes(b)) || (w.attackers.includes(b) && w.defenders.includes(a)));

let phase = 0.45;
function fronts(): FrontView[] {
  const out: FrontView[] = [];
  for (const [id, s] of shape) for (const to of s.neighbors) {
    const attacker = world.regions[id]!.controller, defender = world.regions[to]!.controller;
    if (!hostile(attacker, defender)) continue;
    const seed = (id.charCodeAt(0) * 7 + to.charCodeAt(1) * 13) % 10;
    out.push({
      from: id, to, attacker, defender, sea: false, intensity: 0.25 + seed / 14, progress: (phase + seed / 10) % 1,
      advancing: ['GER', 'JPN', 'ITA'].includes(attacker) ? seed > 1 : seed > 7,
      byPlayerFocus: attacker === 'GER' && defender === 'SOV' && seed > 5,
    });
  }
  for (const [from, to] of [['london', 'newyork'], ['newyork', 'london'], ['naples', 'tunis']] as const) {
    const attacker = world.regions[from]!.controller, defender = world.regions[to]!.controller;
    if (hostile(attacker, defender)) out.push({ from, to, attacker, defender, sea: true, intensity: 0.7, progress: phase, advancing: true, byPlayerFocus: false });
  }
  return out;
}
const log = document.createElement('div');
const map = createMapView({
  host: document.querySelector('#host')!, data: gameData,
  onHover: (h) => { log.textContent = `${h.region ?? '海'} / ${h.country ?? '-'}`; },
  onClick: (h) => { log.textContent = `押した: ${h.region ?? '海'} / ${h.country ?? '-'}`; },
  onContextMenu: () => { log.textContent = '右クリック'; },
});
const sync = (): void => map.update(world, fronts());

const scenes: Record<string, () => void> = {
  平時: () => { map.setPlayer('GER'); sync(); },
  大戦: () => {
    war(['GER', 'ITA', 'HUN', 'ROM'], ['GBR', 'FRA', 'SOV', 'POL', 'USA']);
    war(['JPN', 'MAN'], ['CHN', 'USA', 'GBR']);
    world.factions = [{ id: 'axis', name: '枢軸', leader: 'GER', members: ['GER', 'ITA', 'HUN', 'ROM'] }];
    take('GER', ['warsaw', 'krakow', 'danzig', 'brest', 'lwow', 'minsk', 'paris']);
    take('JPN', ['beiping', 'qingdao', 'nanjing']);
    sync();
  },
  占領: () => {
    const fx: MapFx[] = [{ fx: 'capture', region: 'kiev', from: 'SOV', by: 'GER' }, { fx: 'capture', region: 'lyon', from: 'FRA', by: 'GER' }, { fx: 'capture', region: 'wuhan', from: 'CHN', by: 'JPN' }];
    take('GER', ['kiev', 'lyon']);
    take('JPN', ['wuhan']);
    sync();
    map.playFx(fx);
  },
  首都陥落: () => map.playFx([{ fx: 'capitalFall', region: 'paris', from: 'FRA', by: 'GER' }]),
  上陸: () => map.playFx([{ fx: 'landing', from: 'naples', to: 'athens', by: 'ITA' }, { fx: 'landing', from: 'newyork', to: 'rabat', by: 'USA' }, { fx: 'landing', from: 'tokyo', to: 'honolulu', by: 'JPN' }]),
  宣戦: () => map.playFx([{ fx: 'war', a: 'GER', b: 'SWE' }, { fx: 'war', a: 'GBR', b: 'USA' }]),
  講和: () => map.playFx([{ fx: 'peace', countries: ['TUR', 'SPA', 'SWE'] }]),
  割譲: () => {
    for (const r of ['paris', 'lyon']) world.regions[r]!.owner = 'GER';
    sync();
    map.playFx([{ fx: 'transfer', regions: ['paris', 'lyon'], to: 'GER' }]);
  },
  対象選び: () => { map.setTargets(['NOR', 'SWE', 'DEN', 'SPA', 'TUR', 'GRE'], '#b02a1e'); map.highlight('SPA'); },
  選び終わり: () => { map.setTargets(null, ''); map.highlight(null); },
  再生: () => map.showControl(gameData.regions.map((r) => world.regions[r.id]!.controller)),
  世界: () => map.focusCountries([], true),
  自国: () => map.focusCountries(['GER'], true),
  東京: () => map.focusRegion('tokyo', true),
  閣議の余白: () => map.setInsets({ top: 72, right: 340, bottom: 200, left: 0 }),
  通常の余白: () => map.setInsets({ top: 44, right: 0, bottom: 0, left: 0 }),
  動きを減らす: () => map.setPace(1, true),
  動きを戻す: () => map.setPace(1, false),
  日が進む: () => { phase = (phase + 0.07) % 1; sync(); },
};
const panel = document.querySelector('#panel')!;
for (const [name, run] of Object.entries(scenes)) {
  const b = document.createElement('button');
  b.textContent = name;
  b.onclick = run;
  panel.append(b);
}
log.style.cssText = 'background:#efe6d0;padding:2px 6px;font:12px sans-serif';
panel.append(log);

const ids: CountryId[] = ['GER', 'SOV', 'USA', 'GBR', 'JPN', 'FRA'];
const stat: StatPoint[] = Array.from({ length: 156 }, (_, i) => ({
  day: Math.round(i * 30.44), tension: 0,
  power: Object.fromEntries(ids.flatMap((id, k) => (id === 'FRA' && i > 54 ? [] : [[id, 60 + k * 9 + i * (0.2 + ((k * 5) % 7) * 0.16) + Math.sin(i / 9 + k) * 12]]))),
}));
const color = (id: CountryId): string => gameData.countries.find((c) => c.id === id)!.color;
const name = (id: CountryId): string => gameData.countries.find((c) => c.id === id)!.name;
document.querySelector('#charts')!.append(
  charts.powerBars(ids.map((id, i) => ({ label: name(id), value: 182 - i * 27.4, color: color(id), self: id === 'GBR' }))),
  charts.powerLines(stat, gameData, ids, { width: 520, height: 260 }),
);
map.setPlayer('GER');
map.setInsets({ top: 44, right: 0, bottom: 0, left: 0 });
sync();
Object.assign(window, { demo: { map, scenes, world, sync } });
