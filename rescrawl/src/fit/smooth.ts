import { dist, type Point } from "../math.ts";
import type { CurveOptions } from "../options.ts";

export type Sample = {
  x: number;
  y: number;
  p?: number; // missing when the first point has none
  t: number;
  tOut: number;
  corner: boolean;
  s: number; // running length along the samples
  at: number; // place on the fitted curve: node index + u, a whole number at a node
};

// the step toward each point at full smoothing, as
// perfect-freehand's streamline
const TRAIL_STEP = 0.15;

// The window pulls points within smoothWindow along the
// line, which smooths dense stretches. Then each sample
// steps from the one before toward its point, a smaller
// step with more `smoothing`. It waits on no later
// points, and lags on bends.
// The trail would cut a corner, so where window points
// turn past a right angle, once the point after shows
// it, the corner point goes in too and the trail
// restarts there.
// `done`: the pen is up, so the stroke ends at its point
export function toSmoothSamples(
  points: Point[],
  o: CurveOptions,
  done: boolean,
): { samples: Sample[]; fixedIndex: number } {
  const n = points.length;
  const W = o.smoothWindow;
  const step = 1 - (1 - TRAIL_STEP) * o.smoothing;

  const s = new Float64Array(n);
  for (let i = 1; i < n; i++) s[i] = s[i - 1] + dist(points[i - 1], points[i]);

  // the first point decides for the stroke
  const hasPressure = points[0].p !== undefined;
  const pressure = points.map((p) => p.p ?? 0);

  const wx = new Float64Array(n);
  const wy = new Float64Array(n);
  const wp = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const pp = points[i];
    let x = pp.x;
    let y = pp.y;
    let p = pressure[i];
    let sum = 1;
    if (W > 0) {
      // weighting by distance prevents window w/ same points
      const reach = Math.min(W, s[i], s[n - 1] - s[i]);
      for (let j = i - 1; j >= 0 && s[i] - s[j] <= reach; j--) {
        const w = 1 - (s[i] - s[j]) / W;
        x += w * points[j].x;
        y += w * points[j].y;
        p += w * pressure[j];
        sum += w;
      }
      // symmetric window, TODO: test alternate shapes, eg, back only
      for (let j = i + 1; j < n && s[j] - s[i] <= reach; j++) {
        const w = 1 - (s[j] - s[i]) / W;
        x += w * points[j].x;
        y += w * points[j].y;
        p += w * pressure[j];
        sum += w;
      }
    }
    wx[i] = x / sum;
    wy[i] = y / sum;
    wp[i] = p / sum;
  }

  // there are 0 and negative timesteps, but sample order is correct
  // drag error forward instead of back so old points don't change
  const p0 = points[0];
  let maxT = p0.t;
  const samples: Sample[] = [
    {
      x: p0.x,
      y: p0.y,
      p: p0.p,
      t: maxT,
      tOut: maxT,
      s: 0,
      corner: false,
      at: 0,
    },
  ];
  let stableIndex = 0;

  // `i`: the last point it reads
  const add = (x: number, y: number, p: number, t: number, i: number) => {
    const next = {
      x,
      y,
      p: hasPressure ? p : undefined,
      t,
      tOut: t,
      corner: false,
      s: 0,
      at: 0,
    };
    const last = samples[samples.length - 1];
    const d = dist(last, next);
    if (d <= o.minMove) {
      last.tOut = t;
      return;
    }
    next.s = last.s + d;
    // the last point too, which snaps to the pen when
    // it lifts
    if (s[n - 1] - s[i] > W) stableIndex = samples.length;
    samples.push(next);
  };

  let trailX = p0.x;
  let trailY = p0.y;
  for (let i = 1; i < n; i++) {
    const before = maxT;
    maxT = Math.max(maxT, points[i].t);
    const turned =
      i >= 2 &&
      (wx[i - 1] - wx[i - 2]) * (wx[i] - wx[i - 1]) +
        (wy[i - 1] - wy[i - 2]) * (wy[i] - wy[i - 1]) <
        0;
    if (turned) {
      trailX = wx[i - 1];
      trailY = wy[i - 1];
      add(trailX, trailY, wp[i - 1], before, i);
    }
    if (done && i === n - 1) {
      trailX = wx[i];
      trailY = wy[i];
    } else {
      trailX += (wx[i] - trailX) * step;
      trailY += (wy[i] - trailY) * step;
    }
    add(trailX, trailY, wp[i], maxT, i);
  }

  return { samples, fixedIndex: stableIndex };
}
