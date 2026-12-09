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
// A point reads the points that came within settleTime
// of it. If none did, the trail ends at it, as at
// pen-up.
// `now`: the time, while the pen is still down
// `fixedS`: samples up to here move no more
// `timedS`: nor do the samples they read
export function toSmoothSamples(
  points: Point[],
  o: CurveOptions,
  now?: number,
): { samples: Sample[]; fixedS: number; timedS: number } {
  const n = points.length;
  const W = o.smoothWindow;
  const step = 1 - (1 - TRAIL_STEP) * o.smoothing;

  const s = new Float64Array(n);
  for (let i = 1; i < n; i++) s[i] = s[i - 1] + dist(points[i - 1], points[i]);

  // there are 0 and negative timesteps, but point order is
  // correct, so drag error forward and old points stay
  const t = new Float64Array(n);
  t[0] = points[0].t;
  for (let i = 1; i < n; i++) t[i] = Math.max(t[i - 1], points[i].t);
  // every point up to `time` is in: the pen lifted, a
  // later point came, or the clock passed it by a
  // frame, for events that arrive late
  const arrived = (time: number) =>
    now === undefined || t[n - 1] > time || now > time + o.framePeriod;
  // the last point each one reads
  const ahead = new Int32Array(n);
  for (let i = 0, j = 0; i < n; i++) {
    while (j + 1 < n && t[j + 1] <= t[i] + o.settleTime) j++;
    ahead[i] = j;
  }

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
      const reach = Math.min(W, s[i], s[ahead[i]] - s[i]);
      for (let j = i - 1; j >= 0 && s[i] - s[j] <= reach; j--) {
        const w = 1 - (s[i] - s[j]) / W;
        x += w * points[j].x;
        y += w * points[j].y;
        p += w * pressure[j];
        sum += w;
      }
      // symmetric window, TODO: test alternate shapes, eg, back only
      for (let j = i + 1; j <= ahead[i] && s[j] - s[i] <= reach; j++) {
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

  const p0 = points[0];
  const samples: Sample[] = [
    {
      x: p0.x,
      y: p0.y,
      p: p0.p,
      t: t[0],
      tOut: t[0],
      s: 0,
      corner: false,
      at: 0,
    },
  ];
  let fixedS = 0;
  let timedS = arrived(t[ahead[0]] + o.settleTime) ? 0 : -Infinity;

  // `i`: the point that makes it
  const add = (x: number, y: number, p: number, i: number) => {
    const next = {
      x,
      y,
      p: hasPressure ? p : undefined,
      t: t[i],
      tOut: t[i],
      corner: false,
      s: 0,
      at: 0,
    };
    const last = samples[samples.length - 1];
    const d = dist(last, next);
    if (d <= o.minMove) {
      last.tOut = t[i];
      return;
    }
    next.s = last.s + d;
    // once its window is: points past it beyond W, or
    // none more can come in time
    if (s[n - 1] - s[i] > W || arrived(t[i] + o.settleTime)) fixedS = next.s;
    // and what it reads: the samples within settleTime,
    // once their windows are
    if (arrived(t[ahead[i]] + o.settleTime)) timedS = next.s;
    samples.push(next);
  };

  let trailX = p0.x;
  let trailY = p0.y;
  for (let i = 1; i < n; i++) {
    const turned =
      i >= 2 &&
      (wx[i - 1] - wx[i - 2]) * (wx[i] - wx[i - 1]) +
        (wy[i - 1] - wy[i - 2]) * (wy[i] - wy[i - 1]) <
        0;
    if (turned) {
      trailX = wx[i - 1];
      trailY = wy[i - 1];
      // it goes in when this point shows it
      add(trailX, trailY, wp[i - 1], i);
    }
    if (ahead[i] === i && arrived(t[i] + o.settleTime)) {
      trailX = wx[i];
      trailY = wy[i];
    } else {
      trailX += (wx[i] - trailX) * step;
      trailY += (wy[i] - trailY) * step;
    }
    add(trailX, trailY, wp[i], i);
  }

  return { samples, fixedS, timedS };
}
