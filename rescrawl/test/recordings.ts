import { readdirSync, readFileSync } from "node:fs";
import type { Point3 } from "../src/math.ts";

export type Recording = { name: string; zoom: number; strokes: Point3[][] };

const DATED = "2026-10-01T17-26-38-".length;

function readSample(file: string): Recording {
  const url = new URL(`./samples/${file}`, import.meta.url);
  const { zoom, points } = JSON.parse(readFileSync(url, "utf8"));
  return { name: file.slice(DATED, -".json".length), zoom, strokes: [points] };
}

// no comments or directives
function readScrawl(file: string): Recording {
  const text = readFileSync(new URL(`./${file}`, import.meta.url), "utf8");
  const strokes = text
    .trim()
    .split("\n")
    .map((line) => {
      const at = { x: 0, y: 0, t: 0 };
      return line.split(";").map((token) => {
        const [dx, dy, dt] = token.split(",").map(Number);
        at.x += dx;
        at.y += dy;
        at.t += dt;
        return { ...at };
      });
    });
  return { name: file, zoom: 1, strokes };
}

export const RECORDINGS: Recording[] = [
  readScrawl("page.scrawl"),
  readScrawl("short.scrawl"),
  ...readdirSync(new URL("./samples/", import.meta.url)).map(readSample),
];

// points that arrived together
export function frames(points: Point3[]): Point3[][] {
  const out: Point3[][] = [];
  for (const p of points) {
    const last = out[out.length - 1];
    if (last && last[0].t === p.t) last.push(p);
    else out.push([p]);
  }
  return out;
}
