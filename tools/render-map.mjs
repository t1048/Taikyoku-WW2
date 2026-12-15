// 確認用の画像（PNG）を描く: node tools/render-map.mjs <出力.png> [倍率=0.5] [x0 y0 x1 y1（地図単位の切り出し）]
// 地域を所有国の色で塗り、境界線と基点・ラベルを重ねる。リポジトリの外に出力すること。
import fs from 'node:fs';
import zlib from 'node:zlib';
import { countries } from '../src/data/countries.ts';
import { regions } from '../src/data/regions.ts';
import map from '../src/data/generated/map.json' with { type: 'json' };

const [out, scaleArg, ...crop] = process.argv.slice(2);
const S = Number(scaleArg ?? 0.5);
const [cx0, cy0, cx1, cy1] = crop.length === 4 ? crop.map(Number) : [0, 0, map.width, map.height];
const OW = Math.ceil((cx1 - cx0) * S), OH = Math.ceil((cy1 - cy0) * S);
const img = new Uint8Array(OW * OH * 3).fill(255);
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const col = new Map(countries.map((c) => [c.id, hex(c.color)]));
const owner = new Map(regions.map((r) => [r.id, r.owner]));
const put = (x, y, c) => { if (x >= 0 && y >= 0 && x < OW && y < OH) { const i = (y * OW + x) * 3; img[i] = c[0]; img[i + 1] = c[1]; img[i + 2] = c[2]; } };
// 海の色
for (let i = 0; i < OW * OH; i++) { img[3 * i] = 205; img[3 * i + 1] = 225; img[3 * i + 2] = 240; }
for (const r of map.regions) {
  const c = col.get(owner.get(r.id));
  const xsByRow = new Map();
  for (const ring of r.rings) {
    const n = ring.length / 2;
    for (let i = 0; i < n; i++) {
      const x0 = (ring[2 * i] - cx0) * S, y0 = (ring[2 * i + 1] - cy0) * S;
      const j = (i + 1) % n;
      const x1 = (ring[2 * j] - cx0) * S, y1 = (ring[2 * j + 1] - cy0) * S;
      if (y0 === y1) continue;
      const [ya, yb] = y0 < y1 ? [y0, y1] : [y1, y0];
      for (let k = Math.max(0, Math.ceil(ya - 0.5)); k <= Math.min(OH - 1, Math.ceil(yb - 0.5) - 1); k++) {
        const x = x0 + (k + 0.5 - y0) * (x1 - x0) / (y1 - y0);
        if (!xsByRow.has(k)) xsByRow.set(k, []);
        xsByRow.get(k).push(x);
      }
    }
  }
  for (const [k, xs] of xsByRow) {
    xs.sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2) for (let x = Math.max(0, Math.ceil(xs[i] - 0.5)); x <= Math.min(OW - 1, Math.ceil(xs[i + 1] - 0.5) - 1); x++) put(x, k, c);
  }
  if (r.tiny) { const [lx, ly] = r.label; for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) if (dx * dx + dy * dy <= 9) put(Math.round((lx - cx0) * S) + dx, Math.round((ly - cy0) * S) + dy, c); }
}
function line(x0, y0, x1, y1, c) {
  x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
  const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  for (;;) { put(x0, y0, c); if (x0 === x1 && y0 === y1) break; const e2 = 2 * err; if (e2 >= dy) { err += dy; x0 += sx; } if (e2 <= dx) { err += dx; y0 += sy; } }
}
for (const b of map.borders) {
  const c = b.b ? [90, 90, 90] : [40, 60, 90];
  for (let i = 0; i + 3 < b.line.length; i += 2) line((b.line[i] - cx0) * S, (b.line[i + 1] - cy0) * S, (b.line[i + 2] - cx0) * S, (b.line[i + 3] - cy0) * S, c);
}
for (const r of map.regions) { const [lx, ly] = r.label; for (let d = -1; d <= 1; d++) { put(Math.round((lx - cx0) * S) + d, Math.round((ly - cy0) * S), [200, 0, 0]); put(Math.round((lx - cx0) * S), Math.round((ly - cy0) * S) + d, [200, 0, 0]); } }
// PNG
const crcT = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
const crc = (b) => { let c = -1; for (const v of b) c = crcT[(c ^ v) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
const chunk = (t, d) => { const b = Buffer.alloc(12 + d.length); b.writeUInt32BE(d.length, 0); b.write(t, 4); Buffer.from(d).copy(b, 8); b.writeUInt32BE(crc(b.subarray(4, 8 + d.length)), 8 + d.length); return b; };
const raw = Buffer.alloc((OW * 3 + 1) * OH);
for (let y = 0; y < OH; y++) { raw[y * (OW * 3 + 1)] = 0; Buffer.from(img.buffer, y * OW * 3, OW * 3).copy(raw, y * (OW * 3 + 1) + 1); }
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(OW, 0); ihdr.writeUInt32BE(OH, 4); ihdr[8] = 8; ihdr[9] = 2;
fs.writeFileSync(out, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
console.log(out, OW, OH);
