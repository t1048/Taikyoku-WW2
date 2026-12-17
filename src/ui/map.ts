/** 地図の本体: 3 枚の Canvas、カメラ、入力、描く順番 */
import './map.css';
import type { CountryId, FrontView, MapFx, World } from '../types.ts';
import type { CreateMapView, MapHover, MapInsets } from './mapApi.ts';
import { drawBase, drawTiny } from './mapBase.ts';
import { FxLayer } from './mapFx.ts';
import type { Relations } from './mapFx.ts';
import { regimeCountries, regimeFace, spainCivilWar } from './format.ts';
import { INK, PAPER, RED, buildGeom, clamp, mix, rebuildState, rgba, tinyRadius, toScreen, worldTransform } from './mapGeom.ts';
import type { MapState, Pt, View } from './mapGeom.ts';
import { MapLabels } from './mapLabels.ts';

const ZOOM_MAX = 8;
/** 国へ寄せるときの上限 */
const ZOOM_HOME = 2.5;
/** 地図の端の外に見せる紙の余白（CSS px） */
const RIM = 22;

interface Camera {
  /** 地図 1 単位あたりの CSS px */
  s: number;
  /** 余白を除いた見える範囲の中央に来る、地図上の点 */
  cx: number;
  cy: number;
}

export const createMapView: CreateMapView = (o) => {
  const geom = buildGeom(o.data);
  const n = geom.countryIds.length;
  const C = (id: CountryId): number => geom.countryIndex.get(id) ?? -1;

  const root = document.createElement('div');
  root.className = 'tk-map is-movable';
  const layer = (): CanvasRenderingContext2D => {
    const ctx = document.createElement('canvas').getContext('2d');
    if (!ctx) throw new Error('Canvas が使えません');
    root.append(ctx.canvas);
    return ctx;
  };
  const base = layer(), fxCtx = layer(), top = layer();
  o.host.append(root);

  const initial = o.data.regions.map((r) => C(r.owner));
  const capitals = o.data.countries.map((c) => geom.regionIndex.get(c.capital) ?? 0);
  const state: MapState = {
    control: initial.slice(), owner: initial.slice(), capitals: capitals.slice(), player: -1,
    area: [], outline: [], inner: new Path2D(), national: new Path2D(), hatch: [],
  };
  const labels = new MapLabels(geom);
  const fx = new FxLayer(geom, state);
  const faceIds = regimeCountries();
  const baseInk = new Map<number, { fill: string; edge: string; hatch: string; name: string; short: string }>();
  for (const id of faceIds) {
    const i = C(id);
    const ink = i >= 0 ? geom.ink[i] : undefined;
    if (i < 0 || !ink) continue;
    baseInk.set(i, { fill: ink.fill, edge: ink.edge, hatch: ink.hatch, name: ink.name, short: ink.short });
  }
  let civilA = -2;
  let civilB = -2;
  const everyone = new Set(geom.countryIds.map((_, i) => i));
  rebuildState(geom, state, everyone);
  labels.rebuild(state, everyone);

  /** 直前に画面へ出した支配・所有。滲みの「前の色」に使う */
  let shownControl = state.control, shownOwner = state.owner;
  let queue: MapFx[] = [];
  let replay = false;
  let interactive = true;
  let insets: MapInsets = { top: 0, right: 0, bottom: 0, left: 0 };
  let targets: { set: Set<number>; color: string } | null = null;
  let marked = -1;
  let hover = -1;
  let dirtyBase = true, dirtyFx = true, dirtyTop = true;
  let raf = 0, destroyed = false, rendered = false;

  // ── 交戦の関係 ──
  let hostile = new Uint8Array(n * n);
  let allies = new Set<number>();
  const relations: Relations = {
    atWar: (a, b) => hostile[a * n + b] === 1,
    side: (a, d) => {
      const p = state.player;
      if (p < 0) return 'other';
      if (a === p) return 'own';
      if (hostile[a * n + p]) return 'enemy';
      // 味方が、自国の敵を攻めている
      return allies.has(a) && hostile[d * n + p] ? 'own' : 'other';
    },
  };
  fx.landingSide = (by) => {
    if (state.player < 0 || by < 0) return 'other';
    if (by === state.player || allies.has(by)) return 'own';
    return hostile[by * n + state.player] ? 'enemy' : 'other';
  };

  // ── カメラ ──
  const size = { w: 0, h: 0, dpr: 1 };
  let cam: Camera = { s: 1, cx: geom.width / 2, cy: geom.height / 2 };
  let anim: { from: Camera; to: Camera; start: number } | null = null;
  type Aim = { ids: CountryId[] } | { region: number };
  /** 最後に寄せた先。余白や大きさが変わったら寄せ直す。手で動かしたら忘れる */
  let aim: Aim | null = { ids: [] };

  const win = (): { x: number; y: number; w: number; h: number } => ({
    x: insets.left, y: insets.top,
    w: Math.max(80, size.w - insets.left - insets.right), h: Math.max(80, size.h - insets.top - insets.bottom),
  });
  const fitScale = (w: number, h: number): number =>
    Math.max(1e-3, Math.min((w - RIM * 2) / geom.width, (h - RIM * 2) / geom.height));
  /** 1 倍 = 余白を考えない画面に世界全体が入る大きさ */
  const unit = (): number => fitScale(size.w, size.h);
  const minScale = (): number => Math.min(unit(), fitScale(win().w, win().h));
  const bound = (c: Camera): Camera => {
    const r = win();
    const s = clamp(c.s, minScale(), unit() * ZOOM_MAX);
    const axis = (v: number, length: number, seen: number): number => {
      const half = (seen / 2 - RIM) / s;
      return half * 2 >= length ? length / 2 : clamp(v, half, length - half);
    };
    return { s, cx: axis(c.cx, geom.width, r.w), cy: axis(c.cy, geom.height, r.h) };
  };
  const view = (): View => {
    const r = win();
    return {
      s: cam.s, tx: r.x + r.w / 2 - cam.cx * cam.s, ty: r.y + r.h / 2 - cam.cy * cam.s,
      w: size.w, h: size.h, dpr: size.dpr, zoom: cam.s / unit(),
    };
  };
  function redraw(): void {
    dirtyBase = dirtyFx = dirtyTop = true;
    schedule();
  }
  function moveTo(c: Camera, animate: boolean): void {
    const to = bound(c);
    if (!animate || fx.reduced || !rendered) {
      anim = null;
      cam = to;
    } else {
      anim = { from: cam, to, start: performance.now() };
    }
    redraw();
  }
  function aimCamera(a: Aim): Camera {
    const r = win();
    if ('region' in a) {
      const [cx, cy] = geom.labels[a.region]!;
      return { s: Math.max(cam.s, unit() * 3), cx, cy };
    }
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const id of a.ids) {
      const c = C(id);
      if (c < 0) continue;
      const home = geom.core.flatMap((k, i) => (k === c ? [i] : []));
      for (const i of home.length ? home : [state.capitals[c]!]) {
        const b = geom.bbox[i]!;
        x0 = Math.min(x0, b[0]); y0 = Math.min(y0, b[1]);
        x1 = Math.max(x1, b[2]); y1 = Math.max(y1, b[3]);
      }
    }
    if (x0 > x1) return { s: minScale(), cx: geom.width / 2, cy: geom.height / 2 };
    const fit = Math.min(r.w / ((x1 - x0) * 1.12 + 40), r.h / ((y1 - y0) * 1.12 + 40));
    return { s: Math.min(fit, unit() * ZOOM_HOME), cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
  }
  /** 画面の点 (x, y) の下の場所を動かさずに拡大する */
  function zoomAt(factor: number, x: number, y: number): void {
    const v = view(), r = win();
    const { s } = bound({ ...cam, s: cam.s * factor });
    aim = null;
    moveTo({
      s,
      cx: (x - v.tx) / v.s - (x - r.x - r.w / 2) / s,
      cy: (y - v.ty) / v.s - (y - r.y - r.h / 2) / s,
    }, false);
  }

  // ── 描画 ──
  function drawTop(v: View): void {
    top.setTransform(1, 0, 0, 1, 0, 0);
    top.clearRect(0, 0, top.canvas.width, top.canvas.height);
    const px = 1 / v.s;
    top.save();
    worldTransform(top, v);
    top.beginPath();
    top.rect(0, 0, geom.width, geom.height);
    top.clip();
    top.lineJoin = 'round';
    const hoverC = hover >= 0 ? state.control[hover]! : -1;
    // 世界全体を見ているときは、小さな国が輪郭で埋まらないよう細くする
    const thin = clamp(Math.sqrt(v.zoom) * 0.75, 0.55, 1);
    const outline = (c: number, color: string, width: number, halo: number): void => {
      if (halo) {
        top.strokeStyle = rgba(PAPER, 0.9);
        top.lineWidth = (width + halo) * thin * px;
        top.stroke(state.outline[c]!);
      }
      top.strokeStyle = color;
      top.lineWidth = width * thin * px;
      top.stroke(state.outline[c]!);
      geom.tiny.forEach((tiny, i) => {
        if (!tiny || state.control[i] !== c) return;
        top.beginPath();
        top.arc(...geom.labels[i]!, (tinyRadius(v) + 2.5) * px, 0, 7);
        top.lineWidth = 2 * px;
        top.stroke();
      });
    };
    if (targets) {
      // 全体に薄い影をかけ、選べる国の形だけ抜く
      top.fillStyle = 'rgba(52,45,36,.46)';
      top.fillRect(0, 0, geom.width, geom.height);
      const lift = (c: number, amount: number): void => {
        top.globalCompositeOperation = 'destination-out';
        top.globalAlpha = amount;
        top.fill(state.area[c]!, 'evenodd');
        top.globalCompositeOperation = 'source-over';
        top.globalAlpha = 1;
      };
      if (state.player >= 0 && !targets.set.has(state.player)) lift(state.player, 0.6);
      for (const c of targets.set) {
        lift(c, 1);
        top.fillStyle = rgba(targets.color, c === hoverC ? 0.3 : 0.1);
        top.fill(state.area[c]!, 'evenodd');
        outline(c, targets.color, c === hoverC ? 3.4 : 2, 2.6);
      }
    } else if (hover >= 0) {
      top.fillStyle = 'rgba(255,250,235,.26)';
      top.fill(geom.paths[hover]!, 'evenodd');
      top.strokeStyle = INK;
      top.lineWidth = 1.2 * px;
      top.stroke(geom.paths[hover]!);
      outline(hoverC, INK, 2, 0);
    }
    if (marked >= 0) outline(marked, targets?.color ?? RED, 3.6, 4);
    if (hover >= 0 && geom.tiny[hover]) drawTiny(top, geom.labels[hover]!, (tinyRadius(v) + 1.5) * px, geom.ink[hoverC]!.fill, px);
    top.restore();
    labels.draw(top, state, v, targets?.set ?? null);
  }

  function frame(now: number): void {
    raf = 0;
    if (destroyed || !size.w || !size.h) return;
    if (anim) {
      // 動き始めのフレームには、開始より前の時刻が渡ることがある
      const t = clamp((now - anim.start) / 650, 0, 1);
      const e = t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2;
      const { from, to } = anim;
      cam = {
        s: from.s * (to.s / from.s) ** e,
        cx: from.cx + (to.cx - from.cx) * e,
        cy: from.cy + (to.cy - from.cy) * e,
      };
      if (t >= 1) anim = null;
      dirtyBase = dirtyFx = dirtyTop = true;
    }
    if (queue.length) {
      fx.start(queue, now, shownControl, shownOwner);
      queue = [];
      dirtyFx = true;
    }
    const v = view();
    const wasMoving = fx.moving;
    if (dirtyBase) {
      drawBase(base, geom, state, v);
      shownControl = state.control;
      shownOwner = state.owner;
    }
    if (dirtyFx || wasMoving) fx.draw(fxCtx, v, now);
    if (dirtyTop) drawTop(v);
    dirtyBase = dirtyTop = false;
    // 動きが終わったら、もう 1 度だけ描いて残像を消す
    dirtyFx = wasMoving && !fx.moving;
    rendered = true;
    if (anim || dirtyFx || fx.moving) schedule();
  }
  function schedule(): void {
    if (!raf && !destroyed) raf = requestAnimationFrame(frame);
  }

  function resize(): void {
    const w = root.clientWidth, h = root.clientHeight, dpr = clamp(window.devicePixelRatio || 1, 1, 2);
    if (!w || !h || (w === size.w && h === size.h && dpr === size.dpr)) return;
    const zoom = size.w ? cam.s / unit() : 1;
    Object.assign(size, { w, h, dpr });
    for (const { canvas } of [base, fxCtx, top]) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    moveTo(aim ? aimCamera(aim) : { ...cam, s: unit() * zoom }, false);
    // 大きさを変えると絵が消えるので、次のフレームを待たずに描く
    cancelAnimationFrame(raf);
    frame(performance.now());
  }

  /** 支配と所有を入れ替える。変わった国だけ、形と名前を作り直す */
  function apply(control: number[], owner: number[], caps: number[]): void {
    const dirty = new Set<number>();
    control.forEach((c, i) => {
      if (c !== state.control[i]) dirty.add(c).add(state.control[i]!);
    });
    const renamed = new Set(dirty);
    caps.forEach((r, c) => { if (r !== state.capitals[c]) renamed.add(c); });
    if (!renamed.size && owner.every((c, i) => c === state.owner[i])) return;
    state.control = control;
    state.owner = owner;
    state.capitals = caps;
    rebuildState(geom, state, dirty);
    labels.rebuild(state, renamed);
    redraw();
  }

  // ── 入力 ──
  const local = (e: MouseEvent): Pt => {
    const b = root.getBoundingClientRect();
    return [((e.clientX - b.left) * size.w) / (b.width || 1), ((e.clientY - b.top) * size.h) / (b.height || 1)];
  };
  const probe = document.createElement('canvas').getContext('2d')!;
  function hit([x, y]: Pt): number {
    const v = view();
    const islet = geom.tiny.findIndex((tiny, i) => {
      if (!tiny) return false;
      const [a, b] = toScreen(v, geom.labels[i]!);
      return Math.hypot(a - x, b - y) <= tinyRadius(v) + 4;
    });
    if (islet >= 0) return islet;
    const wx = (x - v.tx) / v.s, wy = (y - v.ty) / v.s;
    return geom.bbox.findIndex((b, i) =>
      wx >= b[0] && wx <= b[2] && wy >= b[1] && wy <= b[3] && probe.isPointInPath(geom.paths[i]!, wx, wy, 'evenodd'));
  }
  const info = (r: number, [x, y]: Pt): MapHover => ({
    region: r < 0 ? null : geom.regionIds[r]!, country: r < 0 ? null : geom.countryIds[state.control[r]!]!, x, y,
  });
  function setHover(r: number): void {
    if (r === hover) return;
    hover = r;
    root.classList.toggle('is-over', r >= 0);
    dirtyTop = true;
    schedule();
  }

  let press: { id: number; at: Pt; last: Pt; drag: boolean } | null = null;
  root.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    const p = local(e);
    press = { id: e.pointerId, at: p, last: p, drag: false };
    root.setPointerCapture(e.pointerId);
  });
  root.addEventListener('pointermove', (e) => {
    const p = local(e);
    if (press?.id === e.pointerId) {
      if (!press.drag && Math.hypot(p[0] - press.at[0], p[1] - press.at[1]) > 4) {
        press.drag = true;
        if (interactive) {
          root.classList.add('is-dragging');
          setHover(-1);
          o.onHover(info(-1, p));
        }
      }
      if (interactive) {
        if (!press.drag) return;
        aim = null;
        moveTo({ s: cam.s, cx: cam.cx - (p[0] - press.last[0]) / cam.s, cy: cam.cy - (p[1] - press.last[1]) / cam.s }, false);
        press.last = p;
        return;
      }
    }
    const r = hit(p);
    setHover(r);
    o.onHover(info(r, p));
  });
  root.addEventListener('pointerup', (e) => {
    if (press?.id !== e.pointerId || e.button !== 0) return;
    const { drag } = press;
    press = null;
    root.classList.remove('is-dragging');
    if (drag) return;
    const p = local(e);
    o.onClick(info(hit(p), p));
  });
  root.addEventListener('pointercancel', () => {
    press = null;
    root.classList.remove('is-dragging');
  });
  root.addEventListener('pointerleave', (e) => {
    if (press) return;
    setHover(-1);
    o.onHover(info(-1, local(e)));
  });
  root.addEventListener('wheel', (e) => {
    if (!interactive) return;
    e.preventDefault();
    const delta = e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1);
    zoomAt(Math.exp(-clamp(delta, -240, 240) * 0.0017), ...local(e));
  }, { passive: false });
  root.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    o.onContextMenu();
  });

  fx.reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const watcher = new ResizeObserver(resize);
  watcher.observe(root);
  // 別の画面へ移して倍率だけが変わった場合は、大きさの監視では分からない
  window.addEventListener('resize', resize);
  resize();

  function syncFaces(world: World): void {
    const touch = new Set<number>();
    for (const id of faceIds) {
      const i = C(id);
      const base = baseInk.get(i);
      const ink = i >= 0 ? geom.ink[i] : undefined;
      if (i < 0 || !base || !ink) continue;
      const face = regimeFace(world, id);
      const name = face?.name ?? base.name;
      const short = face?.short ?? base.short;
      const fill = face?.color ? mix(PAPER, face.color, 0.6) : base.fill;
      const edge = face?.color ? mix(face.color, INK, 0.12) : base.edge;
      const hatch = face?.color ? mix(face.color, INK, 0.2) : base.hatch;
      if (ink.name === name && ink.short === short && ink.fill === fill && ink.edge === edge && ink.hatch === hatch) continue;
      ink.name = name;
      ink.short = short;
      ink.fill = fill;
      ink.edge = edge;
      ink.hatch = hatch;
      touch.add(i);
    }
    if (!touch.size) return;
    labels.rebuild(state, touch);
    dirtyBase = true;
    schedule();
  }

  function syncCivil(world: World): void {
    let a = -1;
    let b = -1;
    if (spainCivilWar(world)) {
      a = geom.regionIndex.get('madrid') ?? -1;
      b = geom.regionIndex.get('seville') ?? -1;
      if (a < 0 || b < 0) { a = -1; b = -1; }
    }
    if (a === civilA && b === civilB) return;
    civilA = a;
    civilB = b;
    fx.setCivilWar(a, b);
    dirtyFx = true;
    schedule();
  }

  return {
    update(world: World, fronts: FrontView[]) {
      replay = false;
      syncFaces(world);
      syncCivil(world);
      apply(
        geom.regionIds.map((id) => C(world.regions[id]!.controller)),
        geom.regionIds.map((id) => C(world.regions[id]!.owner)),
        geom.countryIds.map((id) => {
          const cap = world.countries[id]?.capital;
          return cap ? geom.regionIndex.get(cap) ?? 0 : 0;
        }),
      );
      hostile = new Uint8Array(n * n);
      for (const w of world.wars) for (const a of w.attackers) for (const b of w.defenders) {
        hostile[C(a) * n + C(b)] = hostile[C(b) * n + C(a)] = 1;
      }
      allies = new Set();
      const me = geom.countryIds[state.player];
      if (me) {
        for (const f of world.factions) if (f.members.includes(me)) for (const m of f.members) allies.add(C(m));
        const mine = world.countries[me];
        geom.countryIds.forEach((id, i) => {
          const st = world.countries[id];
          if (!st || !mine) return;
          if (st.overlord === me || mine.overlord === id) allies.add(i);
        });
      }
      fx.setFronts(fronts, relations);
      dirtyFx = true;
      schedule();
    },
    playFx(list) {
      if (replay || !list.length) return;
      queue.push(...list);
      schedule();
    },
    showControl(control) {
      replay = true;
      queue = [];
      fx.clear();
      const next = control.map(C);
      apply(next, next, capitals);
      dirtyFx = true;
      schedule();
    },
    setTargets(valid, color) {
      targets = valid ? { set: new Set(valid.map(C).filter((c) => c >= 0)), color } : null;
      dirtyTop = true;
      schedule();
    },
    highlight(c) {
      const next = c === null ? -1 : C(c);
      if (next === marked) return;
      marked = next;
      dirtyTop = true;
      schedule();
    },
    setPlayer(c) {
      state.player = c === null ? -1 : C(c);
      redraw();
    },
    setInsets(i) {
      if (i.top === insets.top && i.right === insets.right && i.bottom === insets.bottom && i.left === insets.left) return;
      const v = view();
      insets = { ...i };
      if (!size.w) return;
      // 見えている絵はそのままに基準の点だけ移し、滑らかに寄せ直す
      const r = win();
      cam = { s: cam.s, cx: (r.x + r.w / 2 - v.tx) / cam.s, cy: (r.y + r.h / 2 - v.ty) / cam.s };
      moveTo(aim ? aimCamera(aim) : cam, true);
    },
    focusCountries(ids, animate) {
      aim = { ids: [...ids] };
      moveTo(aimCamera(aim), animate);
    },
    focusRegion(id, animate) {
      const region = geom.regionIndex.get(id);
      if (region === undefined) return;
      aim = { region };
      moveTo(aimCamera(aim), animate);
    },
    zoomBy(factor) {
      const r = win();
      zoomAt(factor, r.x + r.w / 2, r.y + r.h / 2);
    },
    setInteractive(on) {
      interactive = on;
      root.classList.toggle('is-movable', on);
      if (!on) root.classList.remove('is-dragging');
    },
    setPace(speed, reducedMotion) {
      fx.pace = speed;
      fx.reduced = reducedMotion;
      if (reducedMotion && anim) moveTo(anim.to, false);
      dirtyFx = true;
      schedule();
    },
    destroy() {
      destroyed = true;
      cancelAnimationFrame(raf);
      watcher.disconnect();
      window.removeEventListener('resize', resize);
      root.remove();
    },
  };
};
