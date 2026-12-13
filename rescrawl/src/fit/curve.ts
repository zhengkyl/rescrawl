import type { Point } from "../math.ts";
import { type CurveOptions, resolveCurveOptions } from "../options.ts";
import { markCorners } from "./corners.ts";
import { type CubicFit, fitCubics } from "./cubics.ts";
import { retimeDuplicateTimestamps } from "./retime.ts";
import { type Sample, toSmoothSamples } from "./smooth.ts";

export type Curve = CubicFit & { zoom: number; tolerance: number };

export type FitCurve = (points: Point[], now?: number, prev?: Curve) => Curve;

export function makeFitCurve(options: Partial<CurveOptions> = {}): FitCurve {
  const o = resolveCurveOptions(options);
  return (points, now, prev) => {
    let fit: CubicFit = prev ?? { samples: [], nodes: [], settled: 0 };
    if (points.length > 0) {
      const { samples: smoothed, fixedS, timedS } = toSmoothSamples(points, o, now);

      markCorners(smoothed, o.windowMs);
      retimeDuplicateTimestamps(smoothed, o.frameMs, o.window);

      // till the next sample, or till now at the tip
      for (let i = 0; i < smoothed.length; i++) {
        const s = smoothed[i];
        const until = smoothed[i + 1]?.t ?? Math.max(s.tLast, now ?? s.tLast);
        s.stay = until - s.t;
      }

      // a hard corner's tangent is the chord to the next sample,
      // drop close following samples to keep sharp and avoid hooks
      const samples: Sample[] = [];
      let cornerS = -Infinity;
      for (let i = 0; i < smoothed.length; i++) {
        const sample = smoothed[i];
        if (sample.blend === 1) {
          cornerS = sample.s;
        } else if (i < smoothed.length - 1 && sample.s - cornerS < o.window) {
          // the longest stay, so dropping a sample
          // can't add slow moves up into a hold
          const corner = samples[samples.length - 1];
          corner.stay = Math.max(corner.stay, sample.stay);
          continue;
        }
        samples.push(sample);
      }

      let stableIndex = samples.length - 1;
      if (now != null) {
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
    return { ...fit, zoom: o.zoom, tolerance: o.tolerance };
  };
}
