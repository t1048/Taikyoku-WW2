// 世界シミュレーションの入口。World を書き換えるのはこのモジュールだけ。
import type { CountryId, CreateSim, DayResult, GameData, SimApi, World } from '../types.ts';
import { LAST_DAY, dayToDate } from '../types.ts';
import { aiDay, relationDecay } from './ai.ts';
import { chronicleFor } from './chronicle.ts';
import { fight } from './combat.ts';
import { K } from './constants.ts';
import type { Ctx, Static } from './core.ts';
import { addNews, addTension, buildStatic, clamp, emit, enemiesOf, hostile, inWar, makeCtx, sameFaction } from './core.ts';
import { fits } from './diplomacy.ts';
import { economyDay, expire, moraleDay, yearlyGrowth } from './economy.ts';
import { applyAll, preview } from './effects.ts';
import type { Field } from './field.ts';
import { allocate, battles, buildField, fleetDay, frontViews, rollLuck } from './field.ts';
import { answerPeace, puppetDay, stalemateDay, surrenderDay } from './peace.ts';
import { FLUCTUATIONS, createWorld, pushPassives } from './setup.ts';
import { controlAt, countryView, epilogue, quarterReport, ranking } from './views.ts';

function record(ctx: Ctx): void {
  const { w } = ctx;
  if (w.day !== 0 && dayToDate(w.day).d !== 1) return;
  const power: Partial<Record<CountryId, number>> = {};
  ranking(ctx).forEach((x, i) => {
    if (i < K.STAT_TOP || ctx.st.C[ctx.st.cIdx[x.id]].major) power[x.id] = Math.round(x.power * 10) / 10;
  });
  w.statLog.push({ day: w.day, power, tension: Math.round(w.tension * 10) / 10 });
}
function tensionDay(ctx: Ctx): void {
  const y = dayToDate(ctx.w.day).y;
  addTension(ctx, (y <= 1937 ? K.TENSION_EARLY : y <= 1941 ? K.TENSION_MID : K.TENSION_LATE) + (ctx.w.wars.length ? 0 : y <= 1941 ? K.TENSION_CALM : K.TENSION_CALM_LATE));
}

function step(st: Static, w: World): DayResult {
  if (w.end?.reason === 'timeUp' || w.pendingPeace.length) return { news: [], fx: [] };
  const ctx = makeCtx(st, w);
  w.day += 1;
  expire(ctx);
  yearlyGrowth(ctx);
  if (w.day % K.LUCK_DAYS === 0) rollLuck(ctx);
  if (w.day % K.FLEET_DAYS === 0) fleetDay(ctx);
  economyDay(ctx);
  relationDecay(ctx);
  aiDay(ctx, () => buildField(ctx));
  const loss = warDay(ctx);
  moraleDay(ctx, loss);
  surrenderDay(ctx);
  stalemateDay(ctx);
  puppetDay(ctx);
  tensionDay(ctx);
  for (const f of chronicleFor(w, (a, b) => (b ? hostile(ctx, a, b) : inWar(ctx, a)))) emit(ctx, f.kind, f.imp, f.text, f.body, f.countries);
  ctx.ind = null;
  record(ctx);
  if (w.day >= LAST_DAY) {
    w.pendingPeace = [];
    w.end = { day: w.day, reason: 'timeUp', text: '1948 年が暮れた' };
  }
  return ctx.out;
}
function warDay(ctx: Ctx): Float64Array {
  if (!ctx.w.wars.length) {
    for (const r of ctx.st.R) { const s = ctx.w.regions[r.id]; s.progress = 0; s.forces = {}; }
    return new Float64Array(ctx.st.nC);
  }
  const f: Field = buildField(ctx);
  allocate(ctx, f);
  return fight(ctx, f, battles(ctx, f));
}

export const createSim: CreateSim = (data: GameData): SimApi => {
  const st = buildStatic(data);
  const read = (w: World): Ctx => makeCtx(st, w);
  return {
    fluctuationDefs: FLUCTUATIONS,
    createWorld(o) {
      const w = createWorld(st, o);
      record(read(w));
      return w;
    },
    stepDay: (w) => step(st, w),
    applyEffects(w, by, target, effects, cause) {
      const ctx = read(w);
      const outcomes = applyAll(ctx, by, target, effects, cause);
      return { ...ctx.out, outcomes };
    },
    addPassives: (w, country, passives, cause) => pushPassives(w, country, passives, cause),
    resolvePeace(w, offerId, answer) {
      const ctx = read(w);
      answerPeace(ctx, offerId, answer);
      return ctx.out;
    },
    pushNews: (w, n) => addNews(w, n),
    validTargets(w, by, rule) {
      const ctx = read(w);
      return st.C.filter((c) => fits(ctx, by, c.id, rule)).map((c) => c.id);
    },
    previewTarget: (w, by, target, effects) => preview(read(w), by, target, effects),
    countryView: (w, id) => countryView(read(w), id),
    fronts: (w) => frontViews(read(w)),
    atWar: (w, a, b) => hostile(read(w), a, b),
    isAtWar: (w, id) => enemiesOf(read(w), id).length > 0,
    heldBySide(w, region, id) {
      const s = w.regions[region];
      if (!s) return false;
      const c = s.controller;
      return c === id || w.countries[c].overlord === id || sameFaction(w, c, id);
    },
    ranking: (w) => ranking(read(w)),
    quarterReport: (w, from, before) => quarterReport(read(w), from, before),
    controlAt: (w, day) => controlAt(st, w, clamp(day, 0, w.day)),
    epilogue: (w) => epilogue(read(w)),
  };
};
