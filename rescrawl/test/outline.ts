// Scores the outline on the recordings, frame by frame
// as the app draws it, beside the library at a git ref.
// Each stroke gets its brush size and the outline knobs
// saved in its file. Sheets of the worst strokes go to
// out/outline/.
// usage: pnpm outline [--base <ref>] [--only <name regex>]
//   [--sheets n]
// --base: HEAD by default
// --sheets: worst strokes drawn per score, 3 by default
// Lengths are screen px. The discs are the brush's
// along the curve, at the radius the outline means.
//   holes: px within the discs, 1 px in from their edge,
//     that the fill leaves out
//   spill: px the fill covers over 1 px outside them
//   tip: how much wider the tip is, as the pen moves on
//     from it, than the finished stroke at that length
//   laid: the same, over a radius + PEN behind the tip
// Ink may grow after it's laid, but never thin.
//   wobble: the finished radius off its mean over a
//     radius each side, away from the ends
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  PRESSURE_CURVES,
  type PressureCurve,
  SIZE_CURVES,
  type SizeCurve,
} from "../../website/src/curves.ts";
import type {
  CubicNode,
  Curve,
  Outline,
  OutlineNode,
  OutlineOptions,
  SpeedOptions,
} from "../src/index.ts";
import { point } from "../src/math.ts";
import { changedSince, fitOf, type Lib, libAt, libNow, parseArgs, srcAt, srcNow } from "./lib.ts";
import { frames, RECORDINGS, type Recording } from "./recordings.ts";

// ink further than this past the tip's radius is laid
const PEN = 12;
// the pen moved on when the tip went this far
const MOVED = 1;
// a wobble this big shows
const WOBBLE = 1;
// screen px between marks along the curve
const STEP = 2;

// radius at node k + u, drawing px
type Radius = (k: number, u: number) => number;

// `press`: speed pressure, at refs that have it
type Brush = {
  lib: Lib;
  radius: (options: Partial<OutlineOptions>) => (curve: Curve) => Radius;
  press?: (options: Partial<SpeedOptions>) => (curve: Curve) => Curve;
};

// The library's radius along the curve, from width.ts,
// or for refs before it, nodeRadii's smoothstep between
// nodes. Refs before makeOutlineCurve take the
// options with each curve, and before makeWidths, have
// the radius in one step.
function radiusOf(outline: any, width: any): Brush["radius"] {
  if (width.makeWidths != null) {
    return (options) => {
      const widths = width.makeWidths(options);
      return (curve) => {
        const w = width.radiusAlong(curve.nodes, widths(curve), options.maxSize);
        return (k, u) => w.at(k, u).r;
      };
    };
  }
  if (outline.makeOutlineCurve != null) {
    return (options) => {
      const widthOf = width.strokeWidth(options);
      return (curve) => {
        const w = widthOf(curve);
        return (k, u) => w.at(k, u).r;
      };
    };
  }
  if (width.strokeWidth != null) {
    return (options) => (curve) => {
      const w = width.strokeWidth(curve, options);
      return (k, u) => w.at(k, u).r;
    };
  }
  return (options) => (curve) => {
    const r: number[] = outline.nodeRadii(curve, options);
    return (k, u) => {
      if (k + 1 >= r.length) return r[r.length - 1];
      return r[k + 1] + (r[k] - r[k + 1]) * ((2 * u - 3) * u * u + 1);
    };
  };
}

async function brushAt(ref?: string): Promise<Brush> {
  const load = (path: string) => (ref == null ? srcNow(path) : srcAt(ref, path));
  const speed = await load("outline/speed.ts").catch(() => undefined);
  return {
    lib: ref == null ? await libNow() : await libAt(ref),
    radius: radiusOf(await load("outline/outline.ts"), await load("outline/width.ts")),
    press: speed?.makeSpeedPressure,
  };
}

// ---- geometry

type Poly = number[]; // x, y pairs, closed

// `s`: arc length from the start, screen px
// `r`: radius, drawing px
type Mark = { x: number; y: number; s: number; k: number; u: number; r: number };

// marks at most `step` drawing px apart
function along(nodes: CubicNode[], radius: Radius, step: number, zoom: number): Mark[] {
  const first = nodes[0];
  const out: Mark[] = [{ x: first.x, y: first.y, s: 0, k: 0, u: 0, r: radius(0, 0) }];
  for (let k = 0; k + 1 < nodes.length; k++) {
    const a = nodes[k];
    const b = nodes[k + 1];
    // the control polygon is at least as long as the curve
    const span =
      Math.hypot(a.c1x - a.x, a.c1y - a.y) +
      Math.hypot(a.c2x - a.c1x, a.c2y - a.c1y) +
      Math.hypot(b.x - a.c2x, b.y - a.c2y);
    const n = Math.max(1, Math.ceil(span / step));
    for (let j = 1; j <= n; j++) {
      const u = j / n;
      const { x, y } = point(a, b, u);
      const last = out[out.length - 1];
      const s = last.s + Math.hypot(x - last.x, y - last.y) * zoom;
      out.push({ x, y, s, k, u, r: radius(k, u) });
    }
  }
  return out;
}

// an outline's closed shapes, flattened
function flatten(shapes: OutlineNode[][], zoom: number): Poly[] {
  return shapes.map((cs) => {
    const out: Poly = [];
    for (let i = 0; i < cs.length; i++) {
      const a = cs[i];
      const b = cs[(i + 1) % cs.length];
      const span =
        Math.hypot(a.c1x - a.x, a.c1y - a.y) +
        Math.hypot(a.c2x - a.c1x, a.c2y - a.c1y) +
        Math.hypot(b.x - a.c2x, b.y - a.c2y);
      const n = Math.max(2, Math.ceil(span * zoom));
      for (let j = 0; j < n; j++) {
        const u = j / n;
        const v = 1 - u;
        out.push(
          v * v * v * a.x + 3 * v * v * u * a.c1x + 3 * v * u * u * a.c2x + u * u * u * b.x,
          v * v * v * a.y + 3 * v * v * u * a.c1y + 3 * v * u * u * a.c2y + u * u * u * b.y,
        );
      }
    }
    return out;
  });
}

// points on an arc, within 0.1 screen px of it
function arc(out: Poly, x: number, y: number, r: number, a0: number, a1: number, zoom: number) {
  const step = 2 * Math.sqrt(0.2 / Math.max(r * zoom, 0.2));
  const n = Math.max(1, Math.ceil((a1 - a0) / step));
  for (let j = 0; j <= n; j++) {
    const a = a0 + ((a1 - a0) * j) / n;
    out.push(x + r * Math.cos(a), y + r * Math.sin(a));
  }
}

// the discs along the marks, grown by `grow` drawing
// px: hulls of each pair, wound one way
function discs(marks: Mark[], grow: number, zoom: number): Poly[] {
  const out: Poly[] = [];
  const disc = (m: Mark, r: number) => {
    const poly: Poly = [];
    arc(poly, m.x, m.y, r, 0, 2 * Math.PI, zoom);
    out.push(poly);
  };
  if (marks.length === 1) {
    const r = marks[0].r + grow;
    if (r > 0) disc(marks[0], r);
    return out;
  }
  for (let i = 0; i + 1 < marks.length; i++) {
    const a = marks[i];
    const b = marks[i + 1];
    const ra = Math.max(0, a.r + grow);
    const rb = Math.max(0, b.r + grow);
    if (ra === 0 && rb === 0) continue;
    const d = Math.hypot(b.x - a.x, b.y - a.y);
    // one holds the other
    if (d <= Math.abs(ra - rb)) {
      disc(ra > rb ? a : b, Math.max(ra, rb));
      continue;
    }
    const heading = Math.atan2(b.y - a.y, b.x - a.x);
    const phi = Math.acos((ra - rb) / d);
    const poly: Poly = [];
    arc(poly, b.x, b.y, rb, heading - phi, heading + phi, zoom);
    arc(poly, a.x, a.y, ra, heading + phi, heading + 2 * Math.PI - phi, zoom);
    out.push(poly);
  }
  return out;
}

// pixels, 1 where a pixel's centre is in a shape,
// nonzero as the app fills
class Raster {
  x0: number;
  y0: number;
  w: number;
  h: number;
  zoom: number;

  constructor(x0: number, y0: number, x1: number, y1: number, zoom: number) {
    this.x0 = x0;
    this.y0 = y0;
    this.zoom = zoom;
    this.w = Math.max(1, Math.ceil((x1 - x0) * zoom));
    this.h = Math.max(1, Math.ceil((y1 - y0) * zoom));
  }

  fill(shapes: Poly[]): Uint8Array {
    const { w, h, x0, y0, zoom } = this;
    // row r is crossed at y = r + 0.5 by an edge with one end at or above it
    const rows = (ay: number, by: number) => [
      Math.max(0, Math.ceil(Math.min(ay, by) - 0.5)),
      Math.min(h, Math.ceil(Math.max(ay, by) - 0.5)),
    ];
    const start = new Uint32Array(h + 1);
    for (const poly of shapes) {
      const n = poly.length / 2;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const [lo, hi] = rows((poly[2 * i + 1] - y0) * zoom, (poly[2 * j + 1] - y0) * zoom);
        for (let r = lo; r < hi; r++) start[r + 1]++;
      }
    }
    for (let r = 0; r < h; r++) start[r + 1] += start[r];

    // a crossing is its x in 1/1024 px, doubled, plus one when heading down
    const crossings = new Float64Array(start[h]);
    const at = start.slice(0, h);
    for (const poly of shapes) {
      const n = poly.length / 2;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const ax = (poly[2 * i] - x0) * zoom;
        const ay = (poly[2 * i + 1] - y0) * zoom;
        const bx = (poly[2 * j] - x0) * zoom;
        const by = (poly[2 * j + 1] - y0) * zoom;
        const [lo, hi] = rows(ay, by);
        for (let r = lo; r < hi; r++) {
          const x = ax + ((r + 0.5 - ay) / (by - ay)) * (bx - ax);
          crossings[at[r]++] = Math.round(x * 1024) * 2 + (by > ay ? 1 : 0);
        }
      }
    }

    const px = new Uint8Array(w * h);
    for (let r = 0; r < h; r++) {
      const row = crossings.subarray(start[r], start[r + 1]).sort();
      let winding = 0;
      let from = 0;
      for (const c of row) {
        const down = c - 2 * Math.floor(c / 2);
        const x = (c - down) / 2 / 1024;
        const before = winding;
        winding += down === 1 ? 1 : -1;
        if (before === 0) from = x;
        if (winding !== 0) continue;
        // pixels whose centre lies in [from, x)
        const c0 = Math.max(0, Math.ceil(from - 0.5));
        const c1 = Math.min(w, Math.ceil(x - 0.5));
        px.fill(1, r * w + c0, r * w + Math.max(c0, c1));
      }
    }
    return px;
  }
}

function bounds(shapes: Poly[]): [number, number, number, number] {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const poly of shapes) {
    for (let i = 0; i < poly.length; i += 2) {
      x0 = Math.min(x0, poly[i]);
      x1 = Math.max(x1, poly[i]);
      y0 = Math.min(y0, poly[i + 1]);
      y1 = Math.max(y1, poly[i + 1]);
    }
  }
  return [x0, y0, x1, y1];
}

// ---- scoring

// the last mark at or before arc length s
function markAt(marks: Mark[], s: number): number {
  let lo = 0;
  let hi = marks.length - 1;
  if (s >= marks[hi].s) return hi;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (marks[mid].s <= s) lo = mid;
    else hi = mid;
  }
  return lo;
}

// radius at arc length s, screen px
function radiusAt(marks: Mark[], s: number, zoom: number): number {
  const i = markAt(marks, s);
  const a = marks[i];
  const b = marks[i + 1];
  if (b == null || s <= a.s) return a.r * zoom;
  return (a.r + ((b.r - a.r) * (s - a.s)) / (b.s - a.s)) * zoom;
}

// where a score is worst in a stroke
type Spot = { value: number; frame: number; s: number };
const none = (): Spot => ({ value: 0, frame: -1, s: 0 });
const worse = (a: Spot, value: number, frame: number, s: number) => {
  if (value > a.value) Object.assign(a, { value, frame, s });
};

type Strokes = {
  rec: Recording;
  index: number;
  frames: number;
  holeFrames: number;
  holes: Spot;
  spillFrames: number;
  spill: Spot;
  tip: Spot;
  laid: Spot;
  wobble: Spot;
  broken: number; // frames with a coordinate or radius not finite
  nodes: number; // the finished outline's
};

type Replay = { curve: Curve; marks: Mark[]; shapes: Poly[]; nodes: OutlineNode[][] };

// The app's knobs as the library's options, as
// website/src/ink.ts maps them. Refs before taper get
// the sizes alone, and before speed pressure, one.
function optionsFor({ lib, press }: Brush, rec: Recording, index: number): Partial<OutlineOptions> {
  const size = rec.sizes[index];
  if (press == null) return { width: size } as Partial<OutlineOptions>;
  const k = rec.knobs as Record<string, number | boolean | string | undefined>;
  const d = lib.OUTLINE_DEFAULTS;
  const minSize = (k.minSize as number | undefined) ?? d.minSize / d.maxSize;
  const sizes = { minSize: size * minSize, maxSize: size };
  if (d.taper == null) return sizes;
  return {
    ...sizes,
    sizeCurve: SIZE_CURVES[k.sizeCurve as SizeCurve]?.at,
    taper: k.taper as number | undefined,
    pooling: k.pooling as number | undefined,
  };
}

function presser({ press }: Brush, rec: Recording): (curve: Curve) => Curve {
  const k = rec.knobs as Record<string, number | boolean | string | undefined>;
  const pen = k.penPressure !== false && rec.pointer === "pen";
  if (press == null || pen) return (curve) => curve;
  return press({
    minSpeed: k.minSpeed as number | undefined,
    maxSpeed: k.maxSpeed as number | undefined,
    pressureCurve: PRESSURE_CURVES[k.pressureCurve as PressureCurve]?.at,
    windowPx: k.speedWindowPx as number | undefined,
  });
}

// the outline of a pressed curve, at refs before
// makeOutlineCurve too, which took the options with
// each curve
function outlinerOf(lib: Lib, options: Partial<OutlineOptions>) {
  if ("makeOutlineCurve" in lib) return lib.makeOutlineCurve(options);
  const { buildOutline } = lib as unknown as {
    buildOutline: (curve: Curve, options: Partial<OutlineOptions>) => Outline;
  };
  return (curve: Curve) => buildOutline(curve, options);
}

// every frame as the app draws it, then the finished
// stroke
function* replay(brush: Brush, rec: Recording, index: number) {
  const { lib } = brush;
  const z = rec.zoom;
  const options = optionsFor(brush, rec, index);
  const fit = fitOf(lib, z);
  const press = presser(brush, rec);
  const outline = outlinerOf(lib, options);
  const radius = brush.radius(options);
  const raw = rec.strokes[index];
  const fs = frames(raw);
  const seen: typeof raw = [];
  let curve: Curve | undefined;
  for (let f = 0; f <= fs.length; f++) {
    if (f < fs.length) {
      seen.push(...fs[f]);
      curve = fit(seen, fs[f][0].t, curve);
    } else curve = fit(seen, undefined, curve);
    const inked = press(curve);
    const nodes = outline(inked).shapes.map((s) => s.nodes);
    const marks = along(curve.nodes, radius(inked), STEP / z, z);
    const out: Replay = { curve, marks, nodes, shapes: flatten(nodes, z) };
    yield out;
  }
}

function finite(r: Replay): boolean {
  for (const m of r.marks) if (!Number.isFinite(m.r)) return false;
  for (const p of r.shapes) for (const v of p) if (!Number.isFinite(v)) return false;
  return true;
}

// holes and spill, and the pixels of each
function misses(r: Replay, zoom: number) {
  const px = 1 / zoom;
  const inner = discs(r.marks, -px, zoom);
  const outer = discs(r.marks, px, zoom);
  const [ax, ay, bx, by] = bounds(r.shapes);
  const [cx, cy, dx, dy] = bounds(outer);
  const raster = new Raster(
    Math.min(ax, cx) - px,
    Math.min(ay, cy) - px,
    Math.max(bx, dx) + px,
    Math.max(by, dy) + px,
    zoom,
  );
  const ink = raster.fill(r.shapes);
  const want = raster.fill(inner);
  const allowed = raster.fill(outer);
  const holes: number[] = [];
  const spill: number[] = [];
  for (let i = 0; i < ink.length; i++) {
    if (want[i] === 1 && ink[i] === 0) holes.push(i);
    if (ink[i] === 1 && allowed[i] === 0) spill.push(i);
  }
  return { raster, holes, spill };
}

function score(brush: Brush, rec: Recording, index: number): Strokes {
  const z = rec.zoom;
  const out: Strokes = {
    rec,
    index,
    frames: 0,
    holeFrames: 0,
    holes: none(),
    spillFrames: 0,
    spill: none(),
    tip: none(),
    laid: none(),
    wobble: none(),
    broken: 0,
    nodes: 0,
  };
  const live: Mark[][] = [];
  let last: OutlineNode[][] = [];
  for (const r of replay(brush, rec, index)) {
    const f = out.frames++;
    live.push(r.marks);
    last = r.nodes;
    if (!finite(r)) {
      out.broken++;
      continue;
    }
    const { holes, spill } = misses(r, z);
    if (holes.length > 0) out.holeFrames++;
    if (spill.length > 0) out.spillFrames++;
    worse(out.holes, holes.length, f, 0);
    worse(out.spill, spill.length, f, 0);
  }
  // the last is the finished stroke
  const done = live.pop()!;
  out.nodes = last.reduce((n, cs) => n + cs.length, 0);

  const R = (rec.sizes[index] / 2) * z;
  live.forEach((marks, frame) => {
    const tip = marks[marks.length - 1];
    const next = live[frame + 1] ?? done;
    // while it stays, the tip may swell
    if (next[next.length - 1].s - tip.s >= MOVED) {
      worse(out.tip, tip.r * z - radiusAt(done, tip.s, z), frame, tip.s);
    }
    for (const m of marks) {
      if (tip.s - m.s <= R + PEN) continue;
      worse(out.laid, m.r * z - radiusAt(done, m.s, z), frame, m.s);
    }
  });

  // mean radius over a radius each side,
  // from running sums over arc length
  const W = R;
  const end = done[done.length - 1].s;
  const sums = [0];
  for (let i = 1; i < done.length; i++) {
    const a = done[i - 1];
    const b = done[i];
    sums.push(sums[i - 1] + ((a.r + b.r) / 2) * z * (b.s - a.s));
  }
  const sumTo = (s: number) => {
    const i = markAt(done, s);
    const a = done[i];
    return sums[i] + (a.r * z + radiusAt(done, s, z)) * 0.5 * (s - a.s);
  };
  for (const m of done) {
    if (m.s < W || m.s > end - W) continue;
    const mean = (sumTo(m.s + W) - sumTo(m.s - W)) / (2 * W);
    worse(out.wobble, Math.abs(m.r * z - mean), out.frames - 1, m.s);
  }
  return out;
}

// ---- sheets

const COLORS = { ink: "#9ca3af", hole: "#dc2626", spill: "#2563eb" };

function pathOf(cs: OutlineNode[], X: (x: number) => string, Y: (y: number) => string) {
  let d = `M${X(cs[0].x)} ${Y(cs[0].y)}`;
  for (let i = 0; i < cs.length; i++) {
    const a = cs[i];
    const b = cs[(i + 1) % cs.length];
    d += `C${X(a.c1x)} ${Y(a.c1y)} ${X(a.c2x)} ${Y(a.c2y)} ${X(b.x)} ${Y(b.y)}`;
  }
  return d + "Z";
}

function sheet(brush: Brush, st: Strokes, key: Score, file: string) {
  const { rec, index } = st;
  const spot = st[key] as Spot;
  const z = rec.zoom;
  const all = [...replay(brush, rec, index)];
  const at = all[spot.frame];
  const done = all[all.length - 1];
  const { raster, holes, spill } = misses(at, z);
  const [ax, ay, bx, by] = bounds(done.shapes.concat(at.shapes));
  const pad = 4 / z;
  const x0 = ax - pad;
  const y0 = ay - pad;
  const w0 = (bx - ax + 2 * pad) * z;
  const h0 = (by - ay + 2 * pad) * z;
  // screen px to sheet px
  const S = Math.min(8, Math.max(0.25, Math.min(1400 / w0, 700 / h0)));
  const W = Math.max(600, w0 * S);
  const H = h0 * S;
  const X = (x: number) => ((x - x0) * z * S).toFixed(2);
  const Y = (y: number) => ((y - y0) * z * S + 40).toFixed(2);

  const knobs = JSON.stringify(optionsFor(brush, rec, index));
  let svg = `<text x="6" y="16" font-family="sans-serif" font-size="13">${rec.name} stroke ${index}, frame ${spot.frame} of ${all.length - 1}: ${key} ${spot.value.toFixed(2)}</text>`;
  svg += `<text x="6" y="32" font-family="sans-serif" font-size="11" fill="#555">zoom ${z} ${knobs}. ${S.toFixed(2)} sheet px a screen px. Gray: this frame, black line: finished, red: holes, blue: spill</text>`;
  svg += `<path d="${at.nodes.map((cs) => pathOf(cs, X, Y)).join("")}" fill="${COLORS.ink}" fill-rule="nonzero"/>`;
  const pixel = (i: number, color: string) => {
    const px = (i % raster.w) / z + raster.x0;
    const py = Math.floor(i / raster.w) / z + raster.y0;
    return `<rect x="${X(px)}" y="${Y(py)}" width="${S.toFixed(2)}" height="${S.toFixed(2)}" fill="${color}"/>`;
  };
  for (const i of holes) svg += pixel(i, COLORS.hole);
  for (const i of spill) svg += pixel(i, COLORS.spill);
  for (const cs of done.nodes) {
    svg += `<path d="${pathOf(cs, X, Y)}" fill="none" stroke="#000" stroke-width="0.8"/>`;
  }
  let line = "";
  at.marks.forEach((m, i) => (line += `${i ? "L" : "M"}${X(m.x)} ${Y(m.y)}`));
  svg += `<path d="${line}" fill="none" stroke="#06b6d4" stroke-width="1"/>`;
  if (key !== "holes" && key !== "spill") {
    const marks = key === "wobble" ? done.marks : at.marks;
    const m = marks.find((m) => m.s >= spot.s) ?? marks[marks.length - 1];
    const ring = Math.max(6, m.r * z * S + 4);
    svg += `<circle cx="${X(m.x)}" cy="${Y(m.y)}" r="${ring.toFixed(1)}" fill="none" stroke="#f59e0b" stroke-width="2"/>`;
  }

  // radius over arc length: finished black, this frame
  // red, others gray
  const P = 200;
  const top = H + 56;
  const end = done.marks[done.marks.length - 1].s || 1;
  const R = (rec.sizes[index] / 2) * z;
  const PX = (s: number) => (6 + (s / end) * (W - 12)).toFixed(1);
  const PY = (r: number) => (top + P - (r / R) * P).toFixed(1);
  let plot = `<rect x="0" y="${top}" width="${W}" height="${P}" fill="#fff" stroke="#ccc"/>`;
  plot += `<text x="6" y="${top - 4}" font-family="sans-serif" font-size="11" fill="#555">radius over length, up to ${R.toFixed(1)} screen px: finished black, frame ${spot.frame} red, others gray</text>`;
  const trace = (marks: Mark[], color: string, width: number) => {
    let d = "";
    marks.forEach((m, i) => (d += `${i ? "L" : "M"}${PX(m.s)} ${PY(m.r * z)}`));
    return `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}"/>`;
  };
  const every = Math.max(1, Math.floor(all.length / 60));
  all.forEach((r, i) => {
    if (i % every === 0 && i !== spot.frame) plot += trace(r.marks, "#d1d5db", 0.6);
  });
  plot += trace(done.marks, "#000", 1.5);
  plot += trace(at.marks, COLORS.hole, 1);
  plot += `<line x1="${PX(spot.s)}" x2="${PX(spot.s)}" y1="${top}" y2="${top + P}" stroke="#f59e0b"/>`;

  const height = top + P + 8;
  writeFileSync(
    file,
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W.toFixed(0)}" height="${height.toFixed(0)}"><rect width="100%" height="100%" fill="#f8fafc"/>${svg}${plot}</svg>`,
  );
}

// ---- main

const SCORES = ["holes", "spill", "tip", "laid", "wobble"] as const;
type Score = (typeof SCORES)[number];

const { flags } = parseArgs(process.argv.slice(2));
const ref = flags.get("base") || "HEAD";
const only = flags.has("only") ? new RegExp(flags.get("only")!) : null;
const sheets = Number(flags.get("sheets") ?? 3);
const recordings = RECORDINGS.filter((r) => only == null || only.test(r.name));
if (recordings.length === 0) throw new Error("no recordings match");

function scoreAll(brush: Brush): Strokes[] {
  const out: Strokes[] = [];
  for (const rec of recordings) {
    for (let i = 0; i < rec.strokes.length; i++) out.push(score(brush, rec, i));
  }
  return out;
}

type Totals = Map<string, number>;

function totals(all: Strokes[]): Totals {
  const t: Totals = new Map();
  const sum = (f: (s: Strokes) => number) => all.reduce((n, s) => n + f(s), 0);
  const max = (f: (s: Strokes) => number) => all.reduce((n, s) => Math.max(n, f(s)), 0);
  const count = (f: (s: Strokes) => boolean) => all.filter(f).length;
  t.set(
    "frames",
    sum((s) => s.frames),
  );
  t.set(
    "outline nodes, finished",
    sum((s) => s.nodes),
  );
  t.set(
    "frames not finite",
    sum((s) => s.broken),
  );
  t.set(
    "frames with holes",
    sum((s) => s.holeFrames),
  );
  t.set(
    "holes, worst frame px",
    max((s) => s.holes.value),
  );
  t.set(
    "frames with spill",
    sum((s) => s.spillFrames),
  );
  t.set(
    "spill, worst frame px",
    max((s) => s.spill.value),
  );
  t.set(
    "tip, worst",
    max((s) => s.tip.value),
  );
  t.set(
    `strokes with tip over ${WOBBLE}px`,
    count((s) => s.tip.value > WOBBLE),
  );
  t.set(
    "laid, worst",
    max((s) => s.laid.value),
  );
  t.set(
    `strokes with laid over ${WOBBLE}px`,
    count((s) => s.laid.value > WOBBLE),
  );
  t.set(
    "wobble, worst",
    max((s) => s.wobble.value),
  );
  t.set(
    `strokes wobbling over ${WOBBLE}px`,
    count((s) => s.wobble.value > WOBBLE),
  );
  return t;
}

const t0 = performance.now();
const nowBrush = await brushAt();
const now = scoreAll(nowBrush);
const changed = changedSince(ref);
const base = changed ? scoreAll(await brushAt(ref)) : now;
console.log(
  `${recordings.length} recordings, ${now.length} strokes, ` +
    `${((performance.now() - t0) / 1000).toFixed(0)} s; screen px`,
);
if (!changed) console.log(`rescrawl/src is as at ${ref}`);

const fmt = (v: number) =>
  Number.isNaN(v) ? "-" : Number.isInteger(v) || Math.abs(v) >= 100 ? v.toFixed(0) : v.toFixed(2);
const pad = (s: string, n: number) => s.padStart(n);
const a = totals(base);
const b = totals(now);
console.log(`\n${"".padEnd(30)}${pad(ref.slice(0, 10), 10)}${pad("now", 10)}`);
for (const [key, v] of b)
  console.log(`${key.padEnd(30)}${pad(fmt(a.get(key)!), 10)}${pad(fmt(v), 10)}`);

const dir = fileURLToPath(new URL("./out/outline/", import.meta.url));
rmSync(dir, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });
for (const key of SCORES) {
  const worst = now
    .filter((s) => s[key].value > 0)
    .sort((p, q) => q[key].value - p[key].value)
    .slice(0, Math.max(sheets, 5));
  if (worst.length === 0) continue;
  console.log(`\nworst ${key}`);
  worst.forEach((s, rank) => {
    const spot = s[key];
    const name = `${s.rec.name} #${s.index}`;
    let line = `  ${fmt(spot.value).padStart(8)}  ${name.padEnd(34)} frame ${spot.frame}/${s.frames - 1}`;
    if (rank < sheets) {
      const file = `${dir}${key}-${rank + 1}.svg`;
      sheet(nowBrush, s, key, file);
      line += `  out/outline/${key}-${rank + 1}.svg`;
    }
    console.log(line);
  });
}
