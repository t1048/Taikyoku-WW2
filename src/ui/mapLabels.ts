/** 国名と地域名の置き場所を決め、重ならないように描く */
import { INK, PAPER, RED, SANS, SERIF, clamp, rgba, screenTransform, tinyRadius, toScreen } from './mapGeom.ts';
import type { MapGeom, MapState, Pt, View } from './mapGeom.ts';
import { spacedText } from './mapBase.ts';

interface NameSpot {
  country: number;
  /** 首都のある、ひと続きの土地か */
  main: boolean;
  /** 地図単位。字の中心・字の高さ・字の間（字の高さの倍数） */
  x: number;
  y: number;
  size: number;
  gap: number;
  area: number;
  /** ほかの字とぶつかるときの控え。どれも自分の土地の中。大きい順 */
  spare: { x: number; y: number; size: number }[];
}
type Box = [number, number, number, number];

/** ひと続きの土地に収まる、いちばん大きい横書きの位置を格子で探す */
function findSpot(g: MapGeom, part: number[], chars: number, old: NameSpot | undefined): Omit<NameSpot, 'country' | 'main'> {
  const { cell, cols, rows, at } = g.grid;
  let x0 = cols, y0 = rows, x1 = 0, y1 = 0, area = 0;
  const inside = new Set(part);
  for (const r of part) {
    const b = g.bbox[r]!;
    x0 = Math.min(x0, Math.floor(b[0] / cell)); y0 = Math.min(y0, Math.floor(b[1] / cell));
    x1 = Math.max(x1, Math.ceil(b[2] / cell)); y1 = Math.max(y1, Math.ceil(b[3] / cell));
    area += g.area[r]!;
  }
  x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(cols, x1); y1 = Math.min(rows, y1);
  const w = x1 - x0, h = y1 - y0, W = w + 1;
  const sum = new Int32Array(W * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      if (inside.has(at[(y + y0) * cols + x + x0]!)) row++;
      sum[(y + 1) * W + x + 1] = sum[y * W + x + 1]! + row;
    }
  }
  const fits = (cx: number, cy: number, size: number, gap: number): boolean => {
    const hw = (size * ((chars - 1) * gap + 1)) / 2, hh = size * 0.55;
    const l = Math.round(cx - hw), r = Math.max(l + 1, Math.round(cx + hw));
    const t = Math.round(cy - hh), b = Math.max(t + 1, Math.round(cy + hh));
    if (l < 0 || t < 0 || r > w || b > h) return false;
    const n = sum[b * W + r]! - sum[t * W + r]! - sum[b * W + l]! + sum[t * W + l]!;
    return n >= (r - l) * (b - t) * 0.93;
  };
  const c0 = g.labels[part[0]!]!;
  let best = { x: c0[0], y: c0[1], size: cell * 0.8, gap: 1.05 };
  let score = 0;
  const step = Math.max(1, Math.floor(Math.sqrt((w * h) / 2200)));
  for (const gap of chars > 1 ? [1.05, 1.5, 2.1] : [1.05]) {
    const bonus = 1 + (gap - 1.05) * 0.28;
    for (let y = 0.5; y < h; y += step) for (let x = 0.5; x < w; x += step) {
      let size = Math.max(0.8, (score / bonus) * 1.05);
      if (!fits(x, y, size, gap)) continue;
      while (fits(x, y, size * 1.07, gap)) size *= 1.07;
      score = size * bonus;
      best = { x: (x + x0) * cell, y: (y + y0) * cell, size: size * cell, gap };
    }
  }
  const spare: NameSpot['spare'] = [];
  for (const f of [0.8, 0.6, 0.42]) {
    const size = (best.size / cell) * f, found: Pt[] = [];
    const move = Math.max(1, Math.floor(size / 2));
    for (let y = 0.5; y < h && found.length < 12; y += move) for (let x = 0.5; x < w; x += move) {
      if (found.some((q) => Math.abs(q[0] - x) < size * 1.5 && Math.abs(q[1] - y) < size * 0.9) || !fits(x, y, size, 1.05)) continue;
      found.push([x, y]);
    }
    const far = (q: Pt): number => Math.hypot((q[0] + x0) * cell - best.x, (q[1] + y0) * cell - best.y);
    found.sort((p, q) => far(p) - far(q));
    for (const q of found) spare.push({ x: (q[0] + x0) * cell, y: (q[1] + y0) * cell, size: size * cell });
  }
  // 少し広がっただけで名前が跳ばないよう、まだ収まるなら前の場所を使う
  if (old && old.size >= best.size * 0.75 && fits(old.x / cell - x0, old.y / cell - y0, old.size / cell, old.gap)) {
    return { x: old.x, y: old.y, size: old.size, gap: old.gap, area, spare };
  }
  return { ...best, area, spare };
}

export class MapLabels {
  private readonly g: MapGeom;
  private spots: NameSpot[][];

  constructor(g: MapGeom) {
    this.g = g;
    this.spots = g.countryIds.map(() => []);
  }

  /** 領土が変わった国だけ置き直す */
  rebuild(st: MapState, dirty: Set<number>): void {
    const g = this.g;
    for (const c of dirty) {
      const before = this.spots[c]!;
      const seen = new Set<number>();
      const out: NameSpot[] = [];
      st.control.forEach((cc, start) => {
        if (cc !== c || seen.has(start)) return;
        const part = [start];
        seen.add(start);
        for (let i = 0; i < part.length; i++) for (const n of g.neighbors[part[i]!]!) {
          if (st.control[n] === c && !seen.has(n)) { seen.add(n); part.push(n); }
        }
        const main = part.includes(st.capitals[c]!);
        const near = before.find((o) => o.main === main && part.some((r) => {
          const b = g.bbox[r]!;
          return o.x >= b[0] && o.x <= b[2] && o.y >= b[1] && o.y <= b[3];
        }));
        out.push({ country: c, main, ...findSpot(g, part, [...g.ink[c]!.name].length, near) });
      });
      // 首都を失っていれば、いちばん広い土地を本体とみなす
      if (out.length && !out.some((o) => o.main)) out.reduce((p, q) => (q.area > p.area ? q : p)).main = true;
      this.spots[c] = out;
    }
  }

  draw(ctx: CanvasRenderingContext2D, st: MapState, v: View, targets: Set<number> | null): void {
    const g = this.g;
    screenTransform(ctx, v);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    const taken: Box[] = [];
    const free = (b: Box): boolean => taken.every((t) => b[2] <= t[0] || b[0] >= t[2] || b[3] <= t[1] || b[1] >= t[3]);
    const visible = (b: Box): boolean => b[2] > 0 && b[0] < v.w && b[3] > 0 && b[1] < v.h;
    const left = v.tx + 2, right = v.tx + g.width * v.s - 2;
    const dim = (c: number): number => (!targets || targets.has(c) ? 1 : c === st.player ? 0.85 : 0.4);

    const capitals = new Set(st.capitals.filter((r, c) => st.control[r] === c));
    const regional = v.zoom >= 3;

    // 寄ったときは都市が主役なので印と名前を先に置く。引いたときは国名を先に置き、空いた所にだけ首都の印を打つ
    const marks: number[] = [];
    if (v.zoom >= 2) {
      g.labels.forEach((p, i) => {
        const cap = capitals.has(i);
        if (!regional && !cap) return;
        const [x, y] = toScreen(v, p);
        if (x < -80 || y < -40 || x > v.w + 80 || y > v.h + 40) return;
        marks.push(i);
        if (!regional) return;
        if (!g.tiny[i]) this.mark(ctx, x, y, cap, g.key[i]!, true, dim(st.control[i]!));
        const r = cap ? 5 : 3;
        taken.push([x - r, y - r, x + r, y + r]);
      });
    }

    const placeRegions = (major: boolean): void => {
      for (const i of marks) {
        if ((capitals.has(i) || g.key[i]!) !== major) continue;
        const name = g.regionNames[i]!;
        const size = major ? 13 : 12;
        ctx.font = `${major ? '600 ' : ''}${size}px ${SANS}`;
        const w = ctx.measureText(name).width / 2 + 2, h = size / 2 + 1;
        const [x, y] = toScreen(v, g.labels[i]!);
        const d = (g.tiny[i] ? tinyRadius(v) : capitals.has(i) ? 5 : 3) + 2;
        const at: Pt[] = [[x, y + d + h], [x, y - d - h], [x + d + w, y], [x - d - w, y], [x + d + w, y + h], [x - d - w, y - h]];
        for (const [cx, cy] of at) {
          const b: Box = [cx - w, cy - h, cx + w, cy + h];
          if (!free(b)) continue;
          taken.push(b);
          ctx.globalAlpha = dim(st.control[i]!);
          ctx.lineWidth = 3;
          ctx.strokeStyle = rgba(PAPER, 0.78);
          if (!targets || targets.has(st.control[i]!)) ctx.strokeText(name, cx, cy);
          ctx.fillStyle = INK;
          ctx.fillText(name, cx, cy);
          break;
        }
      }
    };

    if (regional) placeRegions(true);

    const names = this.spots.flat().filter((s) => s.main || s.area * 25 * v.s * v.s > 5200);
    const rank = (s: NameSpot): number =>
      (s.country === st.player && s.main ? 1e9 : 0) + (targets?.has(s.country) && s.main ? 1e8 : 0)
      + (g.ink[s.country]!.major && s.main ? 1e7 : 0) + s.area * (s.main ? 4 : 1);
    names.sort((a, b) => rank(b) - rank(a));
    for (const s of names) this.name(ctx, st, v, s, free, visible, taken, left, right, dim(s.country), !targets || targets.has(s.country));

    if (regional) placeRegions(false);
    else for (const i of marks) {
      const [x, y] = toScreen(v, g.labels[i]!);
      if (!g.tiny[i] && free([x - 4, y - 4, x + 4, y + 4])) this.mark(ctx, x, y, true, true, false, dim(st.control[i]!));
    }
    ctx.globalAlpha = 1;
  }

  private mark(ctx: CanvasRenderingContext2D, x: number, y: number, capital: boolean, key: boolean, near: boolean, alpha: number): void {
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = INK;
    ctx.fillStyle = PAPER;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(x, y, capital ? (near ? 4.5 : 3.2) : key ? 3 : 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    if (!capital && !key) return;
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.arc(x, y, capital && near ? 2 : 1.4, 0, Math.PI * 2);
    ctx.fill();
  }

  private name(
    ctx: CanvasRenderingContext2D, st: MapState, v: View, s: NameSpot,
    free: (b: Box) => boolean, visible: (b: Box) => boolean, taken: Box[], left: number, right: number, dim: number, halo: boolean,
  ): void {
    const ink = this.g.ink[s.country]!;
    const player = s.country === st.player && s.main;
    const natural = s.size * v.s;
    const width = natural * (([...ink.name].length - 1) * s.gap + 1);
    const floor = s.main && ink.major ? 13 : 12;
    let text = ink.name, size = Math.min(natural * 0.9, s.main ? 40 : 24), gap = s.gap;
    if (size < floor) {
      size = floor;
      gap = 1.02;
      // 12px では土地に収まらないとき、少しのはみ出しまでは許し、だめなら略称にする
      const slack = s.main ? (ink.major ? 1.9 : 1.2) : 1;
      if (text.length * size > width * slack) {
        text = ink.short;
        if (text.length * size > width * slack * (ink.major ? 1.25 : 1) && !player) return;
      }
    } else if (natural * 0.9 > size) {
      gap = Math.min(2.6, (gap * natural * 0.9) / size);
    }
    const n = [...text].length;
    const tries: { p: Pt; z: number; gap: number }[] = [{ p: [s.x, s.y], z: size, gap }];
    for (const o of s.spare) {
      const z = Math.min(size, o.size * v.s * 0.9);
      if (z >= floor) tries.push({ p: [o.x, o.y], z, gap: 1.05 });
    }
    // 小さな国は、字ひとつ分だけずらしてみる
    if (tries.length === 1) for (const d of [-0.7, 0.7, -1.2, 1.2]) tries.push({ p: [s.x, s.y + (d * size) / v.s], z: size, gap });
    for (const { p, z, gap: g } of tries) {
      const [cx, cy] = toScreen(v, p);
      const w = (z * ((n - 1) * g + 1)) / 2 + 1, h = z * 0.56;
      const x = clamp(cx, left + w, Math.max(left + w, right - w)), y = cy;
      const b: Box = [x - w, y - h, x + w, y + h];
      if (!visible(b) || !free(b)) continue;
      taken.push(b);
      ctx.font = `${s.main ? '700 ' : ''}${z}px ${SERIF}`;
      ctx.globalAlpha = dim * (s.main ? (z > 30 ? 0.82 : 0.95) : 0.72);
      ctx.strokeStyle = rgba(PAPER, 0.6);
      ctx.lineWidth = clamp(z * 0.2, 2.6, 5);
      ctx.fillStyle = INK;
      spacedText(ctx, text, x, y, z * g, halo);
      if (player) {
        // 自国は赤鉛筆の下線
        ctx.strokeStyle = RED;
        ctx.lineWidth = clamp(z * 0.1, 1.6, 3);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(x - w + 1, y + z * 0.64);
        ctx.quadraticCurveTo(x, y + z * 0.72, x + w - 1, y + z * 0.6);
        ctx.stroke();
      }
      return;
    }
  }
}
