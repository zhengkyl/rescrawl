import type { Point } from "../math.ts";
import { type CurveOptions, resolveCurveOptions } from "../options.ts";
import { CORNER_ARM, markCorners } from "./corners.ts";
import { type CubicFit, fitCubics } from "./cubics.ts";
import { retimeDuplicateTimestamps } from "./retime.ts";
import { toSmoothSamples } from "./smooth.ts";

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
    const { samples, fixedIndex } = toSmoothSamples(points, o, now === undefined);
    const arm = CORNER_ARM / o.zoom;
    // a corner reads its arm, then the arm of a sharper
    // corner after it
    const reach = 2 * arm;
    retimeDuplicateTimestamps(samples, o.framePeriod, reach);
    markCorners(samples, arm);

    let stableIndex = samples.length - 1;
    if (now !== undefined) {
      const tip = samples[samples.length - 1];
      tip.tOut = Math.max(tip.tOut, now);

      // nothing reads more than reach past a sample
      stableIndex = fixedIndex - 1;
      while (stableIndex >= 0 && samples[fixedIndex].s - samples[stableIndex].s <= reach) {
        stableIndex--;
      }
    }
    fit = fitCubics(samples, o, stableIndex, fit);
  }
  return { ...fit, zoom: o.zoom, tolerance: o.tolerance };
}
