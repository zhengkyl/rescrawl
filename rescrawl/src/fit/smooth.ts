import { dist, type Point } from "../math.ts";
import type { ResolvedCurveOptions } from "../options.ts";
import { cornerBlend } from "./corners.ts";

export type Sample = {
  x: number;
  y: number;
  p: number;
  t: number;
  tLast: number; // the last folded point's time
  stay: number; // ms till the pen moved on
  blend: number; // chord tangent blend, 1 at a hard corner
  s: number; // running "arc" length
  at: number; // node index + u on the fit, whole at a node
};

// prev point's maximum share for ema, matching perfect-freehand
const TRAIL_STEP = 0.85;

// 3 step "smoothing"
// weighted window average, exponential moving average, clearance filter
// `now`: the time, while the pen is still down
// `fixedS`: samples up to here move no more
// `timedS`: nor do the samples within windowMs after them
export function toSmoothSamples(
  points: Point[],
  o: ResolvedCurveOptions,
  now: number = Infinity,
): { samples: Sample[]; fixedS: number; timedS: number } {
  const n = points.length;
  const { window, windowMs, frameMs, streamline, clearance } = o;

  const s = new Float64Array(n);
  for (let i = 1; i < n; i++) s[i] = s[i - 1] + dist(points[i - 1], points[i]);

  // remove negative timesteps, fix duplicates in retime.ts
  const t = new Float64Array(n);
  t[0] = points[0].t;
  for (let i = 1; i < n; i++) t[i] = Math.max(t[i - 1], points[i].t);

  // the last point within windowMs after each one
  const right = new Int32Array(n);
  for (let i = 0, j = 0; i < n; i++) {
    while (j + 1 < n && t[j + 1] <= t[i] + windowMs) j++;
    right[i] = j;
  }

  // a pointer without pressure reports 0.5
  const pressure = points.map((p) => p.p ?? 0.5);

  // window weighted average: smooths dense sections
  const wx = new Float64Array(n);
  const wy = new Float64Array(n);
  const wp = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let x = points[i].x;
    let y = points[i].y;
    let p = pressure[i];
    let sum = 1;
    if (window > 0) {
      const half = Math.min(window, s[i], s[right[i]] - s[i]);
      // distance weights avoid neighbors with same window
      for (let j = i - 1; j >= 0 && s[i] - s[j] <= half; j--) {
        const w = 1 - (s[i] - s[j]) / window;
        x += w * points[j].x;
        y += w * points[j].y;
        p += w * pressure[j];
        sum += w;
      }
      for (let j = i + 1; j <= right[i] && s[j] - s[i] <= half; j++) {
        const w = 1 - (s[j] - s[i]) / window;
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
  const samples = [
    { x: p0.x, y: p0.y, p: pressure[0], t: t[0], tLast: t[0], stay: 0, blend: 0, s: 0, at: 0 },
  ];

  // the next point's window affects i, if it comes within windowMs
  const lastWindow = (i: number) => (i + 1 < n && t[i + 1] - t[i] < windowMs ? i + 1 : i);

  // new events with timestamp between t[n - 1] and `now`
  // can and often occur due to batching/late events
  // subtract k frames to avoid settling until sure
  const nearPast = Math.max(t[n - 1], now - frameMs);
  let fixedS = 0;
  let timedS = nearPast > t[lastWindow(right[0])] + windowMs ? 0 : -Infinity;

  const step = 1 - TRAIL_STEP * streamline;

  // counteracts large trail after a pause
  const catchUp = (gap: number) => {
    if (gap >= windowMs) return 1;
    if (gap <= frameMs) return 0;
    const u = (gap - frameMs) / (windowMs - frameMs);
    // 3u^2 - 2u^3 is smoothstep curve, range 0 to 1 with 0 slope at ends
    return u * u * (3 - 2 * u);
  };

  let x = p0.x;
  let y = p0.y;
  for (let i = 1; i < n; i++) {
    const notLast = i < n - 1;
    const gap = (notLast ? t[i + 1] : now) - t[i];
    const blend = notLast
      ? cornerBlend(
          { x: wx[i - 1], y: wy[i - 1] },
          { x: wx[i], y: wy[i] },
          { x: wx[i + 1], y: wy[i + 1] },
        )
      : 0;

    // trail step OR pause catchUp OR corner blend
    // outputs near 1 if any are near 1
    const c = 1 - (1 - step) * (1 - catchUp(gap)) * (1 - blend);
    x += (wx[i] - x) * c;
    y += (wy[i] - y) * c;

    const next = { x, y, p: wp[i], t: t[i], tLast: t[i], stay: 0, blend: 0, s: 0, at: 0 };
    const last = samples[samples.length - 1];
    const d = dist(last, next);
    if (d <= clearance) {
      last.tLast = t[i];
      // a dot takes the hardest press, as it's pressed
      last.p = Math.max(last.p, pressure[i]);
      continue;
    }
    next.s = last.s + d;
    // some pens report 0 on pointerdown
    if (samples.length === 1) last.p = Math.max(last.p, pressure[i]);

    // positions stable once last read window is stable
    // end is beyond window or windowMs has passed
    const j = lastWindow(i);
    if (s[n - 1] - s[j] > window || nearPast > t[j] + windowMs) fixedS = next.s;

    // stricter requirement: all samples within windowMs are stable
    if (nearPast > t[lastWindow(right[i])] + windowMs) timedS = next.s;
    samples.push(next);
  }

  return { samples, fixedS, timedS };
}
