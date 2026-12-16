// 開始時の世界（§12）と歴史のゆらぎ（§11）。
import type { Cause, CountryId, CountryState, FluctuationDef, FluctuationId, ModKey, NewWorldOptions, Passive, RegionState, SeaZoneId, World } from '../types.ts';
import { dateToDay, hashSeed, nextRandom } from '../types.ts';
import { K } from './constants.ts';
import type { Static } from './core.ts';
import { ZONES } from './core.ts';

export const FLUCTUATIONS: FluctuationDef[] = [
  { id: 'fl_appease', name: '長引く宥和', text: '英仏は約束を守りたがらない' },
  { id: 'fl_firm', name: '毅然たる西側', text: '英仏は早くから身構えている' },
  { id: 'fl_hawk_ger', name: '急ぐベルリン', text: 'ドイツの動きが早い' },
  { id: 'fl_calm_ger', name: 'ためらうベルリン', text: 'ドイツは慎重だ' },
  { id: 'fl_red_bear', name: '目覚めた熊', text: 'ソ連が西をうかがう' },
  { id: 'fl_north', name: '北進論', text: '日本の目は北に向く' },
  { id: 'fl_china', name: '団結した中国', text: '中国の抵抗が固い' },
  { id: 'fl_us_early', name: '早い目覚め', text: '米国が欧州に関心を寄せる' },
  { id: 'fl_us_late', name: '孤立主義', text: '米国は海の向こうに関わらない' },
  { id: 'fl_ita_out', name: '我が道をゆくローマ', text: 'イタリアは独と組まない' },
  { id: 'fl_slump', name: '二番底の不況', text: '世界の工業が冷え込む' },
  { id: 'fl_air_age', name: '空の時代', text: '航空機の進歩が速い' },
];
/** その国だけに効くもの。プレイヤーの国なら選ばない */
const ONLY: Partial<Record<FluctuationId, CountryId>> = {
  fl_hawk_ger: 'GER', fl_calm_ger: 'GER', fl_red_bear: 'SOV', fl_north: 'JPN', fl_china: 'CHN', fl_us_early: 'USA', fl_us_late: 'USA', fl_ita_out: 'ITA',
};
/** 同時に出ると打ち消し合う組 */
const CLASH: [FluctuationId, FluctuationId][] = [['fl_appease', 'fl_firm'], ['fl_hawk_ger', 'fl_calm_ger'], ['fl_us_early', 'fl_us_late']];

export function pushPassives(w: World, country: CountryId, passives: Passive[], cause: Cause): void {
  const s = w.countries[country];
  if (!s) return;
  for (const p of passives) if (p.k === 'mod') s.modifiers.push({ key: p.mod, pct: p.pct, until: null, vs: null, cause: { ...cause, playId: null } });
}

function pickFluctuations(w: World): FluctuationId[] {
  const pool = FLUCTUATIONS.map((f) => f.id).filter((id) => ONLY[id] !== w.player);
  const out: FluctuationId[] = [];
  while (out.length < 3 && pool.length) {
    const [id] = pool.splice(Math.floor(nextRandom(w) * pool.length), 1);
    if (!CLASH.some(([a, b]) => (id === a && out.includes(b)) || (id === b && out.includes(a)))) out.push(id);
  }
  return out;
}
function applyFluctuations(st: Static, w: World): void {
  const majors = st.C.filter((c) => c.major).map((c) => c.id);
  const s = (c: CountryId): CountryState => w.countries[c];
  const mob = (c: CountryId, v: number): void => { s(c).mobilization = Math.min(100, s(c).mobilization + v); };
  const agg = (c: CountryId, v: number): void => { s(c).aggression = Math.min(1, Math.max(0, s(c).aggression + v)); };
  for (const id of w.fluctuations) {
    const f = FLUCTUATIONS.find((x) => x.id === id)!;
    const cause: Cause = { kind: 'fluctuation', id, label: f.name, playId: null };
    const mod = (c: CountryId, key: ModKey, pct: number, until: number | null): void => { s(c).modifiers.push({ key, pct, until, vs: null, cause }); };
    if (id === 'fl_firm') for (const c of ['GBR', 'FRA'] as const) if (c !== w.player) mob(c, 10);
    if (id === 'fl_hawk_ger') agg('GER', 0.1);
    if (id === 'fl_calm_ger') agg('GER', -0.35);
    if (id === 'fl_red_bear') { agg('SOV', 0.35); mob('SOV', 10); }
    if (id === 'fl_china') { s('CHN').morale = Math.min(100, s('CHN').morale + 15); s('CHN').qualityBonus += 15; }
    if (id === 'fl_us_early') mob('USA', 15);
    if (id === 'fl_ita_out') s('ITA').bloc = 'neutral';
    if (id === 'fl_slump') for (const c of majors) mod(c, 'industry', -10, 730);
    if (id === 'fl_air_age') for (const c of majors) mod(c, 'airProd', 30, null);
  }
}

export function createWorld(st: Static, o: NewWorldOptions): World {
  const countries = {} as Record<CountryId, CountryState>;
  for (const c of st.C) {
    let home = 0;
    let colony = 0;
    for (const r of st.R) {
      if (r.owner !== c.id) continue;
      if (r.core === c.id) home += r.pop;
      else colony += r.pop;
    }
    countries[c.id] = {
      status: 'active', bloc: c.bloc, overlord: c.overlord, capital: c.capital, army: c.army, navy: c.navy, air: c.air,
      manpower: home * K.MANPOWER_START_HOME + colony * K.MANPOWER_START_COLONY, morale: c.morale, exhaustion: 0, mobilization: c.mobilization,
      industryBonus: 0, qualityBonus: 0, aggression: c.aggression, focus: null, modifiers: [], losses: 0,
    };
  }
  const regions: Record<string, RegionState> = {};
  for (const r of st.R) regions[r.id] = { owner: r.owner, controller: r.owner, forces: {}, progress: 0, luck: 1 };
  const fleets = {} as World['fleets'];
  for (const z of ZONES) fleets[z as SeaZoneId] = {};
  const w: World = {
    v: 1, seed: o.seed, rng: hashSeed(`${o.seed}|world|${o.player}|${o.difficulty}`), day: 0, player: o.player, difficulty: o.difficulty,
    tension: K.TENSION_START, fluctuations: [], countries, regions,
    factions: [
      { id: 'allies', name: '連合国', leader: 'GBR', members: ['GBR', 'CAN', 'AUS', 'NZL', 'SAF', 'FRA', 'EGY', ...(['RAJ', 'MAL', 'FIC'] as const).filter((id) => st.C.some((c) => c.id === id))] },
      { id: 'axis', name: '枢軸', leader: 'GER', members: ['GER'] },
      { id: 'comintern', name: 'コミンテルン', leader: 'SOV', members: ['SOV', 'MON'] },
    ],
    wars: [], pastWars: [],
    pacts: [
      { kind: 'guarantee', a: 'FRA', b: 'CZE', until: dateToDay('1945-12-31') },
      { kind: 'guarantee', a: 'FRA', b: 'POL', until: dateToDay('1945-12-31') },
      { kind: 'nonAggression', a: 'GER', b: 'POL', until: dateToDay('1939-03-31') },
    ],
    relations: {}, fleets, pendingPeace: [], news: [], credits: [], nextId: 1, controlLog: [], statLog: [], defeated: [], end: null,
  };
  for (const r of st.R) regions[r.id].luck = K.LUCK_MIN + (K.LUCK_MAX - K.LUCK_MIN) * nextRandom(w);

  // 第二次エチオピア戦争
  w.wars.push({
    id: w.nextId++, name: '第二次エチオピア戦争', start: 0, lastChange: 0, attackers: ['ITA'], defenders: ['ETH'], attackLeader: 'ITA', defendLeader: 'ETH',
  });
  countries.ETH.army = K.ETH_ARMY;
  regions.asmara.forces.ITA = 0.1;
  regions.mogadishu.forces.ITA = 0.05;
  regions.addis_ababa.forces.ETH = 0.85;
  countries.ITA.focus = { target: 'ETH', until: K.FOCUS_DAYS, cause: { kind: 'system', id: 'system', label: '開戦時の計画', playId: null } };
  w.news.push({
    id: w.nextId++, day: 0, kind: 'war', importance: 2,
    headline: '第二次エチオピア戦争、東アフリカで激戦続く',
    body: 'イタリアとエチオピアの軍が東アフリカの山岳でぶつかり、その戦いは欧州からも見えている。',
    countries: ['ITA', 'ETH'], region: 'addis_ababa', cause: null,
  });

  for (const p of o.passives) pushPassives(w, p.country, p.passives, p.cause);
  w.fluctuations = pickFluctuations(w);
  applyFluctuations(st, w);
  return w;
}
