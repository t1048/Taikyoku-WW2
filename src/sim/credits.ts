// プレイヤーの 1 回の行動ごとの成果（Credit）の記録と、原因の特定。
import type { Cause, CountryId, Credit, ModKey, RegionId, World } from '../types.ts';
import type { Ctx } from './core.ts';
import { cs } from './core.ts';

export function creditByPlay(w: World, playId: number): Credit | null {
  for (let i = w.credits.length - 1; i >= 0; i--) if (w.credits[i].cause.playId === playId) return w.credits[i];
  return null;
}
const GENERIC: ModKey[] = ['attack', 'inflict', 'landing'];

/** by の target への攻撃に効いている、最も新しい自分の指示。なければ null */
export function attackCause(ctx: Ctx, by: CountryId, target: CountryId): Cause | null {
  if (by !== ctx.w.player) return null;
  const s = cs(ctx, by);
  const found: Cause[] = [];
  if (s.focus && s.focus.target === target) found.push(s.focus.cause);
  for (const m of s.modifiers) if (m.key === 'attack' && m.vs === target) found.push(m.cause);
  let mine = found.filter((c) => c.playId !== null);
  if (!mine.length) mine = s.modifiers.filter((m) => GENERIC.includes(m.key) && m.vs === null && m.pct > 0 && m.cause.playId !== null).map((m) => m.cause);
  let best: Cause | null = null;
  for (const c of mine) if (best === null || (c.playId ?? 0) > (best.playId ?? 0)) best = c;
  return best;
}

/** 守りの指示（陣地構築など）に「攻められた地域」を記録する */
export function creditThreat(ctx: Ctx, region: RegionId): void {
  for (const m of cs(ctx, ctx.w.player).modifiers) {
    if ((m.key !== 'defense' && m.key !== 'depth') || m.cause.playId === null || m.pct <= 0) continue;
    const c = creditByPlay(ctx.w, m.cause.playId);
    if (c && !c.threatened.includes(region)) c.threatened.push(region);
  }
}
