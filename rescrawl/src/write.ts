import type { Curve } from "./fit/curve.ts";
import type { Outline } from "./outline/outline.ts";

// coordinates are whole grid steps (10^-decimals)
// so deltas don't drift
class PathWriter {
  private out = "";
  private cmd = "";
  private x = 0;
  private y = 0;
  private sep = false;
  private dotted = false;

  private decimals: number;
  private k: number;

  constructor(decimals: number) {
    this.decimals = decimals;
    this.k = Math.pow(10, decimals);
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
      let width = this.decimals;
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

  // absolute, so paths can be joined
  moveTo(x: number, y: number) {
    this.word("M");
    this.x = 0;
    this.y = 0;
    this.point(x, y);
    this.move(x, y);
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

  // drawn by a round cap
  dot() {
    this.word("h");
    this.write(0);
  }

  close() {
    this.word("z");
  }

  toString() {
    return this.out;
  }
}

const GRID = 0.2; // multiple of tolerance

// rounding stays within a fifth of the tolerance
export function decimalsFor(tolerance: number): number {
  return Math.max(0, Math.ceil(Math.log10(1 / (GRID * tolerance))));
}

// to stroke with round caps and joins
export function writeCurve(
  curve: Pick<Curve, "nodes" | "tolerance">,
  decimals = decimalsFor(curve.tolerance),
): string {
  const ns = curve.nodes;
  if (ns.length === 0) return "";
  const path = new PathWriter(decimals);
  path.moveTo(ns[0].x, ns[0].y);
  if (ns.length === 1) path.dot();
  for (let i = 1; i < ns.length; i++) {
    const a = ns[i - 1];
    const b = ns[i];
    path.curveTo(a.c1x, a.c1y, a.c2x, a.c2y, b.x, b.y);
  }
  return path.toString();
}

// shapes joined, fill nonzero
export function writeOutline(outline: Outline, decimals = decimalsFor(outline.tolerance)): string {
  const path = new PathWriter(decimals);
  for (const { nodes: cs } of outline.shapes) {
    const n = cs.length;
    if (n < 2) continue;
    path.moveTo(cs[0].x, cs[0].y);
    for (let i = 0; i < n; i++) {
      const a = cs[i];
      const b = cs[(i + 1) % n];
      // first handle on its own point: a straight stretch
      if (a.c1x === a.x && a.c1y === a.y) path.lineTo(b.x, b.y);
      else path.curveTo(a.c1x, a.c1y, a.c2x, a.c2y, b.x, b.y);
    }
    path.close();
  }
  return path.toString();
}
