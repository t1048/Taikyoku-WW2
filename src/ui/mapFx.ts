/** Canvas ②: 前線の脈動、攻勢の矢印、一度きりの演出。動くものがある間だけ毎フレーム描く */
import type { CountryId, FrontView, MapFx, RegionId } from '../types.ts';
import { BLUE, INK, PAPER, RED, SANS, SERIF, clamp, grainRandom, hatchPattern, isWrap, rgba, screenTransform, toScreen, worldTransform } from './mapGeom.ts';
import type { MapGeom, MapState, Pt, View } from './mapGeom.ts';

const FRONT = '#c23a20';
const MAX_ARROWS = 24;
const MAX_FX = 40;
/** 内戦の火花。画面上の px。毎フレーム新しい配列は作らない */
const SPARK_OX = [0, 6, -5];
const SPARK_OY = [0, -4, 5];

type Side = 'own' | 'enemy' | 'other';
const SIDE_COLOR: Record<Side, string> = { own: RED, enemy: BLUE, other: '#4a443a' };

export interface Relations {
  atWar(a: number, b: number): boolean;
  /** プレイヤーから見た側 */
  side(attacker: number, defender: number): Side;
}

interface Arrow {
  from: number;
  to: number;
  attacker: number;
  sea: boolean;
  wrap: boolean;
  side: Side;
  focus: boolean;
  intensity: number;
  target: number;
  shown: number;
  alpha: number;
  alive: boolean;
}

interface Fx {
  kind: 'bleed' | 'stamp' | 'landing' | 'war' | 'peace';
  start: number;
  dur: number;
  regions: number[];
  /** bleed: 変わる前の支配・所有と新しい支配。war / peace: 国の添字。landing: 攻め手 */
  countries: number[];
  origin: Pt;
  reach: number;
  blob: number[];
}

/** 両端をまたぐときは、相手を地図の外側に置いた座標にして 2 回描く */
function arc(g: MapGeom, a: Pt, b: Pt, wrap: boolean, bulge: number): { p: Pt; c: Pt; q: Pt; shifts: number[] } {
  let q = b, shifts = [0];
  if (wrap) {
    const d = a[0] < b[0] ? -g.width : g.width;
    q = [b[0] + d, b[1]];
    shifts = [0, -d];
  }
  const dx = q[0] - a[0], dy = q[1] - a[1];
  return { p: a, c: [a[0] + dx / 2 + dy * bulge, a[1] + dy / 2 - dx * bulge], q, shifts };
}
/** 海の弧は北（上）へふくらませる */
const northward = (a: Pt, b: Pt, wrap: boolean): number => ((b[0] >= a[0]) !== wrap ? 1 : -1);

const along = (p: Pt, c: Pt, q: Pt, t: number): Pt => {
  const u = 1 - t;
  return [u * u * p[0] + 2 * u * t * c[0] + t * t * q[0], u * u * p[1] + 2 * u * t * c[1] + t * t * q[1]];
};
const easeOut = (t: number): number => 1 - (1 - t) ** 3;

let stampArt: HTMLCanvasElement | null = null;
/** 朱の角印「陥落」。かすれは決まった形 */
function stamp(): HTMLCanvasElement {
  if (stampArt) return stampArt;
  const n = 192, t = document.createElement('canvas');
  t.width = t.height = n;
  const c = t.getContext('2d')!;
  c.fillStyle = 'rgba(244,234,212,.9)';
  c.fillRect(8, 8, n - 16, n - 16);
  c.strokeStyle = c.fillStyle = '#b8291a';
  c.lineWidth = 11;
  c.strokeRect(13, 13, n - 26, n - 26);
  c.lineWidth = 2.5;
  c.strokeRect(25, 25, n - 50, n - 50);
  c.font = `700 72px ${SERIF}`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  for (const [ch, y] of [['陥', 62], ['落', 134]] as const) { c.fillText(ch, n / 2, y); c.strokeText(ch, n / 2, y); }
  const rnd = grainRandom(77);
  c.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 220; i++) {
    c.globalAlpha = 0.25 + rnd() * 0.5;
    c.beginPath();
    c.arc(rnd() * n, rnd() * n, 0.6 + rnd() * 1.9, 0, 7);
    c.fill();
  }
  return (stampArt = t);
}

export class FxLayer {
  private readonly g: MapGeom;
  private readonly st: MapState;
  private arrows = new Map<string, Arrow>();
  private fronts: { path: Path2D; intensity: number }[] = [];
  private active: Fx[] = [];
  private last = 0;
  private readonly tagged = new Map<number, { text: string; color: string; alpha: number }>();
  pace = 1;
  reduced = false;
  /** 上陸の色分け。関係を知っている map.ts が入れる */
  landingSide: (by: number) => Side = () => 'other';
  /** スペイン内戦の火花。-1 で消す。マドリード、セビリア */
  private civilA = -1;
  private civilB = -1;

  constructor(g: MapGeom, st: MapState) {
    this.g = g;
    this.st = st;
  }

  clear(): void {
    this.arrows.clear();
    this.fronts = [];
    this.active = [];
  }

  /** 次のフレームも描く必要があるか */
  get moving(): boolean {
    if (this.active.length) return true;
    if (this.civilA >= 0 && !this.reduced) return true;
    if (this.fronts.length && !this.reduced) return true;
    for (const a of this.arrows.values()) if (!a.alive || a.alpha < 1 || Math.abs(a.shown - a.target) > 0.004) return true;
    return false;
  }

  /** 内戦の火花。どちらかが -1 なら消す */
  setCivilWar(madrid: number, seville: number): void {
    this.civilA = madrid;
    this.civilB = seville;
  }

  setFronts(views: FrontView[], rel: Relations): void {
    const { g, st } = this;
    const heat = new Map<string, number>();
    const pair = (a: number, b: number): string => (a < b ? `${a}|${b}` : `${b}|${a}`);
    const usable: { v: FrontView; from: number; to: number; attacker: number; key: string; side: Side }[] = [];
    for (const v of views) {
      const from = g.regionIndex.get(v.from), to = g.regionIndex.get(v.to);
      const attacker = g.countryIndex.get(v.attacker), defender = g.countryIndex.get(v.defender);
      if (from === undefined || to === undefined || attacker === undefined || defender === undefined) continue;
      if (!v.sea) heat.set(pair(from, to), Math.max(heat.get(pair(from, to)) ?? 0, clamp(v.intensity, 0, 1)));
      if (v.advancing) usable.push({ v, from, to, attacker, key: `${from}>${to}`, side: rel.side(attacker, defender) });
    }

    // 熱さを 4 段にまとめ、線の本数に関わらず描く回数を一定にする
    const steps: (Path2D | null)[] = [null, null, null, null];
    for (const b of g.inner) {
      if (!rel.atWar(st.control[b.a]!, st.control[b.b]!)) continue;
      const i = Math.min(3, Math.floor((heat.get(pair(b.a, b.b)) ?? 0) * 4));
      (steps[i] ??= new Path2D()).addPath(b.path);
    }
    this.fronts = steps.flatMap((path, i) => (path ? [{ path, intensity: i / 3 }] : []));

    const weight = (u: (typeof usable)[number]): number =>
      (u.v.byPlayerFocus ? 4 : 0) + (u.side !== 'other' ? 2 : 0) + clamp(u.v.intensity, 0, 1);
    usable.sort((p, q) => weight(q) - weight(p));
    const keep = new Set<string>();
    for (const u of usable) {
      if (keep.size >= MAX_ARROWS) break;
      if (keep.has(u.key)) continue;
      keep.add(u.key);
      const target = clamp(u.v.progress, 0, 1);
      const old = this.arrows.get(u.key);
      this.arrows.set(u.key, {
        from: u.from, to: u.to, attacker: u.attacker, sea: u.v.sea, wrap: isWrap(g, u.from, u.to),
        side: u.side, focus: u.v.byPlayerFocus, intensity: clamp(u.v.intensity, 0, 1), target,
        shown: this.reduced ? target : old?.shown ?? target * 0.5,
        alpha: this.reduced ? 1 : old?.alpha ?? 0,
        alive: true,
      });
    }
    for (const [key, a] of this.arrows) {
      if (keep.has(key)) continue;
      if (this.reduced) this.arrows.delete(key);
      else a.alive = false;
    }
  }

  /** shown* は直前に画面へ出ていた支配・所有。update と playFx のどちらが先でも正しく滲む */
  start(list: MapFx[], now: number, shownControl: number[], shownOwner: number[]): void {
    const { g, st } = this;
    const k = this.pace >= 4 ? 0.5 : 1;
    const R = (id: RegionId): number => g.regionIndex.get(id) ?? -1;
    const C = (id: CountryId): number => g.countryIndex.get(id) ?? -1;
    const make = (kind: Fx['kind'], dur: number, regions: number[], countries: number[]): Fx =>
      ({ kind, start: now, dur: dur * k, regions, countries, origin: [0, 0], reach: 0, blob: [] });
    const bleed = (r: number, from: number, owner: number, by: number): void => {
      if (this.reduced || r < 0 || from < 0) return;
      const f = make('bleed', 600, [r], [from, owner, by]);
      const [x0, y0, x1, y1] = g.bbox[r]!;
      f.origin = this.entry(r, by);
      f.reach = Math.max(...[x0, x1].flatMap((x) => [y0, y1].map((y) => Math.hypot(x - f.origin[0], y - f.origin[1]))));
      const rnd = grainRandom(r * 7919 + 13);
      f.blob = Array.from({ length: 20 }, () => 0.84 + rnd() * 0.3);
      this.active = this.active.filter((o) => o.kind !== 'bleed' || o.regions[0] !== r);
      this.active.push(f);
    };
    for (const e of list) {
      switch (e.fx) {
        case 'capture': {
          const r = R(e.region);
          if (r >= 0) bleed(r, C(e.from), shownOwner[r]!, C(e.by));
          break;
        }
        case 'transfer':
          for (const id of e.regions) {
            const r = R(id);
            if (r < 0 || (shownControl[r] === st.control[r] && shownOwner[r] === st.owner[r])) continue;
            bleed(r, shownControl[r]!, shownOwner[r]!, C(e.to));
          }
          break;
        case 'capitalFall':
          if (R(e.region) >= 0) this.active.push(make('stamp', 3000, [R(e.region)], []));
          break;
        case 'landing':
          if (R(e.from) >= 0 && R(e.to) >= 0) this.active.push(make('landing', 1800, [R(e.from), R(e.to)], [C(e.by)]));
          break;
        case 'war':
          if (C(e.a) >= 0 && C(e.b) >= 0) this.active.push(make('war', 1600, [], [C(e.a), C(e.b)]));
          break;
        case 'peace':
          this.active.push(make('peace', 1500, [], e.countries.map(C).filter((c) => c >= 0)));
      }
    }
    // あふれたら、古い占領 → 宣戦・講和の順に捨てる。首都陥落と上陸は残す
    for (const kinds of [['bleed'], ['war', 'peace']]) {
      while (this.active.length > MAX_FX) {
        const i = this.active.findIndex((f) => kinds.includes(f.kind));
        if (i < 0) break;
        this.active.splice(i, 1);
      }
    }
  }

  /** 攻めた側と接する境界のうち、いちばん長い線の中ほど。接していなければ地域の中央 */
  private entry(r: number, by: number): Pt {
    let best: Pt = this.g.labels[r]!, length = 0;
    for (const b of this.g.inner) {
      const other = b.a === r ? b.b : b.b === r ? b.a : -1;
      if (other >= 0 && this.st.control[other] === by && b.length > length) { best = b.mid; length = b.length; }
    }
    return best;
  }

  draw(ctx: CanvasRenderingContext2D, v: View, now: number): void {
    const dt = clamp(now - this.last, 0, 100);
    this.last = now;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    this.active = this.active.filter((f) => now - f.start < f.dur);
    const civil = this.civilA >= 0 && this.civilB >= 0;
    const busy = this.active.length > 0 || this.arrows.size > 0 || this.fronts.length > 0;
    if (!busy && !civil) return;
    if (!busy) { this.drawCivil(ctx, v, now); return; }
    ctx.save();
    worldTransform(ctx, v);
    ctx.beginPath();
    ctx.rect(0, 0, this.g.width, this.g.height);
    ctx.clip();
    ctx.lineJoin = 'round';

    const each = (kind: Fx['kind'], f: (fx: Fx, t: number) => void): void => {
      for (const a of this.active) if (a.kind === kind) f(a, clamp((now - a.start) / a.dur, 0, 1));
      ctx.globalAlpha = 1;
    };
    each('bleed', (f, t) => this.drawBleed(ctx, v, f, t));
    each('peace', (f, t) => this.drawPeace(ctx, v, f, t));
    this.drawFronts(ctx, v, now);
    const order = (a: Arrow): number => (a.side !== 'other' ? 1 : 0) + (a.focus ? 2 : 0);
    this.tagged.clear();
    for (const [key, a] of [...this.arrows].sort((p, q) => order(p[1]) - order(q[1]))) {
      a.shown = this.reduced ? a.target : a.shown + (a.target - a.shown) * (1 - Math.exp(-dt / (this.pace >= 4 ? 110 : 220)));
      a.alpha = this.reduced ? Number(a.alive) : a.alive ? Math.min(1, a.alpha + dt / 220) : a.alpha - dt / 280;
      if (a.alpha <= 0 && !a.alive) { this.arrows.delete(key); continue; }
      this.drawArrow(ctx, v, a);
    }
    for (const [from, t] of this.tagged) this.drawTag(ctx, v, from, t.text, t.color, t.alpha);
    ctx.globalAlpha = 1;
    each('war', (f, t) => this.drawWar(ctx, v, f, t));
    each('landing', (f, t) => this.drawLanding(ctx, v, f, t));
    ctx.restore();
    screenTransform(ctx, v);
    each('stamp', (f) => this.drawStamp(ctx, v, f, now));
    if (civil) this.drawCivil(ctx, v, now);
  }

  /** 都市の上に小さな火花。前線の線には重ねない。4 倍では点を 1 つにする */
  private drawCivil(ctx: CanvasRenderingContext2D, v: View, now: number): void {
    const n = this.pace >= 4 ? 1 : SPARK_OX.length;
    const label = v.zoom >= 1.8;
    ctx.save();
    screenTransform(ctx, v);
    this.drawSpark(ctx, v, this.civilA, n, now, label);
    this.drawSpark(ctx, v, this.civilB, n, now, false);
    ctx.restore();
  }

  private drawSpark(ctx: CanvasRenderingContext2D, v: View, r: number, n: number, now: number, label: boolean): void {
    const p = this.g.labels[r];
    if (!p) return;
    const [x, y] = toScreen(v, p);
    ctx.fillStyle = FRONT;
    for (let i = 0; i < n; i++) {
      const wave = this.reduced ? 0.9 : 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(now / 260 + i * 2.2));
      ctx.globalAlpha = wave;
      ctx.beginPath();
      ctx.arc(x + SPARK_OX[i]!, y + SPARK_OY[i]!, i === 0 ? 2.6 : 1.6, 0, Math.PI * 2);
      ctx.fill();
    }
    if (!label) return;
    ctx.globalAlpha = 0.95;
    ctx.font = `600 11px ${SANS}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#f6f0e2';
    ctx.strokeText('内戦中', x, y - 7);
    ctx.fillStyle = '#6a2c1e';
    ctx.fillText('内戦中', x, y - 7);
  }

  private drawBleed(ctx: CanvasRenderingContext2D, v: View, f: Fx, t: number): void {
    const { g } = this, r = f.regions[0]!, px = 1 / v.s;
    const path = g.paths[r]!;
    const [from, owner, by] = f.countries as [number, number, number];
    const radius = easeOut(t) * f.reach * 1.22 + 2 * px;
    const n = f.blob.length;
    const pt = (i: number): Pt => {
      const a = (i / n) * Math.PI * 2, d = radius * f.blob[i % n]!;
      return [f.origin[0] + Math.cos(a) * d, f.origin[1] + Math.sin(a) * d];
    };
    const mid = (i: number): Pt => {
      const p = pt(i), q = pt(i + 1);
      return [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    };
    const spot = new Path2D();
    spot.moveTo(...mid(n - 1));
    for (let i = 0; i < n; i++) spot.quadraticCurveTo(...pt(i), ...mid(i));
    spot.closePath();

    ctx.save();
    ctx.clip(path, 'evenodd');
    ctx.save();
    // まだ届いていない所に、変わる前の色を重ねておく
    const outside = new Path2D();
    outside.rect(-g.width, -g.height, g.width * 3, g.height * 3);
    outside.addPath(spot);
    ctx.clip(outside, 'evenodd');
    ctx.fillStyle = g.ink[from]!.fill;
    ctx.fill(path, 'evenodd');
    if (owner !== from) {
      const p = hatchPattern(ctx, g.ink[owner]!.hatch, v);
      if (p) { ctx.globalAlpha = 0.85; ctx.fillStyle = p; ctx.fill(path, 'evenodd'); ctx.globalAlpha = 1; }
    }
    ctx.strokeStyle = rgba(INK, 0.5);
    ctx.lineWidth = 1.4 * px;
    ctx.stroke(path);
    ctx.restore();
    // にじみの縁
    if (by >= 0) {
      ctx.strokeStyle = g.ink[by]!.edge;
      ctx.globalAlpha = 0.3 * (1 - t);
      ctx.lineWidth = 11 * px;
      ctx.stroke(spot);
      ctx.globalAlpha = 0.75 * (1 - t);
      ctx.lineWidth = 3 * px;
      ctx.stroke(spot);
    }
    ctx.restore();
  }

  private drawFronts(ctx: CanvasRenderingContext2D, v: View, now: number): void {
    const px = 1 / v.s, k = clamp(0.75 + v.zoom * 0.14, 0.85, 1.6);
    ctx.lineCap = 'butt';
    this.fronts.forEach((f, i) => {
      const wave = this.reduced ? 0.5 : 0.5 + 0.5 * Math.sin((now / 1600) * Math.PI * 2 + i * 0.5);
      const w = (2 + 2.4 * f.intensity) * k * (1 + (0.1 + 0.45 * f.intensity) * (wave - 0.3));
      ctx.setLineDash([]);
      ctx.globalAlpha = 0.5 + 0.25 * f.intensity * wave;
      ctx.strokeStyle = PAPER;
      ctx.lineWidth = (w + 2.4) * px;
      ctx.stroke(f.path);
      ctx.setLineDash([7 * k * px, 3.6 * k * px]);
      ctx.globalAlpha = 0.62 + 0.38 * (f.intensity > 0 ? wave : 0.3);
      ctx.strokeStyle = FRONT;
      ctx.lineWidth = w * px;
      ctx.stroke(f.path);
    });
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
  }

  private drawArrow(ctx: CanvasRenderingContext2D, v: View, a: Arrow): void {
    const { g } = this, px = 1 / v.s;
    const A = g.labels[a.from]!, B = g.labels[a.to]!;
    const { p, c, q, shifts } = arc(g, A, B, a.wrap, a.sea ? 0.2 * northward(A, B, a.wrap) : 0.1);
    const span = Math.hypot(q[0] - p[0], q[1] - p[1]) * v.s;
    if (span < 5) return;
    const alpha = clamp(a.alpha, 0, 1);
    const color = SIDE_COLOR[a.side];
    const t0 = a.sea ? 0.04 : 0.1, t1 = 0.34 + 0.6 * a.shown;
    const length = span * (t1 - t0);
    // 付け根の半幅。先へ行くほど細く、矢じりでまた開く
    const weight = (0.75 + 0.5 * a.intensity) * (a.focus ? 1.45 : 1) * (a.side === 'other' ? 0.72 : 1);
    const half = Math.min(length * 0.3, clamp(span * 0.085, 2.4, 8) * weight) * px;
    const head = Math.min(half * 3.4, length * 0.45 * px);
    const tb = t1 - (t1 - t0) * clamp(head / (length * px), 0, 0.5);
    const normal = (t: number): Pt => {
      const m = along(p, c, q, t - 0.01), n = along(p, c, q, t + 0.01);
      const d = Math.hypot(n[0] - m[0], n[1] - m[1]) || 1;
      return [-(n[1] - m[1]) / d, (n[0] - m[0]) / d];
    };
    const start = a.sea ? tb - (tb - t0) * 0.04 : t0;
    const left: Pt[] = [], right: Pt[] = [];
    for (let i = 0; i <= 12; i++) {
      const t = start + ((tb - start) * i) / 12, o = along(p, c, q, t), m = normal(t);
      const w = half * (1 - 0.58 * (i / 12));
      left.push([o[0] + m[0] * w, o[1] + m[1] * w]);
      right.push([o[0] - m[0] * w, o[1] - m[1] * w]);
    }
    const neck = along(p, c, q, tb), m = normal(tb), hw = half * 1.45;
    const body = new Path2D();
    body.moveTo(...along(p, c, q, start + (a.sea ? 0 : (tb - start) * 0.12)));
    for (const o of left) body.lineTo(...o);
    body.lineTo(neck[0] + m[0] * hw, neck[1] + m[1] * hw);
    body.lineTo(...along(p, c, q, t1));
    body.lineTo(neck[0] - m[0] * hw, neck[1] - m[1] * hw);
    for (const o of right.reverse()) body.lineTo(...o);
    body.closePath();

    for (const shift of shifts) {
      ctx.save();
      ctx.translate(shift, 0);
      if (a.sea) {
        // 海の攻勢は破線の軸と矢じり
        ctx.beginPath();
        ctx.moveTo(...along(p, c, q, t0));
        for (let i = 1; i <= 24; i++) ctx.lineTo(...along(p, c, q, t0 + ((tb - t0) * i) / 24));
        ctx.lineCap = 'butt';
        ctx.strokeStyle = PAPER;
        ctx.globalAlpha = alpha * 0.7;
        ctx.lineWidth = half * 1.2 + 2.4 * px;
        ctx.stroke();
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = color;
        ctx.setLineDash([9 * px, 5 * px]);
        ctx.lineWidth = half * 1.2;
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.globalAlpha = alpha * 0.85;
      if (a.focus) {
        // 重点の攻勢: 赤い縁どりを一回り外に
        ctx.strokeStyle = color;
        ctx.lineWidth = 7 * px;
        ctx.stroke(body);
      }
      ctx.strokeStyle = PAPER;
      ctx.lineWidth = (a.focus ? 4.4 : 2.6) * px;
      ctx.stroke(body);
      if (a.side === 'enemy') {
        // 敵は縞と輪郭。色が分からなくても見分けられる
        ctx.globalAlpha = alpha * 0.95;
        ctx.fillStyle = '#c3cfdc';
        ctx.fill(body);
        const s = hatchPattern(ctx, BLUE, v, 5, 2.6);
        if (s) { ctx.fillStyle = s; ctx.fill(body); }
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.5 * px;
        ctx.stroke(body);
      } else {
        ctx.globalAlpha = alpha * (a.side === 'other' ? 0.78 : 0.92);
        ctx.fillStyle = color;
        ctx.fill(body);
      }
      ctx.restore();
    }
    if (a.side === 'other' ? v.zoom >= 3 && span > 60 : span > 34) {
      this.tagged.set(a.from, { text: g.ink[a.attacker]!.short, color, alpha });
    }
  }

  /** 攻めている国の略称の札。同じ地域から何本出ても 1 枚。都市名は下に出るので上に置く */
  private drawTag(ctx: CanvasRenderingContext2D, v: View, from: number, text: string, color: string, alpha: number): void {
    ctx.save();
    screenTransform(ctx, v);
    const [x, at] = toScreen(v, this.g.labels[from]!), y = at - 14;
    ctx.font = `700 12px ${SANS}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const w = Math.max(17, text.length * 12 + 6), h = 16;
    ctx.globalAlpha = alpha;
    ctx.fillStyle = '#f5eedd';
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.fillRect(x - w / 2, y - h / 2, w, h);
    ctx.strokeRect(x - w / 2, y - h / 2, w, h);
    ctx.fillStyle = color;
    ctx.fillText(text, x, y + 0.5);
    ctx.restore();
  }

  private drawLanding(ctx: CanvasRenderingContext2D, v: View, f: Fx, t: number): void {
    const { g } = this, px = 1 / v.s;
    const [from, to] = f.regions as [number, number];
    const A = g.labels[from]!, B = g.labels[to]!, wrap = isWrap(g, from, to);
    const { p, c, q, shifts } = arc(g, A, B, wrap, 0.24 * northward(A, B, wrap));
    const run = this.reduced ? 1 : easeOut(clamp(t / 0.42, 0, 1));
    const fade = this.reduced ? 1 : 1 - clamp((t - 0.78) / 0.22, 0, 1);
    const color = SIDE_COLOR[this.landingSide(f.countries[0]!)];
    const line = new Path2D();
    line.moveTo(...p);
    for (let i = 1; i <= 40; i++) line.lineTo(...along(p, c, q, (run * i) / 40));
    const tip = along(p, c, q, run);
    const ring = (x: number, y: number, r: number): void => {
      ctx.beginPath();
      ctx.arc(x, y, r * px, 0, 7);
    };
    for (const shift of shifts) {
      ctx.save();
      ctx.translate(shift, 0);
      ctx.globalAlpha = fade * 0.75;
      ctx.strokeStyle = PAPER;
      ctx.lineWidth = 6 * px;
      ctx.lineCap = 'round';
      ctx.stroke(line);
      ctx.globalAlpha = fade;
      ctx.strokeStyle = ctx.fillStyle = color;
      ctx.lineCap = 'butt';
      ctx.lineWidth = 3 * px;
      ctx.setLineDash([9 * px, 5 * px]);
      ctx.stroke(line);
      ctx.setLineDash([]);
      ring(tip[0], tip[1], 4.5);
      ctx.fill();
      if (this.reduced) {
        ctx.lineWidth = 2 * px;
        ring(q[0], q[1], 13);
        ctx.stroke();
      } else {
        for (const lag of [0.36, 0.52, 0.68]) {
          const u = (t - lag) / 0.32;
          if (u <= 0 || u >= 1) continue;
          ctx.globalAlpha = (1 - u) * 0.95;
          ctx.lineWidth = (3.2 - 1.8 * u) * px;
          ring(q[0], q[1], 5 + 30 * easeOut(u));
          ctx.stroke();
        }
      }
      ctx.restore();
    }
  }

  private drawWar(ctx: CanvasRenderingContext2D, v: View, f: Fx, t: number): void {
    const { g, st } = this, px = 1 / v.s;
    const [a, b] = f.countries as [number, number];
    const glow = this.reduced ? 0.7 : Math.sin(Math.PI * clamp(t / 0.75, 0, 1));
    for (const c of [a, b]) {
      ctx.strokeStyle = '#f7e9b8';
      ctx.globalAlpha = glow * 0.85;
      ctx.lineWidth = 8 * px;
      ctx.stroke(st.outline[c]!);
      ctx.strokeStyle = RED;
      ctx.globalAlpha = glow;
      ctx.lineWidth = 2.8 * px;
      ctx.stroke(st.outline[c]!);
    }
    const A = g.labels[st.capitals[a]!]!, B = g.labels[st.capitals[b]!]!, wrap = Math.abs(A[0] - B[0]) > g.width / 2;
    const { p, c, q, shifts } = arc(g, A, B, wrap, 0.08 * northward(A, B, wrap));
    const run = this.reduced ? 1 : easeOut(clamp(t / 0.4, 0, 1));
    const fade = this.reduced ? 1 : 1 - clamp((t - 0.7) / 0.3, 0, 1);
    for (const shift of shifts) {
      ctx.save();
      ctx.translate(shift, 0);
      ctx.beginPath();
      ctx.moveTo(...p);
      for (let i = 1; i <= 30; i++) ctx.lineTo(...along(p, c, q, (run * i) / 30));
      ctx.lineCap = 'round';
      ctx.strokeStyle = PAPER;
      ctx.globalAlpha = fade * 0.8;
      ctx.lineWidth = 6 * px;
      ctx.stroke();
      ctx.strokeStyle = ctx.fillStyle = RED;
      ctx.globalAlpha = fade;
      ctx.lineWidth = 2.6 * px;
      ctx.stroke();
      for (const e of run >= 1 ? [p, q] : [p]) {
        ctx.beginPath();
        ctx.arc(e[0], e[1], 5 * px, 0, 7);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  private drawPeace(ctx: CanvasRenderingContext2D, v: View, f: Fx, t: number): void {
    // 紙の色を重ねて輪郭を 1 度薄くし、元へ戻す
    const veil = this.reduced ? 0.5 : Math.sin(Math.PI * t);
    ctx.strokeStyle = PAPER;
    for (const c of f.countries) {
      ctx.globalAlpha = veil * 0.5;
      ctx.lineWidth = 12 / v.s;
      ctx.stroke(this.st.outline[c]!);
      ctx.globalAlpha = veil * 0.95;
      ctx.lineWidth = 4.5 / v.s;
      ctx.stroke(this.st.outline[c]!);
    }
  }

  private drawStamp(ctx: CanvasRenderingContext2D, v: View, f: Fx, now: number): void {
    const age = now - f.start, left = f.dur - age;
    const press = this.reduced ? 1 : clamp(age / 150, 0, 1);
    const size = clamp(40 + v.zoom * 5, 46, 66) * (1 + 0.7 * (1 - press) ** 2);
    const [x, y] = toScreen(v, this.g.labels[f.regions[0]!]!);
    ctx.save();
    ctx.globalAlpha = press * (this.reduced ? 1 : clamp(left / 450, 0, 1)) * 0.96;
    ctx.translate(x, y);
    ctx.rotate(-0.11);
    ctx.drawImage(stamp(), -size / 2, -size / 2, size, size);
    ctx.restore();
  }
}
