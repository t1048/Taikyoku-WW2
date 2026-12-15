// 調整用: 無操作の周回を国 × seed で最後まで回し、戦争・降伏・地域の移動・緊張度・速さを表にする。
// 使い方: node tools/observe.mjs [seed の数=3]
//   --chron 国 seed [重要度=2] … 1 周の年表 ／ --stat 国 seed … 列強の毎年の値 ／ --json 国 seed … JSON 往復の一致
import fs from 'node:fs';
import { performance } from 'node:perf_hooks';
import { countries } from '../src/data/countries.ts';
import { regions } from '../src/data/regions.ts';
import { seaLinks } from '../src/data/seaLinks.ts';
import { createSim } from '../src/sim/index.ts';
import { LAST_DAY, dayToDate } from '../src/types.ts';

const shapes = JSON.parse(fs.readFileSync(new URL('../src/data/generated/map.json', import.meta.url)));
const sim = createSim({ countries, regions, seaLinks, shapes });
const MAJORS = countries.filter((c) => c.major).map((c) => c.id);
const ym = (d) => { const x = dayToDate(d); return `${String(x.y).slice(2)}-${String(x.m).padStart(2, '0')}`; };
// 国の特性（docs/design/cards.md §7）。カード担当の定義と同じ値
const TRAITS = {
  JPN: { navalPower: 15, landing: 20, industry: -5 }, GER: { attack: 8, exhaustion: 10 }, GBR: { navalPower: 15, defense: 10 }, SOV: { depth: 20, manpower: 20 },
  USA: { industry: 5, moraleRegen: -20 }, ITA: { navalPower: 10, landing: 15, armyProd: -10 }, FRA: { defense: 18, moraleRegen: -20 },
  CHN: { exhaustion: -25, defense: 8, armyProd: -10 },
};
const passives = MAJORS.map((c) => ({
  country: c, cause: { kind: 'trait', id: 't', label: '特性', playId: null }, passives: Object.entries(TRAITS[c]).map(([mod, pct]) => ({ k: 'mod', mod, pct })),
}));
const make = (player, seed, difficulty = 'normal') => sim.createWorld({ seed, player, difficulty, passives });

function badNumber(v, path = 'w') {
  if (typeof v === 'number') return Number.isFinite(v) ? null : path;
  if (v === undefined) return path;
  if (v && typeof v === 'object') for (const k of Object.keys(v)) { const r = badNumber(v[k], `${path}.${k}`); if (r) return r; }
  return null;
}
/** 最後まで回す。hook(w) は毎日の前に呼ぶ */
function run(w, hook = () => {}) {
  const seen = new Map();
  while (w.end?.reason !== 'timeUp') {
    hook(w);
    sim.stepDay(w);
    while (w.pendingPeace.length) sim.resolvePeace(w, w.pendingPeace[0].id, w.pendingPeace[0].recommended);
    for (const x of w.wars) {
      const s = seen.get(x.id) ?? { name: x.name, start: x.start, all: new Set() };
      s.name = x.name;
      for (const c of [...x.attackers, ...x.defenders]) s.all.add(c);
      seen.set(x.id, s);
    }
  }
  return seen;
}
const flag = (n) => process.argv.indexOf(n);

if (flag('--chron') > 0) {
  const [player, seed] = process.argv.slice(flag('--chron') + 1);
  const w = make(player, seed);
  const min = Number(process.argv[flag('--chron') + 3] ?? 2);
  run(w);
  console.log(w.fluctuations.join(' '));
  for (const n of w.news) if (n.importance >= min) { const d = dayToDate(n.day); console.log(`${d.y}-${d.m}-${d.d} [${n.importance}${n.kind}] ${n.headline} … ${n.body}`); }
  for (const e of sim.epilogue(w)) console.log(`《${e.title}》${e.text}`);
} else if (flag('--stat') > 0) {
  // 列強の 1 年ごとの値: 陸/海/空/工業/動員/士気/疲弊/人的資源
  const [player, seed] = process.argv.slice(flag('--stat') + 1);
  const w = make(player, seed);
  run(w, (x) => {
    if (x.day % 365 !== 0) return;
    console.log(ym(x.day), '緊', Math.round(x.tension), MAJORS.map((c) => {
      const v = sim.countryView(x, c);
      return v.status !== 'active' ? `${c} ${v.status}` : `${c}${v.overlord ? '(' + v.overlord + ')' : ''} ${[v.army, v.navy, v.air, v.industry, x.countries[c].mobilization, v.morale, v.exhaustion, v.manpower].map(Math.round).join('/')}`;
    }).join('  '));
  });
} else if (flag('--json') > 0) {
  const [player, seed] = process.argv.slice(flag('--json') + 1);
  const a = make(player, seed);
  run(a);
  let b = make(player, seed);
  for (const stop of [777, 2001, 3333]) {
    while (b.day < stop) { sim.stepDay(b); while (b.pendingPeace.length) sim.resolvePeace(b, b.pendingPeace[0].id, b.pendingPeace[0].recommended); }
    b = JSON.parse(JSON.stringify(b));
  }
  run(b);
  console.log('JSON 往復の一致:', JSON.stringify(a) === JSON.stringify(b), ' 大きさ KB:', Math.round(JSON.stringify(a).length / 1024));
} else {
  const n = Number(process.argv[2] ?? 3) || 3;
  const rows = [];
  for (const player of MAJORS) {
    for (let i = 1; i <= n; i++) {
      const seed = `s${i}`;
      const w = make(player, seed);
      const t0 = performance.now();
      let maxT = 0;
      const wars = run(w, (x) => { maxT = Math.max(maxT, x.tension); });
      const ms = (performance.now() - t0) / LAST_DAY;
      const bad = badNumber(w);
      const past = new Map(w.pastWars.map((x) => [x.id, x]));
      const ww = [...wars.entries()].find(([, x]) => x.name === '第二次世界大戦');
      const span = (a, b) => {
        const hit = [...wars.entries()].find(([, x]) => x.all.has(a) && x.all.has(b));
        if (!hit) return '-';
        const p = past.get(hit[0]);
        return `${ym(hit[1].start)}~${p ? ym(p.end) : '…'}`;
      };
      let longest = 0;
      for (const [id, x] of wars) longest = Math.max(longest, (past.get(id)?.end ?? w.day) - x.start);
      rows.push({
        player, seed, bad, ms, maxT, endT: w.tension, longest, n: wars.size, moves: w.controlLog.length,
        ww: ww ? `${ym(ww[1].start)}~${past.get(ww[0]) ? ym(past.get(ww[0]).end) : '…'}` : '-',
        wwMajors: ww ? [...ww[1].all].filter((c) => MAJORS.includes(c)) : [],
        wwEnd: ww ? past.get(ww[0])?.winner ?? (past.get(ww[0]) ? '白紙' : '継続') : '',
        eth: span('ITA', 'ETH'), ethDays: past.get(1) ? past.get(1).end : 9999, jc: span('JPN', 'CHN'), gp: span('GER', 'POL'), gs: span('GER', 'SOV'), gf: span('GER', 'FRA'), pac: span('JPN', 'USA'),
        fall: w.defeated.filter((d) => MAJORS.includes(d.country)).map((d) => `${d.country}<${d.by} ${ym(d.day)}`),
        minorFall: w.defeated.filter((d) => !MAJORS.includes(d.country)).length,
        minorWars: [...wars.values()].filter((x) => ![...x.all].some((c) => MAJORS.includes(c))).length,
        fl: w.fluctuations.map((f) => f.slice(3)).join(','), top: sim.ranking(w).slice(0, 3).map((x) => `${x.id}${Math.round(x.power)}`).join(' '),
      });
    }
  }
  for (const r of rows) {
    console.log(`${r.player} ${r.seed} | 大戦 ${r.ww} ${r.wwMajors.join('')} ${r.wwEnd} | 日中 ${r.jc} 独波 ${r.gp} 独仏 ${r.gf} 独ソ ${r.gs} 日米 ${r.pac} エチ${r.ethDays}日 | 敗 ${r.fall.join(' ') || '-'} +小${r.minorFall} | 戦${r.n}(小${r.minorWars}) 移${r.moves} 最長${r.longest}日 緊${Math.round(r.maxT)}/${Math.round(r.endT)} | ${r.top} | ${r.fl} | ${r.ms.toFixed(2)}ms${r.bad ? ' 異常値 ' + r.bad : ''}`);
  }
  const c = (f) => rows.filter(f).length;
  const count = (list) => Object.entries(list.reduce((o, k) => ({ ...o, [k]: (o[k] ?? 0) + 1 }), {})).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}:${v}`).join(' ');
  console.log(`\n周回 ${rows.length} / 異常値 ${c((r) => r.bad)} / 平均 ${(rows.reduce((a, r) => a + r.ms, 0) / rows.length).toFixed(2)}ms/日`);
  console.log(`大戦あり ${c((r) => r.ww !== '-')}  うち列強4以上 ${c((r) => r.wwMajors.length >= 4)}  開始年 ${count(rows.filter((r) => r.ww !== '-').map((r) => r.ww.slice(0, 2)))}  参加数 ${count(rows.filter((r) => r.ww !== '-').map((r) => r.wwMajors.length))}`);
  console.log(`大戦の終わり ${count(rows.filter((r) => r.wwEnd).map((r) => r.wwEnd))}`);
  console.log(`列強の敗戦 ${count(rows.flatMap((r) => r.fall.map((f) => f.slice(0, 7))))}`);
  console.log(`最終1位 ${count(rows.map((r) => r.top.slice(0, 3)))}`);
  console.log(`日中あり ${c((r) => r.jc !== '-')} 独ソ ${c((r) => r.gs !== '-')} 日米 ${c((r) => r.pac !== '-')} 独仏 ${c((r) => r.gf !== '-')}  小国だけの戦争 計${rows.reduce((a, r) => a + r.minorWars, 0)}  最長 ${Math.max(...rows.map((r) => r.longest))}日  エチオピア ${rows.map((r) => r.ethDays).join(',')}`);
}
