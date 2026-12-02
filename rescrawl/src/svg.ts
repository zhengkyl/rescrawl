import type { CubicNode } from "./centerline/fit.ts";
import type { OutlineNode } from "./brush/outline.ts";

// coordinates are whole grid steps (10^-digits), so deltas don't drift
class Pen {
  private out = "";
  private cmd = "";
  private x = 0;
  private y = 0;
  private startX = 0;
  private startY = 0;
  private sep = false;
  private dotted = false;

  private digits: number;
  private k: number;

  constructor(digits: number) {
    this.digits = digits;
    this.k = Math.pow(10, digits);
  }

  private word(cmd: string) {
    if (cmd === this.cmd) return;
    this.out += cmd;
    this.cmd = cmd;
    this.sep = false;
  }

  private write(n: number) {
    const a = Math.abs(n);
    const whole = Math.floor(a / this.k);
    let frac = a - whole * this.k;
    let s = whole > 0 || frac === 0 ? String(whole) : "";
    if (frac > 0) {
      let width = this.digits;
      while (frac % 10 === 0) {
        frac /= 10;
        width--;
      }
      s += "." + String(frac).padStart(width, "0");
    }
    // "1.5.5" parses as two numbers, "12" ".5" would fuse into "12.5"
    if (n < 0) this.out += "-";
    else if (this.sep && !(s[0] === "." && this.dotted)) this.out += " ";
    this.out += s;
    this.sep = true;
    this.dotted = frac > 0;
  }

  private point(x: number, y: number) {
    this.write(Math.round(x * this.k) - this.x);
    this.write(Math.round(y * this.k) - this.y);
  }

  private move(x: number, y: number) {
    this.x = Math.round(x * this.k);
    this.y = Math.round(y * this.k);
  }

  moveTo(x: number, y: number) {
    this.word("m");
    this.point(x, y);
    this.move(x, y);
    this.startX = this.x;
    this.startY = this.y;
  }

  lineTo(x: number, y: number) {
    if (Math.round(x * this.k) === this.x && Math.round(y * this.k) === this.y) return;
    this.word("l");
    this.point(x, y);
    this.move(x, y);
  }

  curveTo(c1x: number, c1y: number, c2x: number, c2y: number, x: number, y: number) {
    this.word("c");
    this.point(c1x, c1y);
    this.point(c2x, c2y);
    this.point(x, y);
    this.move(x, y);
  }

  close() {
    this.out += "z";
    this.x = this.startX;
    this.y = this.startY;
    this.cmd = "";
    this.sep = false;
  }

  toString() {
    return this.out;
  }
}

const GRID = 0.2; // multiple of tolerance

export function gridDigits(tolerance: number): number {
  return Math.max(0, Math.ceil(Math.log10(1 / (GRID * tolerance))));
}

export function fitPath(ns: CubicNode[], digits: number): string {
  if (ns.length === 0) return "";
  const pen = new Pen(digits);
  pen.moveTo(ns[0].x, ns[0].y);
  // one node: a dot, drawn by its round cap
  if (ns.length === 1) return pen.toString() + "h0";
  for (let i = 1; i < ns.length; i++) {
    const a = ns[i - 1];
    const b = ns[i];
    pen.curveTo(a.c1x, a.c1y, a.c2x, a.c2y, b.x, b.y);
  }
  return pen.toString();
}

export function outlineCubicPath(pieces: OutlineNode[][], digits: number): string {
  const pen = new Pen(digits);
  for (const cs of pieces) {
    const n = cs.length;
    if (n < 2) continue;
    pen.moveTo(cs[0].x, cs[0].y);
    for (let i = 0; i < n; i++) {
      const a = cs[i];
      const b = cs[(i + 1) % n];
      // first handle on its own point: a straight stretch
      if (a.c1x === a.x && a.c1y === a.y) pen.lineTo(b.x, b.y);
      else pen.curveTo(a.c1x, a.c1y, a.c2x, a.c2y, b.x, b.y);
    }
    pen.close();
  }
  return pen.toString();
}

type P = [number, number];

const dist = (a: P, b: P) => Math.hypot(b[0] - a[0], b[1] - a[1]);
const mid = (a: P, b: P): P => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

// Cubic arc length: the true length lies between the chord and the control polygon. Split in
// half until they agree within 0.01, then take their mean.
export function cubicLength(a: P, b: P, c: P, d: P, depth = 0): number {
  const chord = dist(a, d);
  const polygon = dist(a, b) + dist(b, c) + dist(c, d);
  if (polygon - chord < 0.01 || depth > 16) return (chord + polygon) / 2;
  const ab = mid(a, b);
  const bc = mid(b, c);
  const cd = mid(c, d);
  const abc = mid(ab, bc);
  const bcd = mid(bc, cd);
  const m = mid(abc, bcd);
  return cubicLength(a, ab, abc, m, depth + 1) + cubicLength(m, bcd, cd, d, depth + 1);
}

// `t`: ms; `s`: arc length along the fitted path at t
export type ArcKey = { t: number; s: number };

// Arc length over time at the nodes: a key where the pen reached each node, and a second
// where it left if it dwelled there. Times are kept in order in case a node's times overlap
// its neighbor's.
export function arcKeys(ns: CubicNode[]): ArcKey[] {
  const keys: ArcKey[] = [];
  let s = 0;
  let t = -Infinity;
  ns.forEach((n, i) => {
    if (i > 0) {
      const a = ns[i - 1];
      s += cubicLength([a.x, a.y], [a.c1x, a.c1y], [a.c2x, a.c2y], [n.x, n.y]);
    }
    t = Math.max(t, n.tStart);
    keys.push({ t, s });
    if (n.tEnd > t) {
      t = n.tEnd;
      keys.push({ t, s });
    }
  });
  return keys;
}

// Douglas-Peucker on the keys, with the error measured in time: how far a dropped key's time
// is from when the line between the kept keys reaches its arc length. Keys at the same arc
// length as both ends lie on the line. Infinity keeps the first and last key, which plays
// the stroke at constant speed.
export function simplifyArcKeys(keys: ArcKey[], tolerance: number): ArcKey[] {
  if (keys.length <= 2) return keys;
  const keep = new Array<boolean>(keys.length).fill(false);
  keep[0] = true;
  keep[keys.length - 1] = true;
  const split = (from: number, to: number) => {
    const a = keys[from];
    const b = keys[to];
    let worst = -1;
    let worstError = tolerance;
    for (let i = from + 1; i < to; i++) {
      const k = keys[i];
      const t = b.s > a.s ? a.t + ((k.s - a.s) / (b.s - a.s)) * (b.t - a.t) : k.t;
      const error = Math.abs(k.t - t);
      if (error > worstError) {
        worst = i;
        worstError = error;
      }
    }
    if (worst < 0) return;
    keep[worst] = true;
    split(from, worst);
    split(worst, to);
  };
  split(0, keys.length - 1);
  return keys.filter((_, i) => keep[i]);
}
