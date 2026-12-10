import { dist, type Point } from "../math.ts";
import type { CurveOptions } from "../options.ts";
import { cornerBlend } from "./corners.ts";

export type Sample = {
  x: number;
  y: number;
  p?: number; // missing when the first point has none
  t: number;
  tOut: number;
  blend: number; // 0 to 1 toward the chords, 1 at a corner
  s: number; // running length along the samples
  at: number; // place on the fitted curve: node index + u, a whole number at a node
};

// the step toward each point at full streamline, as
// perfect-freehand's
const TRAIL_STEP = 0.15;

// The window pulls points within windowPx along the
// line, which smooths dense stretches. Then each sample
// steps from the one before toward its point, a smaller
// step with more `streamline`, and lags on bends. In the
// gap before the next point, it catches up the rest of
// the way, none in a frame and all by windowMs, so the
// trail glides into a pause and ends at the pen.
// The trail would cut a corner, so where window points
// turn sharply, the step goes further toward the corner
// point by the corner share, all the way at a corner.
// A window reads the points that came within windowMs
// of its point, and a sample reads the windows of its
// point and the next.
// `now`: the time, while the pen is still down
// `fixedS`: samples up to here move no more
// `timedS`: nor do the samples they read
export function toSmoothSamples(
  points: Point[],
  o: CurveOptions,
  now?: number,
): { samples: Sample[]; fixedS: number; timedS: number } {
  const n = points.length;
  const W = o.windowPx;
  const step = 1 - (1 - TRAIL_STEP) * o.streamline;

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
  const arrived = (time: number) => now === undefined || t[n - 1] > time || now > time + o.frameMs;
  // the last point each one reads
  const ahead = new Int32Array(n);
  for (let i = 0, j = 0; i < n; i++) {
    while (j + 1 < n && t[j + 1] <= t[i] + o.windowMs) j++;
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
      blend: 0,
      at: 0,
    },
  ];
  // the last window the sample of point i reads: the
  // next point's, if it came within windowMs
  const lastWindow = (i: number) => (i + 1 < n && t[i + 1] - t[i] < o.windowMs ? i + 1 : i);
  let fixedS = 0;
  let timedS = arrived(t[lastWindow(ahead[0])] + o.windowMs) ? 0 : -Infinity;

  // `i`: the point that makes it
  const add = (x: number, y: number, p: number, i: number) => {
    const next = {
      x,
      y,
      p: hasPressure ? p : undefined,
      t: t[i],
      tOut: t[i],
      blend: 0,
      s: 0,
      at: 0,
    };
    const last = samples[samples.length - 1];
    const d = dist(last, next);
    if (d <= o.clearancePx) {
      last.tOut = t[i];
      return;
    }
    next.s = last.s + d;
    // once the windows it reads are: points past them
    // beyond W, or none more can come in time
    const j = lastWindow(i);
    if (s[n - 1] - s[j] > W || arrived(t[j] + o.windowMs)) fixedS = next.s;
    // and what it reads: the samples within windowMs,
    // once their windows are
    if (arrived(t[lastWindow(ahead[i])] + o.windowMs)) timedS = next.s;
    samples.push(next);
  };

  // the share of the way left that the trail catches up
  // in `gap` ms, eased
  const catchUp = (gap: number) => {
    if (gap >= o.windowMs) return 1;
    if (gap <= o.frameMs) return 0;
    const u = (gap - o.frameMs) / (o.windowMs - o.frameMs);
    return u * u * (3 - 2 * u);
  };

  const windowAt = (i: number) => ({ x: wx[i], y: wy[i] });
  let trailX = p0.x;
  let trailY = p0.y;
  for (let i = 1; i < n; i++) {
    const gap = (i < n - 1 ? t[i + 1] : (now ?? Infinity)) - t[i];
    const blend = i < n - 1 ? cornerBlend(windowAt(i - 1), windowAt(i), windowAt(i + 1)) : 0;
    const c = 1 - (1 - step) * (1 - catchUp(gap)) * (1 - blend);
    trailX += (wx[i] - trailX) * c;
    trailY += (wy[i] - trailY) * c;
    add(trailX, trailY, wp[i], i);
  }

  return { samples, fixedS, timedS };
}
