/** Canvas ①: 机に広げた紙、海、国の塗り、境界。変化した時と動かした時だけ描く */
import { INK, PAPER, SERIF, clamp, grainRandom, hatchPattern, screenTransform, tinyRadius, toScreen, worldTransform } from './mapGeom.ts';
import type { MapGeom, MapState, Pt, View } from './mapGeom.ts';

const SEA = '#bccac4';
const SEA_LINE = '#94a8a2';
const SEA_TEXT = '#627a73';
const LINE = '#b9aa8a';

const miller = (lat: number): number => 1.25 * Math.log(Math.tan(Math.PI / 4 + (0.4 * lat * Math.PI) / 180));
const mapX = (lon: number): number => ((lon + 390) % 360) * 10;
const mapY = (lat: number): number => ((miller(78) - miller(lat)) * 1800) / Math.PI;

/** 名前、経度、緯度、字の大きさ（地図単位）、字の間、出し始める倍率 */
const SEAS: [string, number, number, number, number, number][] = [
  ['太平洋', -168, 12, 62, 2.6, 0],
  ['南太平洋', -135, -32, 44, 2.1, 0],
  ['インド洋', 78, -24, 48, 1.7, 0],
  ['南大西洋', -10, -24, 34, 1.5, 0],
  ['北大西洋', -50, 38, 38, 1.6, 0],
  ['地中海', 18.5, 34.6, 10, 1.5, 2.6],
  ['北海', 3.2, 56.4, 10, 1.3, 3],
  ['日本海', 134.5, 40, 12, 1.2, 2.6],
  ['南シナ海', 114, 14, 14, 1.2, 2.2],
  ['カリブ海', -75, 15, 13, 1.3, 2.2],
  ['ベーリング海', -178, 58, 15, 1.2, 2.2],
];

let grain: HTMLCanvasElement | null = null;
/** 紙の繊維と水彩のむら。ごく薄く */
function grainTile(): HTMLCanvasElement {
  if (grain) return grain;
  const n = 640, rnd = grainRandom(1936);
  const t = document.createElement('canvas');
  t.width = t.height = n;
  const c = t.getContext('2d')!;
  // 端がつながるよう、はみ出す分は反対側にも描く
  const around = (x: number, y: number, r: number, f: (x: number, y: number) => void): void => {
    for (const dx of [-n, 0, n]) for (const dy of [-n, 0, n]) {
      if (x + dx > -r && x + dx < n + r && y + dy > -r && y + dy < n + r) f(x + dx, y + dy);
    }
  };
  for (let i = 0; i < 90; i++) {
    const r = 30 + rnd() * 90, tone = rnd() < 0.5 ? '255,250,232' : '90,70,40';
    const a = 0.012 + rnd() * 0.018;
    around(rnd() * n, rnd() * n, r, (x, y) => {
      const g = c.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `rgba(${tone},${a})`);
      g.addColorStop(1, `rgba(${tone},0)`);
      c.fillStyle = g;
      c.fillRect(x - r, y - r, r * 2, r * 2);
    });
  }
  for (let i = 0; i < 6000; i++) {
    c.fillStyle = rnd() < 0.5 ? 'rgba(255,252,240,.10)' : 'rgba(60,45,20,.07)';
    c.fillRect(rnd() * n, rnd() * n, 1 + rnd() * 2.2, 1);
  }
  return (grain = t);
}

/** 字間を空けて 1 行を中央揃えで描く */
export function spacedText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, step: number, stroke: boolean): void {
  const chars = [...text];
  let cx = x - ((chars.length - 1) * step) / 2;
  for (const ch of chars) {
    if (stroke) ctx.strokeText(ch, cx, y);
    ctx.fillText(ch, cx, y);
    cx += step;
  }
}

function drawSheet(ctx: CanvasRenderingContext2D, g: MapGeom, v: View): void {
  screenTransform(ctx, v);
  ctx.fillStyle = '#3a332a';
  ctx.fillRect(0, 0, v.w, v.h);
  const [x0, y0] = toScreen(v, [0, 0]);
  const w = g.width * v.s, h = g.height * v.s, m = 24;
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,.45)';
  ctx.shadowBlur = 18 * v.dpr;
  ctx.shadowOffsetY = 5 * v.dpr;
  ctx.fillStyle = PAPER;
  ctx.fillRect(x0 - m, y0 - m, w + m * 2, h + m * 2);
  ctx.restore();
  // 図郭: 細い線と、10 度ごとに白黒が替わる目盛りの帯
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(x0 - 11, y0 - 11, w + 22, h + 22);
  ctx.lineWidth = 0.75;
  ctx.strokeRect(x0 - 7.5, y0 - 7.5, w + 15, h + 15);
  ctx.fillStyle = INK;
  const step = 100 * v.s;
  for (let i = 0; i < 36; i += 2) {
    ctx.fillRect(x0 + i * step, y0 - 6, step, 4);
    ctx.fillRect(x0 + i * step, y0 + h + 2, step, 4);
  }
  for (let y = 0, i = 0; y < g.height; y += 100, i++) {
    if (i % 2) continue;
    const len = Math.min(100, g.height - y) * v.s;
    ctx.fillRect(x0 - 6, y0 + y * v.s, 4, len);
    ctx.fillRect(x0 + w + 2, y0 + y * v.s, 4, len);
  }
}

function drawSea(ctx: CanvasRenderingContext2D, g: MapGeom, v: View): void {
  const px = 1 / v.s;
  ctx.fillStyle = SEA;
  ctx.fillRect(0, 0, g.width, g.height);
  // 経緯線
  ctx.strokeStyle = SEA_LINE;
  ctx.globalAlpha = 0.5;
  ctx.lineWidth = 0.6 * px;
  ctx.beginPath();
  for (let x = 150; x < g.width; x += 150) { ctx.moveTo(x, 0); ctx.lineTo(x, g.height); }
  for (let lat = 75; lat >= -45; lat -= 15) { ctx.moveTo(0, mapY(lat)); ctx.lineTo(g.width, mapY(lat)); }
  ctx.stroke();
  // 岸に沿う水の線（古い海図のにじみ）
  const k = clamp(Math.sqrt(v.zoom), 1, 2.2);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  for (const [w, a, c] of [[17, 0.16, '#dfe5da'], [10, 0.22, '#e6eadd'], [5, 0.34, '#eef0e2']] as const) {
    ctx.globalAlpha = a;
    ctx.strokeStyle = c;
    ctx.lineWidth = w * k * px;
    ctx.stroke(g.coast);
  }
  ctx.globalAlpha = 1;
}

function drawSeaNames(ctx: CanvasRenderingContext2D, v: View): void {
  screenTransform(ctx, v);
  ctx.fillStyle = SEA_TEXT;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const [name, lon, lat, size, gap, from] of SEAS) {
    if (v.zoom < from) continue;
    const px = clamp(size * v.s, 12, 46);
    const [x, y] = toScreen(v, [mapX(lon), mapY(lat)]);
    ctx.save();
    ctx.translate(x, y);
    ctx.transform(1, 0, -0.2, 1, 0, 0);
    ctx.font = `${px}px ${SERIF}`;
    ctx.globalAlpha = px > 30 ? 0.6 : 0.9;
    spacedText(ctx, name, 0, 0, px * gap, false);
    ctx.restore();
  }
}

export function drawBase(ctx: CanvasRenderingContext2D, g: MapGeom, st: MapState, v: View): void {
  drawSheet(ctx, g, v);
  ctx.save();
  worldTransform(ctx, v);
  ctx.beginPath();
  ctx.rect(0, 0, g.width, g.height);
  ctx.clip();
  drawSea(ctx, g, v);
  drawSeaNames(ctx, v);
  worldTransform(ctx, v);
  const px = 1 / v.s;
  const k = clamp(Math.sqrt(v.zoom), 1, 2.4);

  // 国の塗り。縁に絵の具がたまったように、内側だけ濃くする
  const present = new Set(st.control);
  for (const c of present) {
    const ink = g.ink[c]!;
    ctx.fillStyle = ink.fill;
    ctx.fill(st.area[c]!, 'evenodd');
  }
  for (const h of st.hatch) {
    const p = hatchPattern(ctx, g.ink[h.owner]!.hatch, v);
    if (p) { ctx.globalAlpha = 0.85; ctx.fillStyle = p; ctx.fill(h.path, 'evenodd'); }
  }
  for (const c of present) {
    ctx.save();
    ctx.clip(st.area[c]!, 'evenodd');
    ctx.strokeStyle = g.ink[c]!.edge;
    ctx.globalAlpha = 0.2;
    ctx.lineWidth = 9 * k * px;
    ctx.stroke(st.outline[c]!);
    ctx.globalAlpha = 0.34;
    ctx.lineWidth = 3.6 * k * px;
    ctx.stroke(st.outline[c]!);
    ctx.restore();
  }

  // 境界: 地域はごく細く、国境は太く
  ctx.strokeStyle = INK;
  ctx.globalAlpha = clamp(0.14 + v.zoom * 0.07, 0.16, 0.42);
  ctx.lineWidth = 0.7 * px;
  ctx.stroke(st.inner);
  ctx.globalAlpha = 0.6;
  ctx.lineWidth = 0.8 * px;
  ctx.stroke(g.coast);
  ctx.globalAlpha = 0.88;
  ctx.lineWidth = clamp(0.8 + v.zoom * 0.28, 1, 2.2) * px;
  ctx.stroke(st.national);
  if (st.player >= 0 && present.has(st.player)) {
    ctx.globalAlpha = 0.95;
    ctx.lineWidth = clamp(1.5 + v.zoom * 0.35, 1.8, 3.2) * px;
    ctx.stroke(st.outline[st.player]!);
  }
  ctx.globalAlpha = 1;

  const r = tinyRadius(v) * px;
  g.tiny.forEach((tiny, i) => {
    if (tiny) drawTiny(ctx, g.labels[i]!, r, g.ink[st.control[i]!]!.fill, px);
  });

  const paper = ctx.createPattern(grainTile(), 'repeat');
  if (paper) {
    paper.setTransform(new DOMMatrix().scale(1 / (v.s * v.dpr)));
    ctx.fillStyle = paper;
    ctx.fillRect(0, 0, g.width, g.height);
  }
  // 折り目
  for (const fx of [g.width / 3, (g.width * 2) / 3]) {
    const w = 9 * px;
    const grad = ctx.createLinearGradient(fx - w, 0, fx + w, 0);
    grad.addColorStop(0, 'rgba(42,37,30,0)');
    grad.addColorStop(0.48, 'rgba(42,37,30,.10)');
    grad.addColorStop(0.52, 'rgba(255,250,232,.20)');
    grad.addColorStop(1, 'rgba(255,250,232,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(fx - w, 0, w * 2, g.height);
  }
  ctx.restore();
  screenTransform(ctx, v);
  ctx.strokeStyle = LINE;
  ctx.lineWidth = 1;
  const [x0, y0] = toScreen(v, [0, 0]);
  ctx.strokeRect(x0, y0, g.width * v.s, g.height * v.s);
}

export function drawTiny(ctx: CanvasRenderingContext2D, p: Pt, r: number, fill: string, px: number): void {
  ctx.beginPath();
  ctx.arc(p[0], p[1], r, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.1 * px;
  ctx.stroke();
}
