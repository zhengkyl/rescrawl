// Draws a recording's fit as an SVG: input points orange, samples
// green, the curve cyan, nodes blue (corners square) and handles
// pink, over any fix in violet, its edited nodes ringed.
// With --base, the library at that ref beside it.
// usage: pnpm render <name regex> [--stroke k] [--base <ref>]
//   [--box x0,y0,x1,y1] [--scale n] [--out file.svg]
// --box: drawing px to show, all the strokes shown by default
// --scale: screen px per drawing px, 2 by default
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import type { Curve } from "../src/index.ts";
import { type Lib, libAt, libNow, parseArgs } from "./lib.ts";
import { type EditNode, RECORDINGS } from "./recordings.ts";

const { flags, rest } = parseArgs(process.argv.slice(2));
const pattern = new RegExp(rest[0] ?? ".");
const rec =
  RECORDINGS.find((r) => r.name === rest[0]) ?? RECORDINGS.find((r) => pattern.test(r.name));
if (rec === undefined) throw new Error(`no recording matches ${pattern}`);
const picks = flags.has("stroke") ? [Number(flags.get("stroke"))] : rec.strokes.map((_, i) => i);
const strokes = picks.map((i) => rec.strokes[i]);
const scale = Number(flags.get("scale") ?? 2);
const base = flags.get("base");

let box: number[];
if (flags.has("box")) {
  box = flags.get("box")!.split(",").map(Number);
} else {
  const ps = strokes.flat();
  const pad = 10;
  box = [
    Math.min(...ps.map((p) => p.x)) - pad,
    Math.min(...ps.map((p) => p.y)) - pad,
    Math.max(...ps.map((p) => p.x)) + pad,
    Math.max(...ps.map((p) => p.y)) + pad,
  ];
}
const [x0, y0, x1, y1] = box;
const w = (x1 - x0) * scale;
const h = (y1 - y0) * scale;
const TITLE = 24;

// screen px within a panel
const X = (x: number) => ((x - x0) * scale).toFixed(2);
const Y = (y: number) => ((y - y0) * scale).toFixed(2);

function fixPath(ns: EditNode[]): string {
  let d = `M${X(ns[0].x)} ${Y(ns[0].y)}`;
  for (let k = 0; k + 1 < ns.length; k++) {
    const a = ns[k];
    const b = ns[k + 1];
    d += `C${X(a.ox)} ${Y(a.oy)} ${X(b.ix)} ${Y(b.iy)} ${X(b.x)} ${Y(b.y)}`;
  }
  return d;
}

function panel(lib: Lib, title: string): string {
  let out = `<text x="4" y="16" font-family="sans-serif" font-size="13">${title}</text>`;
  // a nested svg clips to its box
  out += `<svg y="${TITLE}" width="${w}" height="${h}">`;
  out += `<rect width="${w}" height="${h}" fill="#fff" stroke="#ddd"/>`;
  let nodes = 0;
  for (const index of picks) {
    const raw = rec!.strokes[index];
    const fix = rec!.edits.get(index);
    if (fix !== undefined) {
      out += `<path d="${fixPath(fix)}" fill="none" stroke="#7c3aed" stroke-width="4" opacity="0.35"/>`;
      for (const n of fix.filter((n) => n.edited)) {
        out += `<circle cx="${X(n.x)}" cy="${Y(n.y)}" r="6" fill="none" stroke="#7c3aed" stroke-width="1.5"/>`;
      }
    }
    const curve: Curve = lib.fitCurve(raw, { zoom: rec!.zoom });
    const ns = curve.nodes;
    nodes += ns.length;
    let d = `M${X(ns[0].x)} ${Y(ns[0].y)}`;
    let handles = "";
    for (let k = 0; k + 1 < ns.length; k++) {
      const a = ns[k];
      const b = ns[k + 1];
      d += `C${X(a.c1x)} ${Y(a.c1y)} ${X(a.c2x)} ${Y(a.c2y)} ${X(b.x)} ${Y(b.y)}`;
      handles += `M${X(a.x)} ${Y(a.y)}L${X(a.c1x)} ${Y(a.c1y)}M${X(b.x)} ${Y(b.y)}L${X(a.c2x)} ${Y(a.c2y)}`;
    }
    out += `<path d="${handles}" fill="none" stroke="#ec4899" stroke-width="1"/>`;
    out += `<path d="${d}" fill="none" stroke="#06b6d4" stroke-width="1.5"/>`;
    for (const s of curve.samples) {
      out += `<circle cx="${X(s.x)}" cy="${Y(s.y)}" r="3.5" fill="none" stroke="#22c55e"/>`;
    }
    for (const p of raw) out += `<circle cx="${X(p.x)}" cy="${Y(p.y)}" r="1.5" fill="#f59e0b"/>`;
    for (const n of ns) {
      out += n.corner
        ? `<rect x="${(+X(n.x) - 3.5).toFixed(2)}" y="${(+Y(n.y) - 3.5).toFixed(2)}" width="7" height="7" fill="#1d4ed8"/>`
        : `<circle cx="${X(n.x)}" cy="${Y(n.y)}" r="2.5" fill="#1d4ed8"/>`;
    }
  }
  return out.replace(title, `${title}: ${nodes} nodes`) + "</svg>";
}

const panels = [panel(await libNow(), "now")];
if (base !== undefined) panels.unshift(panel(await libAt(base), base));
const gap = 16;
const width = panels.length * w + (panels.length - 1) * gap;
let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${h + TITLE}">`;
svg += `<rect width="100%" height="100%" fill="#f8fafc"/>`;
panels.forEach((p, i) => (svg += `<g transform="translate(${i * (w + gap)} 0)">${p}</g>`));
svg += "</svg>";

const name = `${rec.name}${flags.has("stroke") ? `-${flags.get("stroke")}` : ""}`.replace(
  /\W+/g,
  "-",
);
const out = flags.get("out") ?? fileURLToPath(new URL(`./out/${name}.svg`, import.meta.url));
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, svg);
console.log(
  `${out}: ${rec.name}, ${strokes.length} strokes, box ${box.map((v) => v.toFixed(0)).join(",")}`,
);
