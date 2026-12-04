import { type Curve, fitCurve } from "../src/fit/curve.ts";
import type { Point } from "../src/math.ts";
import { buildOutline } from "../src/outline/outline.ts";
import { writeCurve, writeOutline } from "../src/write.ts";
import { frames, RECORDINGS } from "./recordings.ts";

// ms per frame while drawing, as the app draws
// each frame's time is the median of its runs
// Run: pnpm bench

const RUNS = 15;

const all = RECORDINGS.flatMap(({ name, zoom, strokes }) =>
  strokes.map((points) => ({ name, zoom, frames: frames(points) })),
);

const BRUSHES = {
  curve: (c: Curve) => writeCurve(c),
  outline: (c: Curve) => writeOutline(buildOutline(c)),
};
for (const [brush, draw] of Object.entries(BRUSHES)) {
  const times: number[] = [];
  let slowest = { ms: 0, name: "", frame: 0 };
  for (const stroke of all) {
    const runs: number[][] = stroke.frames.map(() => []);
    for (let run = 0; run < RUNS; run++) {
      let curve: Curve | undefined;
      const points: Point[] = [];
      stroke.frames.forEach((frame, f) => {
        points.push(...frame);
        const start = performance.now();
        curve = fitCurve(points, { zoom: stroke.zoom, now: frame[0].t }, curve);
        draw(curve);
        runs[f].push(performance.now() - start);
      });
    }
    runs.forEach((ms, frame) => {
      const median = ms.sort((a, b) => a - b)[RUNS >> 1];
      times.push(median);
      if (median > slowest.ms) slowest = { ms: median, name: stroke.name, frame };
    });
  }
  const mean = times.reduce((a, b) => a + b, 0) / times.length;
  console.log(
    `${brush.padEnd(8)} ${times.length} frames, ${mean.toFixed(3)} ms mean, ` +
      `${slowest.ms.toFixed(3)} ms slowest (${slowest.name}, frame ${slowest.frame})`,
  );
}
