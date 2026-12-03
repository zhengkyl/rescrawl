import { readdirSync, readFileSync } from "node:fs";
import { Centerline } from "../src/centerline/Centerline.ts";
import type { CubicNode } from "../src/centerline/fit.ts";
import type { Point3 } from "../src/math.ts";
import { INK_DEFAULTS, resolveOptions } from "../src/options.ts";
import { type ArcKey, arcKeys, simplifyArcKeys } from "../src/svg.ts";

// How far an animation that follows arcKeys strays from the recorded pen. Each raw point is
// projected onto the fitted path to get its arc length. Time error: ms between the raw
// point's time and when the animation reaches that arc length. Path error: drawing px along
// the path between the raw point and the animation at the raw point's time.
// Mouse samples are frame-coalesced at 60 Hz, so points sharing a timestamp put about 16 ms
// of error in the raw times.
// Run: pnpm timing

const TOLERANCES = [0, 10, 25, 50, 100, 200, Infinity]; // ms

type Polyline = { x: number[]; y: number[]; s: number[] };

// the fitted path sampled every 0.25 drawing px or finer
function polyline(ns: CubicNode[]): Polyline {
  const out: Polyline = { x: [ns[0].x], y: [ns[0].y], s: [0] };
  for (let k = 1; k < ns.length; k++) {
    const a = ns[k - 1];
    const b = ns[k];
    const span =
      Math.hypot(a.c1x - a.x, a.c1y - a.y) +
      Math.hypot(a.c2x - a.c1x, a.c2y - a.c1y) +
      Math.hypot(b.x - a.c2x, b.y - a.c2y);
    const n = Math.max(1, Math.ceil(span * 4));
    for (let j = 1; j <= n; j++) {
      const u = j / n;
      const v = 1 - u;
      const x = v * v * v * a.x + 3 * v * v * u * a.c1x + 3 * v * u * u * a.c2x + u * u * u * b.x;
      const y = v * v * v * a.y + 3 * v * v * u * a.c1y + 3 * v * u * u * a.c2y + u * u * u * b.y;
      const last = out.s.length - 1;
      out.s.push(out.s[last] + Math.hypot(x - out.x[last], y - out.y[last]));
      out.x.push(x);
      out.y.push(y);
    }
  }
  return out;
}

// Arc length of each raw point. The search moves forward along the path from the previous
// match, so a loop that crosses itself doesn't jump to the other pass.
function project(raw: Point3[], line: Polyline): number[] {
  const out: number[] = [];
  let from = 0;
  let prev = raw[0];
  for (const p of raw) {
    const reach = line.s[from] + 2 * Math.hypot(p.x - prev.x, p.y - prev.y) + 4;
    let best = from;
    let bestD = Infinity;
    for (let i = Math.max(0, from - 8); i < line.s.length && line.s[i] <= reach; i++) {
      const d = Math.hypot(line.x[i] - p.x, line.y[i] - p.y);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    out.push(line.s[best]);
    from = best;
    prev = p;
  }
  return out;
}

// arc length of the animation at time t
function arcAt(keys: ArcKey[], t: number): number {
  if (t <= keys[0].t) return keys[0].s;
  for (let i = 1; i < keys.length; i++) {
    const a = keys[i - 1];
    const b = keys[i];
    if (t <= b.t) return b.t > a.t ? a.s + ((t - a.t) / (b.t - a.t)) * (b.s - a.s) : b.s;
  }
  return keys[keys.length - 1].s;
}

// Ms from t to the span of times the animation spends within `slack` px of arc length s. The
// raw points stray from the fitted path by up to the fit tolerance, so a pen held still
// projects a fraction of a px either side of where the animation pauses.
function timeError(keys: ArcKey[], s: number, t: number, slack: number): number {
  const lo = s - slack;
  const hi = s + slack;
  // first time the animation reaches lo
  let first = keys[0].t;
  for (let i = 1; i < keys.length && keys[i - 1].s < lo; i++) {
    const a = keys[i - 1];
    const b = keys[i];
    first = b.s >= lo ? a.t + ((lo - a.s) / (b.s - a.s)) * (b.t - a.t) : b.t;
  }
  // last time the animation is at or before hi
  let last = keys[keys.length - 1].t;
  for (let i = keys.length - 1; i > 0 && keys[i].s > hi; i--) {
    const a = keys[i - 1];
    const b = keys[i];
    last = a.s <= hi ? a.t + ((hi - a.s) / (b.s - a.s)) * (b.t - a.t) : a.t;
  }
  return t < first ? first - t : t > last ? t - last : 0;
}

const quantile = (xs: number[], q: number) => {
  const sorted = [...xs].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
};

const dir = new URL("./samples/", import.meta.url);
const rows: string[][] = [];
const total = new Map<number, { keys: number; time: number[]; path: number[] }>();
for (const file of readdirSync(dir).filter((f) => f.endsWith(".json"))) {
  const sample = JSON.parse(readFileSync(new URL(file, dir), "utf8"));
  const raw: Point3[] = sample.raw;
  if (raw.length < 2) continue;
  const zoom = sample.zoom ?? 1;
  const slack = INK_DEFAULTS.tolerance / zoom;
  const line = new Centerline([], resolveOptions({ zoom }));
  for (const p of raw) line.update(p);
  const nodes = line.end().nodes;
  if (nodes.length < 2) continue;
  const all = arcKeys(nodes);
  // the export starts and ends each stroke at its first and last raw point
  all[0] = { ...all[0], t: raw[0].t };
  all[all.length - 1] = { ...all[all.length - 1], t: raw[raw.length - 1].t };
  const s = project(raw, polyline(nodes));
  const label = String(sample.label ?? file).slice(0, 28);
  for (const tol of TOLERANCES) {
    const keys = simplifyArcKeys(all, tol);
    const time = raw.map((p, i) => timeError(keys, s[i], p.t, slack));
    const path = raw.map((p, i) => Math.abs(arcAt(keys, p.t) - s[i]));
    const sum = total.get(tol) ?? { keys: 0, time: [], path: [] };
    sum.keys += keys.length;
    sum.time.push(...time);
    sum.path.push(...path);
    total.set(tol, sum);
    rows.push([
      tol === TOLERANCES[0] ? label : "",
      String(tol),
      String(keys.length),
      quantile(time, 0.5).toFixed(0),
      quantile(time, 0.95).toFixed(0),
      Math.max(...time).toFixed(0),
      quantile(path, 0.95).toFixed(1),
      Math.max(...path).toFixed(1),
    ]);
  }
}
for (const tol of TOLERANCES) {
  const { keys, time, path } = total.get(tol)!;
  rows.push([
    tol === TOLERANCES[0] ? "all samples" : "",
    String(tol),
    String(keys),
    quantile(time, 0.5).toFixed(0),
    quantile(time, 0.95).toFixed(0),
    Math.max(...time).toFixed(0),
    quantile(path, 0.95).toFixed(1),
    Math.max(...path).toFixed(1),
  ]);
}

const head = ["sample", "tol ms", "keys", "time p50", "p95", "max", "path p95", "max"];
const widths = head.map((h, c) => Math.max(h.length, ...rows.map((r) => r[c].length)));
const fmt = (r: string[]) =>
  r.map((v, c) => (c === 0 ? v.padEnd(widths[c]) : v.padStart(widths[c]))).join("  ");
console.log(fmt(head));
for (const r of rows) console.log(fmt(r));
