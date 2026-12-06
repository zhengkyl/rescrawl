import { readdirSync, readFileSync } from "node:fs";
import type { Point } from "../src/math.ts";

export type Recording = { name: string; zoom: number; strokes: Point[][] };

const SAMPLES = new URL("./samples/", import.meta.url);
const DATED = "2026-10-01T17-26-38-".length;

// the label after the date, or the date without one
function nameOf(file: string): string {
  const base = file.slice(0, file.lastIndexOf("."));
  return base.length > DATED ? base.slice(DATED) : base;
}

function readSample(file: string): Recording {
  const { zoom, points } = JSON.parse(readFileSync(new URL(file, SAMPLES), "utf8"));
  return { name: nameOf(file), zoom, strokes: [points] };
}

// the app's format, see website/src/scrawl.ts
// strokes in a row at one zoom make one recording
function readScrawl(url: URL, name: string): Recording[] {
  const out: Recording[] = [];
  let zoom = 1;
  for (const raw of readFileSync(url, "utf8").split("\n")) {
    const line = raw.trim();
    if (line === "") continue;
    if (line.startsWith("#")) {
      const directive = /\bzoom=(\S+)/.exec(line);
      if (directive !== null) zoom = Number(directive[1]);
      continue;
    }
    const at = { x: 0, y: 0, t: 0, p: 0 };
    const points = line.split(";").map((token): Point => {
      const [dx, dy, dt, dp] = token.split(",").map(Number);
      at.x += dx;
      at.y += dy;
      at.t += dt;
      if (dp === undefined) return { x: at.x, y: at.y, t: at.t };
      at.p += dp;
      return { x: at.x, y: at.y, t: at.t, p: at.p };
    });
    const last = out[out.length - 1];
    if (last?.zoom === zoom) last.strokes.push(points);
    else
      out.push({
        name: out.length === 0 ? name : `${name} ${out.length + 1}`,
        zoom,
        strokes: [points],
      });
  }
  return out;
}

export const RECORDINGS: Recording[] = [
  ...readScrawl(new URL("./page.scrawl", import.meta.url), "page.scrawl"),
  ...readScrawl(new URL("./short.scrawl", import.meta.url), "short.scrawl"),
  ...readdirSync(SAMPLES).flatMap((file) => {
    if (file.endsWith(".json")) return [readSample(file)];
    if (file.endsWith(".scrawl")) return readScrawl(new URL(file, SAMPLES), nameOf(file));
    return [];
  }),
];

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
