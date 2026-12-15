// 損失と占領（§4.3〜4.4）。戦力の見積りは field.ts。
import type { RegionId } from '../types.ts';
import { K } from './constants.ts';
import type { Ctx } from './core.ts';
import { addMorale, clamp, comrades, cs, def, emit, hostile, mult, rs, sn } from './core.ts';
import { attackCause, creditByPlay, creditThreat } from './credits.ts';
import type { Battle, Field } from './field.ts';
import { occupier, topContributor } from './field.ts';
import { liberate } from './war.ts';

function loseArmy(ctx: Ctx, c: number, v: number, loss: Float64Array): void {
  const s = cs(ctx, ctx.st.C[c].id);
  const x = Math.min(v, s.army);
  s.army -= x;
  s.losses += x;
  s.manpower += x * K.MANPOWER_PER_ARMY * K.MANPOWER_RETURN;
  loss[c] += x;
}

/** 戦闘・損失・占領。戻り値は国ごとの陸軍の損失 */
export function fight(ctx: Ctx, f: Field, list: Battle[]): Float64Array {
  const { st, w } = ctx;
  const loss = new Float64Array(st.nC);
  const hurt = new Float64Array(st.nC);
  const fought = new Uint8Array(st.nR);
  const pIdx = st.cIdx[w.player];
  for (const b of list) {
    fought[b.e] = 1;
    const id = st.R[b.e].id;
    const region = w.regions[id];
    const before = region.progress;
    region.progress = clamp(before + b.delta, 0, 100);
    if (region.controller === w.player && before < K.THREAT && region.progress >= K.THREAT) creditThreat(ctx, id);
    const lead = st.C[topContributor(b.contribs)].id;
    const defLead = st.C[b.defenders.length ? topContributor(b.defenders.map((x) => ({ c: x.c, a: x.f }))) : b.def].id;
    const dLoss = K.LOSS_RATE * Math.min(b.A, K.LOSS_CAP * b.D) * mult(ctx, lead, 'inflict');
    const aLoss = K.LOSS_RATE * Math.min(b.D, K.LOSS_CAP * b.A) * mult(ctx, defLead, 'inflict');
    let real = 0;
    for (const d of b.defenders) {
      const v = (dLoss * d.f) / (b.defTotal + b.militia) / Math.max(K.LOSS_Q_MIN, f.q[d.c]);
      hurt[d.c] += v;
      real += v;
    }
    let mine = 0;
    for (const x of b.contribs) {
      hurt[x.c] += (aLoss * x.a) / b.A / Math.max(K.LOSS_Q_MIN, f.q[x.c]);
      if (x.c === pIdx) mine += x.a;
    }
    if (mine > 0) {
      const cause = attackCause(ctx, w.player, st.C[b.def].id);
      const credit = cause && cause.playId !== null ? creditByPlay(w, cause.playId) : null;
      if (credit) credit.enemyLosses += (real * mine) / b.A;
    }
  }
  for (let r = 0; r < st.nR; r++) {
    const s = w.regions[st.R[r].id];
    if (!fought[r] && s.progress > 0) s.progress = Math.max(0, s.progress + K.PROGRESS_IDLE);
  }
  for (const c of f.belli) {
    loseArmy(ctx, c, hurt[c], loss);
    cs(ctx, st.C[c].id).air *= 1 - K.AIR_WAR_DECAY;
  }
  for (const b of list) if (w.regions[st.R[b.e].id].progress >= 100) capture(ctx, f, b, loss);
  return loss;
}

function capture(ctx: Ctx, f: Field, b: Battle, loss: Float64Array): void {
  const { st, w } = ctx;
  const region = st.R[b.e];
  const s = rs(ctx, region.id);
  const from = s.controller;
  const by = occupier(ctx, f, b);
  if (from !== st.C[b.def].id || !hostile(ctx, by, from)) { s.progress = 0; return; }

  // 守り側の兵の損失。補給が切れていれば大きい
  for (const c of f.belli) {
    const share = s.forces[st.C[c].id];
    if (share) loseArmy(ctx, c, cs(ctx, st.C[c].id).army * share * (f.linked[c][b.e] ? K.CAPTURE_LOSS : K.CAPTURE_LOSS_CUT), loss);
  }
  s.forces = {};
  // 攻め手が進む
  const overLand = b.contribs.some((x) => !x.sea && st.C[x.c].id === by);
  let seaFrom: RegionId | null = null;
  const moved = new Set<string>();
  for (const x of b.contribs) {
    const id = st.C[x.c].id;
    if (id === by && x.sea && !overLand && !seaFrom) seaFrom = st.R[x.r].id;
    if (moved.has(x.c + ':' + x.r)) continue;
    moved.add(x.c + ':' + x.r);
    const src = rs(ctx, st.R[x.r].id);
    const share = (src.forces[id] ?? 0) * K.CAPTURE_MOVE;
    if (share <= 0) continue;
    src.forces[id] = (src.forces[id] ?? 0) - share;
    s.forces[id] = (s.forces[id] ?? 0) + share;
  }

  const wasCapital = region.core === from && def(ctx, from).capital === region.id;
  if (region.core === from) addMorale(ctx, from, -(wasCapital ? K.LOSE_CAPITAL : region.key ? K.LOSE_KEY : K.LOSE_REGION));
  addMorale(ctx, by, wasCapital ? K.GAIN_CAPITAL : region.key ? K.GAIN_KEY : K.GAIN_REGION);
  for (const war of w.wars) {
    if ((war.attackers.includes(by) && war.defenders.includes(from)) || (war.defenders.includes(by) && war.attackers.includes(from))) war.lastChange = w.day;
  }
  const cause = attackCause(ctx, by, from);
  if (cause && cause.playId !== null) creditByPlay(w, cause.playId)?.captured.push(region.id);

  const holder = liberate(ctx, b.e, by);
  const mine = [by, from].some((x) => x === w.player || comrades(ctx, w.player, x));
  const big = wasCapital && (def(ctx, from).major || mine);
  const importance = big ? 3 : wasCapital || region.key || seaFrom ? 2 : 1;
  const a = sn(ctx, by);
  const loser = def(ctx, from).name;
  let head: string;
  let body: string;
  if (holder === by && region.core === by) {
    head = `${a}、${region.name}を奪還`;
    body = `${loser}軍は退き、${region.name}に元の旗が戻った。`;
  } else if (holder !== by) {
    head = `${a}軍、${region.name}を解放`;
    body = `${loser}軍は退き、${region.name}は${def(ctx, holder).name}の手に戻った。`;
  } else if (seaFrom) {
    head = wasCapital ? `${a}軍が上陸、首都${region.name}陥落` : `${a}軍、${region.name}に上陸`;
    body = `海を越えた部隊が${loser}軍を退け、${region.name}を押さえた。`;
  } else {
    head = wasCapital ? `${a}軍、首都${region.name}を占領` : `${a}軍、${region.name}を占領`;
    body = wasCapital ? `${loser}は首都を失った。` : `${loser}軍は${region.name}から退いた。`;
  }
  emit(ctx, wasCapital ? 'capital' : seaFrom ? 'landing' : 'capture', importance, head, body, [by, from], region.id, cause);
  ctx.out.fx.push(wasCapital ? { fx: 'capitalFall', region: region.id, from, by } : { fx: 'capture', region: region.id, from, by });
  if (seaFrom) ctx.out.fx.push({ fx: 'landing', from: seaFrom, to: region.id, by });
}
