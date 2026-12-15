/** 図表: 勢力比の横棒と、勢力の推移の線 */
import './map.css';
import { dateToDay, dayToDate } from '../types.ts';
import type { StatPoint } from '../types.ts';
import type { ChartsApi } from './mapApi.ts';
import { INK, PAPER, hex, mix } from './mapGeom.ts';

const NS = 'http://www.w3.org/2000/svg';
const el = (tag: string, cls: string, text = ''): HTMLElement => {
  const d = document.createElement(tag);
  d.className = cls;
  d.textContent = text;
  return d;
};
function svg(tag: string, attrs: Record<string, string | number>, text = ''): SVGElement {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  e.textContent = text;
  return e;
}
const num = (v: number): string => (v >= 100 || Number.isInteger(v) ? Math.round(v).toLocaleString('ja-JP') : v.toFixed(1));

/** 紙の上で線として見える濃さ（明度差 3:1）まで、墨へ寄せる */
function lineColor(c: string): string {
  const lum = (h: string): number => {
    const [r, g, b] = hex(h).map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)) as [number, number, number];
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const paper = lum(PAPER) + 0.05;
  let out = c;
  for (let t = 0.1; t < 0.8 && paper / (lum(out) + 0.05) < 3; t += 0.1) out = mix(c, INK, t);
  return out;
}

/** 目盛りの間隔を 1・2・5 の並びから選ぶ */
function niceStep(max: number, ticks: number): number {
  const raw = max / ticks, p = 10 ** Math.floor(Math.log10(raw));
  return ([1, 2, 5].find((m) => m * p >= raw) ?? 10) * p;
}

export const charts: ChartsApi = {
  powerBars(rows) {
    const root = el('div', 'tk-chart tk-bars');
    const max = Math.max(1e-6, ...rows.map((r) => r.value));
    for (const r of rows) {
      const row = el('div', r.self ? 'tk-bars-row is-self' : 'tk-bars-row');
      const track = el('div', 'tk-bars-track'), fill = el('div', 'tk-bars-fill');
      fill.style.width = `${Math.max(0, r.value / max) * 100}%`;
      fill.style.background = r.color;
      track.append(fill);
      row.append(el('div', 'tk-bars-name', r.label), track, el('div', 'tk-bars-value', num(r.value)));
      root.append(row);
    }
    return root;
  },

  powerLines(log, data, countries, size) {
    const root = el('div', 'tk-chart tk-lines');
    const { width, height } = size;
    root.style.width = `${width}px`;
    root.style.height = `${height}px`;
    const series = countries.flatMap((id) => {
      const def = data.countries.find((c) => c.id === id);
      return def && log.some((p) => p.power[id] !== undefined) ? [{ id, name: def.name, color: lineColor(def.color) }] : [];
    });
    const first = log[0], last = log[log.length - 1];
    if (!first || !last || first.day === last.day || !series.length) {
      root.classList.add('tk-chart-empty');
      root.textContent = '推移の記録はまだありません';
      return root;
    }

    const top = Math.max(1, ...log.flatMap((p) => series.map((s) => p.power[s.id] ?? 0)));
    const step = niceStep(top, height < 160 ? 2 : 4);
    const yMax = Math.ceil(top / step) * step;
    const m = { t: 10, b: 22, l: 12 + num(yMax).length * 7, r: 14 + Math.max(...series.map((s) => s.name.length)) * 12 };
    const pw = Math.max(10, width - m.l - m.r), ph = Math.max(10, height - m.t - m.b);
    const X = (d: number): number => m.l + ((d - first.day) / (last.day - first.day)) * pw;
    const Y = (v: number): number => m.t + ph - (v / yMax) * ph;
    const s = svg('svg', { width, height, role: 'img', 'aria-label': '勢力の推移' });

    for (let v = 0; v <= yMax + 1e-9; v += step) {
      s.append(
        svg('line', { x1: m.l, x2: m.l + pw, y1: Y(v), y2: Y(v), stroke: '#b9aa8a', 'stroke-width': v === 0 ? 1.2 : 0.6 }),
        svg('text', { x: m.l - 6, y: Y(v) + 4, 'text-anchor': 'end' }, num(v)),
      );
    }
    // 年の目盛り。狭ければ数字を間引く
    const y0 = dayToDate(first.day).y, y1 = dayToDate(last.day).y;
    const ticks = Array.from({ length: y1 - y0 + 1 }, (_, i) => ({ y: y0 + i, day: dateToDay(`${y0 + i}-01-01`) }))
      .filter((t) => t.day >= first.day && t.day <= last.day);
    const every = Math.max(1, Math.ceil(40 / (pw / ((last.day - first.day) / 365.25))));
    ticks.forEach((t, i) => {
      s.append(svg('line', { x1: X(t.day), x2: X(t.day), y1: m.t + ph, y2: m.t + ph + 4, stroke: '#5f5545' }));
      if (i % every === 0) s.append(svg('text', { x: X(t.day), y: height - 5, 'text-anchor': 'middle' }, String(t.y)));
    });

    const ends: { name: string; color: string; x: number; y: number; ly: number }[] = [];
    for (const c of series) {
      let d = '', pen = false, end: StatPoint = first;
      for (const p of log) {
        const v = p.power[c.id];
        // 記録のない月（滅亡など）で線を切る
        if (v === undefined) { pen = false; continue; }
        d += `${pen ? 'L' : 'M'}${X(p.day).toFixed(1)},${Y(v).toFixed(1)}`;
        pen = true;
        end = p;
      }
      const line = { d, fill: 'none', 'stroke-linejoin': 'round', 'stroke-linecap': 'round' };
      s.append(svg('path', { ...line, stroke: PAPER, 'stroke-width': 4 }), svg('path', { ...line, stroke: c.color, 'stroke-width': 2 }));
      const y = Y(end.power[c.id] ?? 0);
      ends.push({ name: c.name, color: c.color, x: X(end.day), y, ly: y });
    }
    // 線の端の国名: 上から順に間をあけ、下へはみ出したら押し戻す
    ends.sort((a, b) => a.y - b.y);
    const gap = Math.min(14, (ph + 8) / ends.length);
    ends.forEach((e, i) => { if (i) e.ly = Math.max(e.ly, ends[i - 1]!.ly + gap); });
    for (let i = ends.length - 1, limit = m.t + ph; i >= 0; i--, limit -= gap) ends[i]!.ly = Math.min(ends[i]!.ly, limit);
    const lx = m.l + pw + 12;
    for (const e of ends) {
      s.append(
        svg('path', { d: `M${e.x + 3},${e.y}L${lx - 2},${e.ly}`, stroke: e.color, fill: 'none', opacity: e.x < m.l + pw - 2 ? 0.45 : 1 }),
        svg('circle', { cx: e.x, cy: e.y, r: 3, fill: e.color, stroke: PAPER }),
        svg('text', { x: lx, y: e.ly + 4, class: 'tk-lines-end' }, e.name),
      );
    }

    const cursor = svg('line', { y1: m.t, y2: m.t + ph, stroke: INK, 'stroke-dasharray': '3 2', visibility: 'hidden' });
    const dots = svg('g', {});
    s.append(cursor, dots);
    const tip = el('div', 'tk-lines-tip');
    tip.hidden = true;
    root.append(s, tip);

    root.addEventListener('pointermove', (ev) => {
      const box = root.getBoundingClientRect();
      const px = ((ev.clientX - box.left) * width) / (box.width || width);
      const day = first.day + ((px - m.l) / pw) * (last.day - first.day);
      let p = first;
      for (const q of log) if (Math.abs(q.day - day) < Math.abs(p.day - day)) p = q;
      const x = X(p.day), date = dayToDate(p.day);
      cursor.setAttribute('x1', String(x));
      cursor.setAttribute('x2', String(x));
      cursor.setAttribute('visibility', 'visible');
      const rows = series
        .flatMap((c) => { const v = p.power[c.id]; return v === undefined ? [] : [{ ...c, v }]; })
        .sort((a, b) => b.v - a.v);
      dots.replaceChildren(...rows.map((r) => svg('circle', { cx: x, cy: Y(r.v), r: 3.5, fill: r.color, stroke: PAPER, 'stroke-width': 1.5 })));
      tip.replaceChildren(el('b', '', `${date.y}年${date.m}月${date.d}日`), ...rows.map((r) => {
        const line = el('span', ''), key = el('i', '');
        key.style.background = r.color;
        line.append(key, r.name, el('em', '', num(r.v)));
        return line;
      }));
      tip.hidden = false;
      const w = tip.offsetWidth;
      tip.style.left = `${x + 12 + w > width ? Math.max(0, x - 12 - w) : x + 12}px`;
      tip.style.top = `${m.t}px`;
    });
    root.addEventListener('pointerleave', () => {
      tip.hidden = true;
      cursor.setAttribute('visibility', 'hidden');
      dots.replaceChildren();
    });
    return root;
  },
};
