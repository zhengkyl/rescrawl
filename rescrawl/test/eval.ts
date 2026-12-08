// Scores the fit on the recordings, beside the library at a
// git ref, so a change shows what it costs. Curves edited
// by hand in the app are fixes: the fit is scored against
// each stretch of them that was edited.
// usage: pnpm eval [--base <ref>] [--only <name regex>] [--pointer <type>]
// --base: HEAD by default
// Lengths are screen px.
import type { CubicNode, Curve } from "../src/index.ts";
import { changedSince, type Lib, libAt, libNow, parseArgs } from "./lib.ts";
import { type EditNode, frames, RECORDINGS, type Recording } from "./recordings.ts";

type P = { x: number; y: number };

// ink further than this behind the pen should hold still
const PEN = 12;
// a brush this wide loses at most this much ink a px
// of curve when the curve moves, as jitter.ts draws it
const WIDTH = 16;
// px² moved in a frame that the eye catches, as jitter.ts
const JUMP = 20;
// a corner node this near a fix's corner finds it
const CORNER_HIT = 8;
// of a segment, from a cut to a node at it
const EDGE = 0.01;

// ---- curves

// points along the curve from node `from`, at most `step` apart
function along(nodes: CubicNode[], from: number, step: number): P[] {
  const out: P[] = [];
  for (let k = from; k + 1 < nodes.length; k++) {
    const a = nodes[k];
    const b = nodes[k + 1];
    // the control polygon is at least as long as the curve
    const span =
      Math.hypot(a.c1x - a.x, a.c1y - a.y) +
      Math.hypot(a.c2x - a.c1x, a.c2y - a.c1y) +
      Math.hypot(b.x - a.c2x, b.y - a.c2y);
    const n = Math.max(1, Math.ceil(span / step));
    for (let j = k === from ? 0 : 1; j <= n; j++) {
      const u = j / n;
      const v = 1 - u;
      out.push({
        x: v * v * v * a.x + 3 * v * v * u * a.c1x + 3 * v * u * u * a.c2x + u * u * u * b.x,
        y: v * v * v * a.y + 3 * v * v * u * a.c1y + 3 * v * u * u * a.c2y + u * u * u * b.y,
      });
    }
  }
  return out;
}

// as jitter.ts counts it
function bending(nodes: CubicNode[], zoom: number): number {
  let bend = 0;
  for (let k = 0; k + 1 < nodes.length; k++) {
    const a = nodes[k];
    const b = nodes[k + 1];
    const N = 24;
    for (let j = 0; j <= N; j++) {
      const u = j / N;
      const v = 1 - u;
      const dx = 3 * (v * v * (a.c1x - a.x) + 2 * v * u * (a.c2x - a.c1x) + u * u * (b.x - a.c2x));
      const dy = 3 * (v * v * (a.c1y - a.y) + 2 * v * u * (a.c2y - a.c1y) + u * u * (b.y - a.c2y));
      const ddx = 6 * (v * (a.c2x - 2 * a.c1x + a.x) + u * (b.x - 2 * a.c2x + a.c1x));
      const ddy = 6 * (v * (a.c2y - 2 * a.c1y + a.y) + u * (b.y - 2 * a.c2y + a.c1y));
      const speed = Math.hypot(dx, dy);
      if (speed === 0) continue;
      const curvature = (dx * ddy - dy * ddx) / (speed * speed * speed) / zoom;
      bend += curvature * curvature * ((speed * zoom) / N);
    }
  }
  return bend;
}

// segments bucketed in cells, for the nearest one within a reach
class Segments {
  private cells = new Map<number, number[]>();
  private ps: P[];
  private cell: number;
  constructor(ps: P[], cell: number) {
    this.ps = ps;
    this.cell = cell;
    for (let i = 0; i + 1 < ps.length; i++) {
      const a = ps[i];
      const b = ps[i + 1];
      for (let cx = this.at(Math.min(a.x, b.x)); cx <= this.at(Math.max(a.x, b.x)); cx++) {
        for (let cy = this.at(Math.min(a.y, b.y)); cy <= this.at(Math.max(a.y, b.y)); cy++) {
          const key = cx * 1e6 + cy;
          const list = this.cells.get(key);
          if (list === undefined) this.cells.set(key, [i]);
          else list.push(i);
        }
      }
    }
  }
  private at(v: number) {
    return Math.floor(v / this.cell);
  }
  // `reach` when none is nearer
  near(p: P, reach: number): number {
    if (this.ps.length === 1)
      return Math.min(reach, Math.hypot(p.x - this.ps[0].x, p.y - this.ps[0].y));
    let best = reach;
    const r = Math.ceil(reach / this.cell);
    const cx = this.at(p.x);
    const cy = this.at(p.y);
    for (let i = cx - r; i <= cx + r; i++) {
      for (let j = cy - r; j <= cy + r; j++) {
        for (const s of this.cells.get(i * 1e6 + j) ?? [])
          best = Math.min(best, segDist(p, this.ps[s], this.ps[s + 1]));
      }
    }
    return best;
  }
}

function segDist(p: P, a: P, b: P): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const f = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(a.x + f * dx - p.x, a.y + f * dy - p.y);
}

// ---- fixes

// nodes as the fit writes them
function cubics(ns: EditNode[]): CubicNode[] {
  return ns.map((n, k) => {
    const next = ns[k + 1] ?? n;
    const end = k + 1 === ns.length;
    return {
      x: n.x,
      y: n.y,
      tStart: n.t,
      tEnd: n.t,
      corner: n.corner,
      c1x: end ? n.x : n.ox,
      c1y: end ? n.y : n.oy,
      c2x: end ? n.x : next.ix,
      c2y: end ? n.y : next.iy,
    };
  });
}

// runs of edited nodes, out to the unedited node each
// side, joined where they meet
function stretches(ns: EditNode[]): [number, number][] {
  const out: [number, number][] = [];
  ns.forEach((n, k) => {
    if (!n.edited) return;
    const lo = Math.max(0, k - 1);
    const hi = Math.min(ns.length - 1, k + 1);
    const last = out[out.length - 1];
    if (last !== undefined && lo <= last[1]) last[1] = hi;
    else out.push([lo, hi]);
  });
  return out;
}

// node index + u on the fit at time t, between samples
function placeAt(curve: Curve, t: number): number {
  const ss = curve.samples;
  if (t <= ss[0].t) return 0;
  for (let i = 1; i < ss.length; i++) {
    const a = ss[i - 1];
    const b = ss[i];
    if (b.t < t) continue;
    return b.t === a.t ? b.at : a.at + ((b.at - a.at) * (t - a.t)) / (b.t - a.t);
  }
  return curve.nodes.length - 1;
}

type Mark = { x: number; y: number; tx: number; ty: number };

// points at most `step` apart from place p0 to p1,
// with unit tangents, none where the curve stalls
function between(nodes: CubicNode[], p0: number, p1: number, step: number): Mark[] {
  const out: Mark[] = [];
  for (let k = Math.floor(p0); k < p1 && k + 1 < nodes.length; k++) {
    const u0 = Math.max(0, p0 - k);
    const u1 = Math.min(1, p1 - k);
    if (u1 <= u0) continue;
    const a = nodes[k];
    const b = nodes[k + 1];
    const span =
      Math.hypot(a.c1x - a.x, a.c1y - a.y) +
      Math.hypot(a.c2x - a.c1x, a.c2y - a.c1y) +
      Math.hypot(b.x - a.c2x, b.y - a.c2y);
    const n = Math.max(1, Math.ceil((span * (u1 - u0)) / step));
    for (let j = 0; j <= n; j++) {
      const u = u0 + ((u1 - u0) * j) / n;
      const v = 1 - u;
      const dx = 3 * (v * v * (a.c1x - a.x) + 2 * v * u * (a.c2x - a.c1x) + u * u * (b.x - a.c2x));
      const dy = 3 * (v * v * (a.c1y - a.y) + 2 * v * u * (a.c2y - a.c1y) + u * u * (b.y - a.c2y));
      const speed = Math.hypot(dx, dy);
      if (speed === 0) continue;
      out.push({
        x: v * v * v * a.x + 3 * v * v * u * a.c1x + 3 * v * u * u * a.c2x + u * u * u * b.x,
        y: v * v * v * a.y + 3 * v * v * u * a.c1y + 3 * v * u * u * a.c2y + u * u * u * b.y,
        tx: dx / speed,
        ty: dy / speed,
      });
    }
  }
  return out;
}

// ---- scoring

class Stats {
  private xs: number[] = [];
  sum = 0;
  add(x: number) {
    this.xs.push(x);
    this.sum += x;
  }
  mean() {
    return this.xs.length === 0 ? NaN : this.sum / this.xs.length;
  }
  q(f: number) {
    if (this.xs.length === 0) return NaN;
    const s = Float64Array.from(this.xs).sort();
    return s[Math.floor(f * (s.length - 1))];
  }
}

type Scores = Map<string, number>;

function score(lib: Lib, recordings: Recording[]): Scores {
  let segments = 0;
  let bend = 0;
  const offInput = new Stats();
  const lag = new Stats();
  let moved = 0;
  let movedBehind = 0;
  let jumps = 0;
  let frameCount = 0;
  let fixes = 0;
  const offFix = new Stats();
  const direction = new Stats();
  let cornersFound = 0;
  let cornersFixed = 0;
  let cornersExtra = 0;
  let nodesOff = 0;

  for (const rec of recordings) {
    const z = rec.zoom;
    const px = 1 / z;
    for (const [index, raw] of rec.strokes.entries()) {
      // while drawing, a fit a frame as the app does
      const fs = frames(raw);
      let prev: Curve | undefined;
      const seen: typeof raw = [];
      let pen: P | undefined;
      for (const f of fs) {
        seen.push(...f);
        const curve: Curve = lib.fitCurve(seen, { zoom: z, now: f[0].t }, prev);
        const { samples, nodes } = curve;
        const fixed = Math.min(curve.settled, nodes.length - 1);
        const at = samples.find((s) => s.at === fixed) ?? samples[0];
        lag.add((samples[samples.length - 1].s - at.s) * z);

        const tip = f[f.length - 1];
        if (prev !== undefined && pen !== undefined) {
          // the last frame's unsettled ink, where this frame's isn't
          const from = Math.min(prev.settled, prev.nodes.length - 1);
          // px of curve times how far each moved: about
          // the ink pixels the brush would lose
          const now = new Segments(along(nodes, from, px), WIDTH * px);
          let all = 0;
          let behind = 0;
          for (const q of along(prev.nodes, from, px)) {
            const d = now.near(q, WIDTH * px) * z;
            all += d;
            const far = (p: P) => Math.hypot(q.x - p.x, q.y - p.y) * z > PEN;
            if (far(pen) && far(tip)) behind += d;
          }
          moved += all;
          movedBehind += behind;
          if (all > JUMP) jumps++;
        }
        frameCount++;
        prev = curve;
        pen = tip;
      }

      // finished
      const curve: Curve = lib.fitCurve(raw, { zoom: z });
      const ns = curve.nodes;
      segments += Math.max(0, ns.length - 1);
      bend += bending(ns, z);
      const input = new Segments(raw, 8 * px);
      for (const q of along(ns, 0, px)) offInput.add(input.near(q, 8 * px) * z);

      const edit = rec.edits.get(index);
      if (edit === undefined) continue;
      const fix = cubics(edit);
      for (const [lo, hi] of stretches(edit)) {
        fixes++;
        // the fit between the times of the stretch's ends
        const p0 = placeAt(curve, edit[lo].t);
        const p1 = placeAt(curve, edit[hi].t);
        const got = between(ns, p0, p1, px);
        const want = between(fix, lo, hi, px);
        if (got.length === 0 || want.length === 0) continue;
        const gotLine = new Segments(got, 8 * px);
        const wantLine = new Segments(want, 8 * px);
        const far = 1000 * px;
        for (const q of got) offFix.add(wantLine.near(q, far) * z);
        for (const q of want) offFix.add(gotLine.near(q, far) * z);
        for (const q of got) {
          let best = want[0];
          let bestD = Infinity;
          for (const w of want) {
            const d = Math.hypot(w.x - q.x, w.y - q.y);
            if (d < bestD) {
              best = w;
              bestD = d;
            }
          }
          // either way round
          const cos = Math.abs(q.tx * best.tx + q.ty * best.ty);
          direction.add((Math.acos(Math.min(1, cos)) * 180) / Math.PI);
        }

        const near = (a: P, b: P) => Math.hypot(a.x - b.x, a.y - b.y) * z < CORNER_HIT;
        const fixCorners = edit.slice(lo, hi + 1).filter((n) => n.corner);
        // the fix's times are rounded, so a node a
        // hair in from a cut is at the stretch's end
        const inside: CubicNode[] = [];
        for (let j = Math.ceil(p0 + EDGE); j < p1 - EDGE; j++) inside.push(ns[j]);
        const fitCorners = inside.filter((n) => n.corner);
        for (const c of edit.slice(lo + 1, hi)) {
          if (!c.corner) continue;
          cornersFixed++;
          if (fitCorners.some((n) => near(n, c))) cornersFound++;
        }
        cornersExtra += fitCorners.filter((n) => !fixCorners.some((c) => near(n, c))).length;
        nodesOff += Math.abs(inside.length - (hi - lo - 1));
      }
    }
  }

  const s: Scores = new Map();
  s.set("segments", segments);
  s.set("bending energy", bend);
  s.set("off the input, mean", offInput.mean());
  s.set("off the input, p99", offInput.q(0.99));
  s.set("settled ink behind the pen, median", lag.q(0.5));
  s.set("settled ink behind the pen, p90", lag.q(0.9));
  s.set("ink moved per frame, px²", moved / frameCount);
  s.set(`  of it over ${PEN}px behind the pen`, movedBehind / frameCount);
  s.set(`frames moving over ${JUMP}px²`, jumps);
  if (fixes > 0) {
    s.set("fixed stretches", fixes);
    s.set("off the fixes, mean", offFix.mean());
    s.set("off the fixes, p95", offFix.q(0.95));
    s.set("direction off the fixes, median °", direction.q(0.5));
    s.set("direction off the fixes, p90 °", direction.q(0.9));
    s.set(`corners found, of ${cornersFixed}`, cornersFound);
    s.set("corners not in the fixes", cornersExtra);
    s.set("nodes more or fewer than the fixes", nodesOff);
  }
  return s;
}

// higher is better for these
const HIGHER = /^corners found/;
// facts about the samples, not the fit
const INPUT = /^fixed stretches/;

const { flags } = parseArgs(process.argv.slice(2));
const ref = flags.get("base") || "HEAD";
const only = flags.has("only") ? new RegExp(flags.get("only")!) : null;
const pointer = flags.get("pointer");
const recordings = RECORDINGS.filter(
  (r) => (only === null || only.test(r.name)) && (pointer === undefined || r.pointer === pointer),
);
if (recordings.length === 0) throw new Error("no recordings match");

const now = score(await libNow(), recordings);
const changed = changedSince(ref);
const base = changed ? score(await libAt(ref), recordings) : now;

const strokes = recordings.reduce((n, r) => n + r.strokes.length, 0);
console.log(`${recordings.length} recordings, ${strokes} strokes; screen px`);
if (!changed) console.log(`rescrawl/src is as at ${ref}`);
const fmt = (v: number) =>
  Number.isNaN(v) ? "-" : Number.isInteger(v) || Math.abs(v) >= 100 ? v.toFixed(0) : v.toFixed(2);
const pad = (s: string, n: number) => s.padStart(n);
console.log(`\n${"".padEnd(38)}${pad(ref.slice(0, 10), 10)}${pad("now", 10)}${pad("change", 10)}`);
for (const [key, v] of now) {
  const b = base.get(key) ?? NaN;
  let change = "";
  if (changed && !INPUT.test(key) && b !== v && !Number.isNaN(b) && !Number.isNaN(v)) {
    const pct = b === 0 ? Infinity : ((v - b) / Math.abs(b)) * 100;
    const better = HIGHER.test(key) === v > b;
    change = `${pct > 0 ? "+" : ""}${Math.abs(pct) === Infinity ? "new" : pct.toFixed(1) + "%"} ${better ? "better" : "worse"}`;
  }
  console.log(`${key.padEnd(38)}${pad(fmt(b), 10)}${pad(fmt(v), 10)}  ${change}`);
}
