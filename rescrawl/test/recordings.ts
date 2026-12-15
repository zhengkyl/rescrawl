import { readdirSync, readFileSync } from "node:fs";
import type { Point } from "../src/math.ts";

// a node of a curve edited by hand,
// see website/src/recording.ts
export type EditNode = {
  x: number;
  y: number;
  t: number;
  ix: number;
  iy: number;
  ox: number;
  oy: number;
  corner: boolean;
  edited: boolean;
};

// `pointer`: PointerEvent.pointerType, when known
// `sizes`: each stroke's brush size, drawing px
// `edits`: hand-edited curves by stroke index
// `knobs`: the app's knobs when they were drawn
export type Recording = {
  name: string;
  zoom: number;
  pointer?: string;
  strokes: Point[][];
  sizes: number[];
  edits: Map<number, EditNode[]>;
  knobs: Record<string, unknown>;
};

const SAMPLES = new URL("./samples/", import.meta.url);
const DATED = "2026-10-01T17-26-38-".length;

// see website/src/recording.ts
// strokes in a row at one zoom, pointer and knobs make
// one recording
function readScrawl(file: string): Recording[] {
  const out: Recording[] = [];
  // the label after the date, or the date without one
  const base = file.slice(0, file.lastIndexOf("."));
  const name = base.length > DATED ? base.slice(DATED) : base;
  const text = readFileSync(new URL(file, SAMPLES), "utf8");
  let zoom = 1;
  let size = 16;
  let pointer: string | undefined;
  let knobs: Record<string, unknown> = {};
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (line === "") continue;
    if (line.startsWith("# knobs ")) {
      knobs = JSON.parse(line.slice("# knobs ".length));
      continue;
    }
    if (line.startsWith("#")) {
      // a directive line restates the pointer
      if (!line.includes("=")) continue;
      const z = /\bzoom=(\S+)/.exec(line);
      if (z != null) zoom = Number(z[1]);
      const w = /\bsize=(\S+)/.exec(line);
      if (w != null) size = Number(w[1]);
      pointer = /\bpointer=(\S+)/.exec(line)?.[1];
      continue;
    }
    // the curve of the stroke above
    if (line.startsWith("~")) {
      const rec = out[out.length - 1];
      const stroke = rec.strokes[rec.strokes.length - 1];
      rec.edits.set(rec.strokes.length - 1, readNodes(line.slice(1), stroke[0].t));
      continue;
    }
    const at = { x: 0, y: 0, t: 0, p: 0 };
    const points = line.split(";").map((token): Point => {
      const [dx, dy, dt, dp] = token.split(",").map(Number);
      at.x += dx;
      at.y += dy;
      at.t += dt;
      if (dp == null) return { x: at.x, y: at.y, t: at.t };
      at.p += dp;
      return { x: at.x, y: at.y, t: at.t, p: at.p };
    });
    const last = out[out.length - 1];
    if (last?.zoom === zoom && last.pointer === pointer && last.knobs === knobs) {
      last.strokes.push(points);
      last.sizes.push(size);
    } else
      out.push({
        name: out.length === 0 ? name : `${name} ${out.length + 1}`,
        zoom,
        pointer,
        strokes: [points],
        sizes: [size],
        edits: new Map(),
        knobs,
      });
  }
  return out;
}

function readNodes(line: string, start: number): EditNode[] {
  const at = { x: 0, y: 0, t: start };
  return line.split(";").map((token) => {
    const [dx, dy, dt, ix, iy, ox, oy, flags = ""] = token.split(",");
    at.x += Number(dx);
    at.y += Number(dy);
    at.t += Number(dt);
    const { x, y, t } = at;
    return {
      x,
      y,
      t,
      ix: x + Number(ix),
      iy: y + Number(iy),
      ox: x + Number(ox),
      oy: y + Number(oy),
      corner: flags.includes("c"),
      edited: flags.includes("e"),
    };
  });
}

export const RECORDINGS: Recording[] = readdirSync(SAMPLES)
  .filter((file) => file.endsWith(".rawscrawl"))
  .flatMap(readScrawl);

// points that arrived together
export function frames(points: Point[]): Point[][] {
  const out: Point[][] = [];
  for (const p of points) {
    const last = out[out.length - 1];
    if (last && last[0].t === p.t) last.push(p);
    else out.push([p]);
  }
  return out;
}
