import { LineBrush } from "../src/brush/LineBrush.ts";
import { OutlineBrush } from "../src/brush/OutlineBrush.ts";
import { Ink } from "../src/Ink.ts";
import { frames, RECORDINGS } from "./recordings.ts";

// ms per frame while drawing, as the app draws
// each frame's time is the median of its runs
// Run: pnpm bench

const RUNS = 15;

const all = RECORDINGS.flatMap(({ name, zoom, strokes }) =>
  strokes.map((points) => ({ name, zoom, frames: frames(points) })),
);

for (const [brush, Brush] of Object.entries({ line: LineBrush, outline: OutlineBrush })) {
  const times: number[] = [];
  let slowest = { ms: 0, name: "", frame: 0 };
  for (const stroke of all) {
    const runs: number[][] = stroke.frames.map(() => []);
    for (let run = 0; run < RUNS; run++) {
      const ink = new Ink(Brush, { zoom: stroke.zoom });
      stroke.frames.forEach((frame, f) => {
        const start = performance.now();
        for (const p of frame) ink.update(p);
        ink.draw(frame[0].t);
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
