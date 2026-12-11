import type { Point } from "../math.ts";
import { type CurveOptions, resolveCurveOptions } from "../options.ts";
import { markCorners } from "./corners.ts";
import { type CubicFit, fitCubics } from "./cubics.ts";
import { retimeDuplicateTimestamps } from "./retime.ts";
import { type Sample, toSmoothSamples } from "./smooth.ts";

export type Curve = CubicFit & { zoom: number; tolerance: number; frameMs: number };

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

    markCorners(smoothed, o.windowMs);
    retimeDuplicateTimestamps(smoothed, o.frameMs, o.window);

    // a hard corner's tangent is the chord to the next sample,
    // drop close following samples to keep sharp and avoid hooks
    const samples: Sample[] = [];
    let cornerS = -Infinity;
    for (let i = 0; i < smoothed.length; i++) {
      const sample = smoothed[i];
      if (sample.blend === 1) {
        cornerS = sample.s;
      } else if (i < smoothed.length - 1 && sample.s - cornerS < o.window) {
        continue;
      }
      samples.push(sample);
    }

    let stableIndex = samples.length - 1;
    if (now !== undefined) {
      const tip = samples[samples.length - 1];
      tip.tOut = Math.max(tip.tOut, now);

      while (
        stableIndex >= 0 &&
        fixedS - samples[stableIndex].s <= o.window &&
        samples[stableIndex].s > timedS
      ) {
        stableIndex--;
      }
    }
    fit = fitCubics(samples, o, stableIndex, fit, now == null);
  }
  return { ...fit, zoom: o.zoom, tolerance: o.tolerance, frameMs: o.frameMs };
}
