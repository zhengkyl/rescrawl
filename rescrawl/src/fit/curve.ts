import type { Point } from "../math.ts";
import { type CurveOptions, resolveCurveOptions } from "../options.ts";
import { markCorners } from "./corners.ts";
import { type CubicFit, fitCubics } from "./cubics.ts";
import { retimeDuplicateTimestamps } from "./retime.ts";
import { type Sample, toSmoothSamples } from "./smooth.ts";

// `nodes[0..settled)` never change while drawing
// `zoom`, `tolerance`: for brushes to match the fit
export type Curve = CubicFit & { zoom: number; tolerance: number };

// `now`: the time, while the pen is still down
// `prev`: the last result, only faster
// pass it only if points were added to the end
export function fitCurve(
  points: Point[],
  options: Partial<CurveOptions> & { now?: number } = {},
  prev?: Curve,
): Curve {
  const { now, ...given } = options;
  const o = resolveCurveOptions(given);
  let fit: CubicFit = prev ?? { samples: [], nodes: [], settled: 0 };
  if (points.length > 0) {
    const { samples: smoothed, fixedS, timedS } = toSmoothSamples(points, o, now);
    // a corner reads the window each side
    const arm = o.windowPx;
    // a corner reads its arm, then the arm of a sharper
    // corner after it
    const reach = 2 * arm;
    markCorners(smoothed, arm, o.windowMs);
    retimeDuplicateTimestamps(smoothed, o.frameMs, reach);

    // The hand rounds a corner, so the steps out of it
    // within its arm point across the turn. Those samples
    // go, except the stroke's last.
    const samples: Sample[] = [];
    let cornerS = -Infinity;
    for (let i = 0; i < smoothed.length; i++) {
      const sample = smoothed[i];
      if (sample.corner) cornerS = sample.s;
      else if (sample.s - cornerS < arm && i < smoothed.length - 1) continue;
      samples.push(sample);
    }

    let stableIndex = samples.length - 1;
    if (now !== undefined) {
      const tip = samples[samples.length - 1];
      tip.tOut = Math.max(tip.tOut, now);

      // nothing reads more than reach past a sample, or
      // what came after windowMs
      while (
        stableIndex >= 0 &&
        fixedS - samples[stableIndex].s <= reach &&
        samples[stableIndex].s > timedS
      ) {
        stableIndex--;
      }
    }
    fit = fitCubics(samples, o, stableIndex, fit, now === undefined);
  }
  return { ...fit, zoom: o.zoom, tolerance: o.tolerancePx };
}
