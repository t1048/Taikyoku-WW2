// 表示用の読み取り: 国の一覧、四半期の報告、支配の履歴、その後の世界（§13）。
import type {
  CountryId, CountryView, Credit, Day, EpilogueItem, NewsItem, PlayerStats, QuarterReport, ReportLine, World,
} from '../types.ts';
import { dayToDate } from '../types.ts';
import { K } from './constants.ts';
import type { Ctx, Static } from './core.ts';
import {
  active, cs, def, enemiesOf, factionOf, fn, homeLost, inWar, passable, puppetsOf, rdef, relation, round1,
} from './core.ts';
import { rankOf } from './diplomacy.ts';
import { MOD_NAME } from './effects.ts';
import { industryAll, power } from './economy.ts';
import { reach } from './field.ts';

export function ranking(ctx: Ctx): { id: CountryId; power: number }[] {
  return ctx.st.C.filter((c) => active(ctx, c.id)).map((c) => ({ id: c.id, power: power(ctx, c.id) }))
    .sort((a, b) => b.power - a.power || ctx.st.cIdx[a.id] - ctx.st.cIdx[b.id]);
}

export function countryView(ctx: Ctx, id: CountryId): CountryView {
  const { w } = ctx;
  const s = cs(ctx, id);
  const d = def(ctx, id);
  const enemies = enemiesOf(ctx, id);
  let situation = '平時';
  if (s.status === 'dead') situation = '滅亡';
  else if (s.status === 'exile') situation = '亡命政府';
  else if (enemies.length) {
    const main = [...enemies].sort((a, b) => power(ctx, b) - power(ctx, a))[0];
    if (s.focus) situation = `${fn(ctx, s.focus.target)}へ攻勢中`;
    else situation = enemies.length > 1 ? `${fn(ctx, main)}など ${enemies.length} か国と交戦中` : `${fn(ctx, main)}と交戦中`;
  } else if (s.overlord) situation = `${fn(ctx, s.overlord)}の従属国`;
  return {
    id, name: d.name, status: s.status, faction: factionOf(w, id), overlord: s.overlord, puppets: puppetsOf(ctx, id), enemies,
    industry: industryAll(ctx)[ctx.st.cIdx[id]], army: s.army, navy: s.navy, air: s.air, manpower: s.manpower, morale: s.morale, exhaustion: s.exhaustion,
    power: power(ctx, id), rank: rankOf(ctx, id), relation: relation(ctx, w.player, id), homeLost: s.status === 'active' ? homeLost(ctx, id) : 100,
    situation,
    activeModifiers: s.modifiers.map((m) => ({
      label: m.cause.label, until: m.until,
      text: `${MOD_NAME[m.key]} ${m.pct >= 0 ? '+' : '−'}${Math.abs(m.pct)}%${m.vs ? `（対${fn(ctx, m.vs)}）` : ''}`,
    })),
  };
}

export function playerStats(ctx: Ctx): PlayerStats {
  const s = cs(ctx, ctx.w.player);
  return { industry: industryAll(ctx)[ctx.st.cIdx[ctx.w.player]], army: s.army, navy: s.navy, air: s.air, morale: s.morale, exhaustion: s.exhaustion };
}

// ───────── 四半期の報告 ─────────
function creditLine(ctx: Ctx, c: Credit, from: Day): ReportLine | null {
  const { w } = ctx;
  const play = c.cause.playId;
  const fresh = c.start >= from;
  const left = c.until !== null ? c.until - w.day : 0;
  const me = cs(ctx, w.player);
  const live = me.modifiers.filter((m) => m.cause.playId === play && play !== null);
  const onTarget = c.target ? cs(ctx, c.target).modifiers.filter((m) => m.cause.playId === play && play !== null) : [];
  const running = left > 0 && (live.length > 0 || onTarget.length > 0);
  const hits: NewsItem[] = w.news.filter((n) => n.day > from && n.cause !== null && n.cause.playId === play && (n.kind === 'capture' || n.kind === 'capital' || n.kind === 'landing'));
  if (!fresh && !running && !hits.length) return null;

  const t = c.target ? fn(ctx, c.target) : '';
  const parts: string[] = [];
  let tone: ReportLine['tone'] = 'info';
  let region: string | null = null;
  const now = c.captured.length && (hits.length || fresh);
  if (fresh) parts.push(...c.notes.slice(0, now ? 1 : 3));
  if (c.captured.length) {
    const n = fresh ? c.captured.length : hits.length;
    const names = (hits.length ? hits.map((h) => h.region) : c.captured).flatMap((r) => (r ? [rdef(ctx, r).name] : []));
    const what = names.length <= 2 && names.length > 0 ? names.join('と') : `${names.slice(-1)[0] ?? ''}など ${Math.max(n, names.length)} 地域`;
    if (now) parts.push(`${t ? t + '戦線' : '前線'}で${what}を奪取`);
    else parts.push(`これまでに ${c.captured.length} 地域を奪取`);
    region = hits.length ? hits[hits.length - 1].region : c.captured[c.captured.length - 1];
    tone = 'good';
  }
  if (c.enemyLosses >= 0.5) parts.push(`${c.captured.length ? '' : `${t}軍と激戦。`}敵の損失 ${Math.round(Math.max(1, c.enemyLosses))}`);
  if (c.threatened.length) {
    const held = c.threatened.filter((r) => passable(ctx, w.player, w.regions[r].controller)).length;
    parts.push(held === c.threatened.length ? `攻められた ${held} 地域をすべて守り抜いた` : `攻められた ${c.threatened.length} 地域のうち ${held} 地域を守り抜いた`);
    tone = held * 2 >= c.threatened.length ? 'good' : 'bad';
    region ??= c.threatened[c.threatened.length - 1];
  }
  if (c.produced >= 0.5) {
    parts.push(`増産でさらに +${round1(c.produced)}`);
    if (tone === 'info') tone = 'good';
  }
  const attack = live.some((m) => m.key === 'attack' && m.vs !== null);
  if (running && attack && !c.captured.length && c.target) {
    const r = reach(ctx, w.player, c.target);
    if (r === 'land' || r === 'sea') parts.push(c.enemyLosses >= 0.5 ? '前線はまだ動かない' : '攻勢の準備が進む');
    else parts.push(r === 'blocked' ? '制海権がなく、海を渡れずにいる' : '接する前線がなく、攻勢は届いていない');
  } else if (running && live.some((m) => m.key === 'defense' || m.key === 'depth') && !c.threatened.length) parts.push('守りは万全。攻撃は受けていない');
  else if (running && !parts.length) parts.push(onTarget.length && !live.length ? `${t}への圧力が続く` : '効果が続いている');
  if (!parts.length) parts.push('目立った成果なし');
  else if (tone === 'info' && fresh && /拒|断|露見|できない|失敗|応じなかった|存在しない/.test(parts[0])) tone = 'bad';
  else if (tone === 'info' && fresh && c.notes.length) tone = 'good';
  const rest = running ? `（残り ${left} 日）` : '';
  return { tone, text: `${c.cause.label} → ${parts.join('、').replace(/。、/g, '。')}${rest}`, cause: c.cause, region };
}

export function quarterReport(ctx: Ctx, from: Day, before: PlayerStats | null): QuarterReport {
  const { w } = ctx;
  const mine = [...w.credits].sort((a, b) => (b.cause.playId ?? 0) - (a.cause.playId ?? 0))
    .flatMap((c) => creditLine(ctx, c, from) ?? []).slice(0, K.REPORT_MINE);
  const world = w.news.filter((n) => n.day >= from && n.kind !== 'goal' && n.kind !== 'player')
    .sort((a, b) => b.importance - a.importance || b.id - a.id).slice(0, K.REPORT_WORLD)
    .map((n): ReportLine => ({ tone: newsTone(ctx, n), text: n.headline, cause: n.cause, region: n.region }));
  const after = playerStats(ctx);
  return { from, to: w.day, mine, world, before: before ?? { ...after }, after };
}
/** 自国に良い知らせか */
function newsTone(ctx: Ctx, n: NewsItem): ReportLine['tone'] {
  const p = ctx.w.player;
  if (!n.countries.includes(p)) return 'info';
  if (n.kind === 'capture' || n.kind === 'capital' || n.kind === 'landing') return n.countries[0] === p ? 'good' : 'bad';
  if (n.kind === 'surrender') return n.countries[0] === p ? 'bad' : 'good';
  return 'info';
}

// ───────── 履歴 ─────────
export function controlAt(st: Static, w: World, day: Day): CountryId[] {
  const out = st.R.map((r) => r.owner);
  for (const [d, r, c] of w.controlLog) {
    if (d > day) break;
    out[r] = st.C[c].id;
  }
  return out;
}

// ───────── その後の世界 ─────────
export function epilogue(ctx: Ctx): EpilogueItem[] {
  const { st, w } = ctx;
  const out: EpilogueItem[] = [];
  const rank = ranking(ctx);
  const year = dayToDate(w.day).y;
  const top = rank.slice(0, 3).map((x) => fn(ctx, x.id));
  out.push({ title: '大国の序列', text: `${year} 年、世界の力は${top.join('、')}の順に並ぶ。首位の${top[0]}の国力は、2 位の約 ${round1(rank[0].power / Math.max(1, rank[1]?.power ?? 1))} 倍である。` });

  const me = w.player;
  const s = cs(ctx, me);
  const land = st.R.filter((d) => w.regions[d.id].controller === me).length;
  const place = rank.findIndex((x) => x.id === me) + 1;
  let self: string;
  // 観戦で年末に達すると w.end は timeUp に変わるため、敗戦の記録で判断する
  const last = [...w.defeated].reverse().find((x) => x.country === me);
  if (last || s.status !== 'active') {
    self = last ? `${dayToDate(last.day).y} 年に${fn(ctx, last.by)}に敗れた。${s.status === 'active' ? '国は残り、人びとは暮らしを立て直している。' : '国の名は、いまは人びとの記憶の中にある。'}` : '国の名は地図から消えた。';
  } else {
    const puppets = puppetsOf(ctx, me).length;
    self = `国力は世界 ${place} 位。${land} の地域を治め${puppets ? `、${puppets} の従属国を従え` : ''}、${inWar(ctx, me) ? 'なお戦いのさなかにある' : s.exhaustion > 40 ? '疲れた国民が帰る家を探している' : '静かな朝を迎えている'}。`;
  }
  out.push({ title: `${fn(ctx, me)}のその後`, text: self });

  const span = (x: { start: number; end: number }): number => x.end - x.start;
  const wars = [...w.pastWars, ...w.wars.map((x) => ({ ...x, end: w.day, outcome: '', winner: null as CountryId | null }))];
  if (wars.length) {
    const big = wars.reduce((a, b) => ((b.name === '第二次世界大戦' ? 1e6 : 0) + span(b) > (a.name === '第二次世界大戦' ? 1e6 : 0) + span(a) ? b : a));
    const y0 = dayToDate(big.start).y;
    const y1 = dayToDate(big.end).y;
    const end = big.outcome === '' ? 'まだ終わっていない' : big.winner ? `${big.outcome}で幕を閉じ、${fn(ctx, big.winner)}の側が勝者となった` : '勝者のないまま、停戦で幕を閉じた';
    out.push({ title: big.name, text: `${y0} 年に始まった${big.name}は、${big.outcome === '' ? `${y1} 年の末になっても` : `${y1 === y0 ? '同じ年' : `${y1} 年`}に`}${end}。` });
  } else out.push({ title: '戦争のない時代', text: 'この 13 年、大きな戦争は起きなかった。年鑑の編者はそれを短く書き留めている。' });

  const gain = new Map<CountryId, number>();
  for (const d of st.R) {
    const o = w.regions[d.id].controller;
    gain.set(o, (gain.get(o) ?? 0) + 1);
    gain.set(d.owner, (gain.get(d.owner) ?? 0) - 1);
  }
  const winner = st.C.reduce((a, b) => ((gain.get(b.id) ?? 0) > (gain.get(a.id) ?? 0) ? b : a));
  if ((gain.get(winner.id) ?? 0) > 0) {
    out.push({ title: '変わった国境', text: `領土を最も広げたのは${winner.name}で、1936 年より ${gain.get(winner.id)} 地域多い。学校の地図は描き直された。` });
  }
  const dead = st.C.filter((c) => w.countries[c.id].status !== 'active');
  if (dead.length) {
    out.push({ title: '消えた国', text: `${dead.slice(0, 3).map((c) => c.name).join('、')}${dead.length > 3 ? `など ${dead.length} か国` : ''}の旗は、いまは掲げられていない。` });
  }
  const t = w.tension;
  out.push({
    title: '世界の空気',
    text: t >= 70 ? '各国はなお武器を手放さず、次の戦いを恐れている。' : t >= 35 ? '話し合いの席は設けられたが、互いの不信は消えていない。' : '各国の軍艦は港に戻り、新聞の一面から戦いの記事が減った。',
  });
  return out;
}
