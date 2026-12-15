// 経済・生産・動員・人的資源（§3）、国力（§8.2）、士気と疲弊（§6.1）。
import type { CountryId, ModKey } from '../types.ts';
import { dayToDate } from '../types.ts';
import { DIFFICULTY, K } from './constants.ts';
import type { Ctx } from './core.ts';
import { BOTH_NATIONS, SEA_NATIONS, clamp, cs, def, inWar, mult, puppetsOf } from './core.ts';
import { creditByPlay } from './credits.ts';

/** 全国の実効工業。ctx に一度だけ計算して置く */
export function industryAll(ctx: Ctx): Float64Array {
  if (ctx.ind) return ctx.ind;
  const { st, w } = ctx;
  const sum = new Float64Array(st.nC);
  for (let r = 0; r < st.nR; r++) {
    const d = st.R[r];
    const s = w.regions[d.id];
    let k = 1;
    if (s.owner !== s.controller) k = Math.min(1, K.K_OCCUPIED * mult(ctx, s.controller, 'occupation'));
    else if (d.core !== s.owner && !(d.core === null && d.owner === s.owner)) k = K.K_CONQUERED;
    sum[st.cIdx[s.controller]] += d.industry * k;
  }
  const out = new Float64Array(st.nC);
  for (let c = 0; c < st.nC; c++) {
    const id = st.C[c].id;
    const s = w.countries[id];
    if (s.status !== 'active') continue;
    const raw = sum[c] * (1 + s.industryBonus / 100) * mult(ctx, id, 'industry') * (K.IND_MORALE_BASE + (K.IND_MORALE * s.morale) / 100);
    if (s.overlord !== null) {
      out[c] += raw * K.PUPPET_KEEP;
      out[st.cIdx[s.overlord]] += raw * K.PUPPET_TRIBUTE;
    } else out[c] += raw;
  }
  ctx.ind = out;
  return out;
}

export function power(ctx: Ctx, c: CountryId): number {
  const s = cs(ctx, c);
  if (s.status !== 'active') return 0;
  return s.army * def(ctx, c).quality * (1 + s.qualityBonus / 100) + 0.5 * s.navy + 0.6 * s.air + 0.5 * industryAll(ctx)[ctx.st.cIdx[c]];
}
export function powerWithPuppets(ctx: Ctx, c: CountryId): number {
  let p = power(ctx, c);
  for (const x of puppetsOf(ctx, c)) p += power(ctx, x);
  return p;
}

/** プレイヤーの倍率が生んだ生産の増分を、成果として記録する */
function creditProduction(ctx: Ctx, c: CountryId, key: ModKey, produced: number): void {
  if (produced <= 0) return;
  const m = mult(ctx, c, key);
  for (const mod of cs(ctx, c).modifiers) {
    if (mod.key !== key || mod.cause.playId === null || mod.pct <= 0) continue;
    const credit = creditByPlay(ctx.w, mod.cause.playId);
    if (credit) credit.produced += (produced * mod.pct) / 100 / m;
  }
}

export function yearlyGrowth(ctx: Ctx): void {
  const { m, d } = dayToDate(ctx.w.day);
  if (m !== 1 || d !== 1) return;
  for (const c of ctx.st.C) {
    const s = ctx.w.countries[c.id];
    if (s.status === 'active') s.industryBonus += c.id === 'SOV' ? K.GROWTH_SOV : c.id === 'CHN' ? K.GROWTH_CHN : K.GROWTH;
  }
}

export function economyDay(ctx: Ctx): void {
  const { st, w } = ctx;
  ctx.ind = null;
  const ind = industryAll(ctx);
  const homePop = new Float64Array(st.nC);
  const colPop = new Float64Array(st.nC);
  const sea = new Uint8Array(st.nC);
  for (let r = 0; r < st.nR; r++) {
    const rd = st.R[r];
    const s = w.regions[rd.id];
    const c = st.cIdx[s.controller];
    if (rd.core === s.controller) homePop[c] += rd.pop;
    else if (s.owner === s.controller) colPop[c] += rd.pop;
    if (st.sea[r].length) sea[c] = 1;
  }
  for (let c = 0; c < st.nC; c++) {
    const id = st.C[c].id;
    const s = w.countries[id];
    if (s.status !== 'active') continue;
    const war = inWar(ctx, id);
    const base = st.C[c].mobilization;
    const target = war ? K.MOB_WAR : Math.max(base, Math.min(K.MOB_PEACE_MAX, base + w.tension * K.MOB_TENSION));
    if (s.mobilization < target) s.mobilization = Math.min(target, s.mobilization + (war ? K.MOB_UP_WAR : K.MOB_UP_PEACE));
    else s.mobilization = Math.max(target, s.mobilization - K.MOB_DOWN);

    const mp = mult(ctx, id, 'manpower');
    const cap = homePop[c] * K.MANPOWER_CAP * mp;
    if (s.manpower < cap) s.manpower = Math.min(cap, s.manpower + (homePop[c] * K.MANPOWER_DAY_HOME + colPop[c] * K.MANPOWER_DAY_COLONY) * mp);

    const P = ((ind[c] * s.mobilization) / 100) * (id === w.player ? 1 : DIFFICULTY[w.difficulty]);
    const share = SEA_NATIONS.includes(id) ? K.SHARE_SEA : BOTH_NATIONS.includes(id) ? K.SHARE_BOTH : K.SHARE_LAND;
    const navyShare = sea[c] ? share.navy : 0;
    const made = P * (share.army + share.navy - navyShare) * K.PROD_ARMY * mult(ctx, id, 'armyProd');
    const want = made + homePop[c] * K.VOLUNTEER;
    const army = Math.min(want, s.manpower / K.MANPOWER_PER_ARMY);
    s.manpower = Math.max(0, s.manpower - army * K.MANPOWER_PER_ARMY);
    const navy = P * navyShare * K.PROD_NAVY * mult(ctx, id, 'navyProd');
    const air = P * share.air * K.PROD_AIR * mult(ctx, id, 'airProd');
    s.army = Math.max(0, s.army * (1 - K.DECAY_ARMY) + army);
    s.navy = Math.max(0, s.navy * (1 - K.DECAY_NAVY) + navy);
    s.air = Math.max(0, s.air * (1 - K.DECAY_AIR) + air);
    if (id === w.player) {
      const armyMade = want > 0 ? (made * army) / want : 0;
      creditProduction(ctx, id, 'armyProd', armyMade);
      creditProduction(ctx, id, 'navyProd', navy);
      creditProduction(ctx, id, 'airProd', air);
      creditProduction(ctx, id, 'industry', armyMade + navy + air);
    }
  }
}

/** 期限切れの倍率・重点・条約・成果の記録を消す */
export function expire(ctx: Ctx): void {
  const { w, st } = ctx;
  for (const c of st.C) {
    const s = w.countries[c.id];
    if (s.modifiers.some((x) => x.until !== null && x.until < w.day)) s.modifiers = s.modifiers.filter((x) => x.until === null || x.until >= w.day);
    if (s.focus && s.focus.until < w.day) s.focus = null;
  }
  if (w.pacts.some((p) => p.until < w.day)) w.pacts = w.pacts.filter((p) => p.until >= w.day);
  const alive = (x: { until: number | null; start: number }): boolean => (x.until ?? x.start) + K.CREDIT_KEEP >= w.day;
  if (!w.credits.every(alive)) w.credits = w.credits.filter(alive);
}

/** 士気と疲弊。loss = 国の添字 → その日の陸軍の損失 */
export function moraleDay(ctx: Ctx, loss: Float64Array): void {
  for (let c = 0; c < ctx.st.nC; c++) {
    const id = ctx.st.C[c].id;
    const s = ctx.w.countries[id];
    if (s.status !== 'active') continue;
    if (inWar(ctx, id)) {
      const dm = -K.MORALE_WAR - K.MORALE_WAR_EXH * s.exhaustion + K.MORALE_WAR_REGEN * (mult(ctx, id, 'moraleRegen') - 1);
      s.morale = clamp(s.morale + dm, 0, 100);
      const rate = Math.min(1, loss[c] / Math.max(s.army, 1));
      s.exhaustion = clamp(s.exhaustion + (K.EXHAUST_WAR + rate * K.EXHAUST_LOSS) * mult(ctx, id, 'exhaustion'), 0, 100);
    } else {
      const base = ctx.st.C[c].morale;
      const step = K.MORALE_PEACE * mult(ctx, id, 'moraleRegen');
      s.morale = s.morale < base ? Math.min(base, s.morale + step) : Math.max(base, s.morale - step);
      s.exhaustion = Math.max(0, s.exhaustion - K.EXHAUST_PEACE);
      s.losses = 0;
    }
  }
}
