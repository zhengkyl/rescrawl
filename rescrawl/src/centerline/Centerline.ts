import { markCorners } from "./corner.ts";
import { type CenterlineFit, fitCubics } from "./fit.ts";
import { retimeDuplicateTimestamps } from "./retime.ts";
import { toSmoothSamples } from "./smooth.ts";
import type { Point3 } from "../math.ts";
import type { InkOptions } from "../options.ts";

export class Centerline {
  private points: Point3[];
  private options: InkOptions;

  private last: CenterlineFit = { samples: [], nodes: [], settled: 0 };
  private done = false;

  constructor(points: Point3[], options: InkOptions) {
    this.points = points;
    this.options = options;
  }
  update(point: Point3) {
    this.points.push(point);
  }
  // tOpen: the time now, the pen still down
  fit(tOpen: number): CenterlineFit {
    if (this.done) throw new Error("Centerline.fit after end");
    return this.run(tOpen);
  }

  end(): CenterlineFit {
    if (this.done) return this.last;
    const fit = this.run();
    this.done = true;
    return fit;
  }

  private run(tOpen?: number): CenterlineFit {
    if (this.points.length === 0) return this.last;
    const o = this.options;

    const smooth = toSmoothSamples(this.points, o);
    const samples = smooth.samples;
    retimeDuplicateTimestamps(samples, o);
    markCorners(samples, o);

    if (tOpen != null) {
      const tip = samples[samples.length - 1];
      tip.tOut = Math.max(tip.tOut, tOpen);
    }

    let stableIndex = samples.length - 1;
    if (tOpen != null) {
      const fixedSampleS = samples[smooth.fixedIndex].s;
      stableIndex = smooth.fixedIndex - 1;
      while (stableIndex >= 0 && fixedSampleS - samples[stableIndex].s <= o.lookahead) {
        stableIndex--;
      }
    }

    this.last = fitCubics(samples, o, stableIndex, this.last);
    return this.last;
  }
}
