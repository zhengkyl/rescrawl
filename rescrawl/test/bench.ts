import { type Curve, makeFitCurve } from "../src/fit/curve.ts";
import type { Point } from "../src/math.ts";
import { makeOutlineCurve, type OutlineCurve } from "../src/outline/outline.ts";
import { writeCurve, writeOutline } from "../src/write.ts";
import { frames, RECORDINGS } from "./recordings.ts";

// ms per frame while drawing, as the app draws
// each frame's time is the median of its runs
// Run: pnpm bench

const RUNS = 15;

// made once a stroke, as the app does at pointer down
const all = RECORDINGS.flatMap(({ name, zoom, pointer, strokes }) => {
  const fit = makeFitCurve({ zoom });
  const outline = makeOutlineCurve({}, pointer === "pen" ? undefined : {});
  return strokes.map((points) => ({ name, fit, outline, frames: frames(points) }));
});

const BRUSHES: Record<string, (c: Curve, outline: OutlineCurve) => string> = {
  curve: (c) => writeCurve(c),
  outline: (c, outline) => writeOutline(outline(c)),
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
        curve = stroke.fit(points, frame[0].t, curve);
        draw(curve, stroke.outline);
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
