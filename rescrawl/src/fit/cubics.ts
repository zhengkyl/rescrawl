import { chordRule, type XY } from "../math.ts";
import { cornerBlend } from "./corners.ts";
import type { Sample } from "./smooth.ts";

export type CubicNode = {
  x: number;
  y: number;
  tStart: number;
  tEnd: number;
  corner: boolean;

  c1x: number;
  c1y: number;
  c2x: number;
  c2y: number;
};

export type CubicFit = {
  samples: Sample[];
  nodes: CubicNode[];
  settled: number;
};

const SPARSE = 20; // multiple of tolerance

// While drawing, the tip's tangent keeps this share of
// the last turn: the chord into it, turned that far
// toward the circle through it and the two samples
// before. The chord lags each arc by half its turn, and
// the circle overshoots where turns end.
const TURN_KEPT = 0.5;

// ratio between slowest and fastest speed
const ALPHA = 0.6;

// Up to this many solves for a span's handle lengths.
// After each, the samples' u step toward their nearest
// points. More save under 1% of segments.
const FIT_ITERATIONS = 3;

// all 0 movement points must be filtered out before
//
// keeps prev's settled nodes and fits on from where the first unsettled one
// starts; nodes decided by samples[0..stableIndex] settle
// `done`: the pen is up, so all nodes settle
//
// writes `at` on every sample, those before the resume point as prev placed them
export function fitCubics(
  samples: Sample[],
  o: { tolerancePx: number; windowMs: number },
  stableIndex: number,
  prev: CubicFit,
  done: boolean,
): CubicFit {
  // the first unsettled node starts at the first sample placed at it
  let resume = 0;
  while (resume < prev.samples.length && prev.samples[resume].at !== prev.settled) resume++;
  for (let i = 0; i < resume; i++) samples[i].at = prev.samples[i].at;

  const nodes = prev.nodes.slice(0, prev.settled);
  let settled = nodes.length;

  const n = samples.length;

  const x = [0];
  const y = [0];
  for (let i = 1; i < n; i++) {
    x.push(x[i - 1] + (samples[i].x - samples[i - 1].x));
    y.push(y[i - 1] + (samples[i].y - samples[i - 1].y));
  }

  // the tangent at i of the circle through i and the
  // samples beside it
  const circleAt = (i: number) => {
    const ax = x[i] - x[i - 1];
    const ay = y[i] - y[i - 1];
    const aMagn = samples[i].s - samples[i - 1].s;
    const bx = x[i + 1] - x[i];
    const by = y[i + 1] - y[i];
    const bMagn = samples[i + 1].s - samples[i].s;
    const tx = (bMagn / aMagn) * ax + (aMagn / bMagn) * bx;
    const ty = (bMagn / aMagn) * ay + (aMagn / bMagn) * by;
    const tMagn = Math.sqrt(tx * tx + ty * ty);
    return tMagn === 0 ? undefined : { x: tx / tMagn, y: ty / tMagn };
  };

  // the TURN_KEPT guess at i, from samples up to i
  const guessAt = (i: number) => {
    const aMagn = samples[i].s - samples[i - 1].s;
    const ux = (x[i] - x[i - 1]) / aMagn;
    const uy = (y[i] - y[i - 1]) / aMagn;
    // a circle through a corner reads the corner's turn,
    // and the first step out of one is part of it
    const c =
      i > 1 && !samples[i - 1].corner && !samples[i - 2].corner ? circleAt(i - 1) : undefined;
    if (c === undefined) return { x: ux, y: uy };
    // the circle's tangent at i - 1, mirrored across the
    // chord into i, is its tangent at i
    const along = c.x * ux + c.y * uy;
    if (along <= 0) return { x: ux, y: uy };
    const gx = (1 - TURN_KEPT) * ux + TURN_KEPT * (2 * along * ux - c.x);
    const gy = (1 - TURN_KEPT) * uy + TURN_KEPT * (2 * along * uy - c.y);
    const gMagn = Math.sqrt(gx * gx + gy * gy);
    return { x: gx / gMagn, y: gy / gMagn };
  };

  const tin: XY[] = [];
  const tout: XY[] = [];
  // the tangents break here, so a node goes here
  const cut = samples.map((s) => s.corner);
  for (let i = 0; i < n; i++) {
    const before = i > 0 ? i - 1 : 0;
    const after = i < n - 1 ? i + 1 : n - 1;

    const ax = x[i] - x[before];
    const ay = y[i] - y[before];
    const aMagn = samples[i].s - samples[before].s;

    const bx = x[after] - x[i];
    const by = y[after] - y[i];
    const bMagn = samples[after].s - samples[i].s;

    if (i === 0) {
      tin.push({ x: bx / bMagn, y: by / bMagn });
      tout.push(tin[i]);
      continue;
    }
    if (samples[i].corner) {
      tin.push({ x: ax / aMagn, y: ay / aMagn });
      tout.push({ x: bx / bMagn, y: by / bMagn });
      continue;
    }
    if (i === n - 1) {
      // the circle at the tip waits on the next sample,
      // unless none can come in time
      tin.push(i === stableIndex ? { x: ax / aMagn, y: ay / aMagn } : guessAt(i));
      tout.push(tin[i]);
      continue;
    }

    const t = circleAt(i) ?? { x: bx / bMagn, y: by / bMagn };
    // a sharp turn breaks them partway to the chords
    const blend = cornerBlend(samples[i - 1], samples[i], samples[i + 1]);
    cut[i] = blend > 0;
    tin.push(cut[i] ? toward(t, ax, ay, blend) : t);
    tout.push(cut[i] ? toward(t, bx, by, blend) : t);
  }

  // What the fit is held to: the samples, and where two are sparse, points
  // along the arc drawn between them. `di[i]` is where sample i sits among them.
  const X: number[] = [];
  const Y: number[] = [];
  const di: number[] = [];
  for (let i = 0; i < n; i++) {
    di.push(X.length);
    X.push(x[i]);
    Y.push(y[i]);
    if (i === n - 1) continue;
    const chord = samples[i + 1].s - samples[i].s;
    const between = Math.ceil(chord / (SPARSE * o.tolerancePx)) - 1;
    if (between < 1) continue;
    const m = chordRule(chord, tout[i].x, tout[i].y, tin[i + 1].x, tin[i + 1].y);
    for (let j = 1; j <= between; j++) {
      const u = j / (between + 1);
      const [h00, h10, h01, h11] = hermite(u);
      X.push(h00 * x[i] + h10 * m * tout[i].x + h01 * x[i + 1] + h11 * m * tin[i + 1].x);
      Y.push(h00 * y[i] + h10 * m * tout[i].y + h01 * y[i + 1] + h11 * m * tin[i + 1].y);
    }
  }
  const D = [0];
  for (let j = 1; j < X.length; j++) {
    const dx = X[j] - X[j - 1];
    const dy = Y[j] - Y[j - 1];
    D.push(D[j - 1] + Math.sqrt(dx * dx + dy * dy));
  }

  let a = resume;
  while (a < n - 1) {
    let fitMa = 0;
    let fitMb = 0;
    let fitUs: number[] = [];
    const da = di[a];

    let b = a + 1;
    while (b < n && (b - 1 === a || !cut[b - 1])) {
      if (b - 1 !== a && samples[b].t - samples[a].tOut > o.windowMs) break;
      const db = di[b];

      const dx = x[b] - x[a];
      const dy = y[b] - y[a];
      const chordLength = Math.sqrt(dx * dx + dy * dy);
      if (chordLength === 0) break;

      const mc = chordRule(chordLength, tout[a].x, tout[a].y, tin[b].x, tin[b].y);

      const twoPoints = b === a + 1;
      if (twoPoints) {
        fitMa = mc;
        fitMb = mc;
        fitUs = [];
        b++;
        continue;
      }

      let ma!: number;
      let mb!: number;

      let taX!: number;
      let taY!: number;
      let tbX!: number;
      let tbY!: number;

      const us: number[] = [];
      const arc = D[db] - D[da];
      for (let j = da + 1; j < db; j++) us.push((D[j] - D[da]) / arc);

      const stalls = (m1: number, m2: number) =>
        m1 <= 0 ||
        m2 <= 0 ||
        speedRatio(dx, dy, tout[a].x * m1, tout[a].y * m1, tin[b].x * m2, tin[b].y * m2) <
          ALPHA * ALPHA;

      let fits = true;
      for (let i = 0; i < FIT_ITERATIONS; i++) {
        let A = 0;
        let B = 0;
        let C = 0;
        let E = 0;
        let F = 0;
        for (let j = da + 1; j < db; j++) {
          const u = us[j - da - 1];

          const [h00, h10, h01, h11] = hermite(u);

          const rjX = X[j] - h00 * x[a] - h01 * x[b];
          const rjY = Y[j] - h00 * y[a] - h01 * y[b];
          A += h10 * h10;
          B += h10 * h11 * (tout[a].x * tin[b].x + tout[a].y * tin[b].y);
          C += h11 * h11;
          E += h10 * (tout[a].x * rjX + tout[a].y * rjY);
          F += h11 * (tin[b].x * rjX + tin[b].y * rjY);
        }
        const det = A * C - B * B;
        ma = (E * C - B * F) / det;
        mb = (A * F - B * E) / det;

        if (det === 0 || stalls(ma, mb)) {
          // when does this stall?
          if (stalls(mc, mc)) {
            fits = false;
            break;
          }
          if (det === 0) {
            ma = mc;
            mb = mc;
          } else {
            let lo = 0;
            let hi = 1;
            for (let k = 0; k < 6; k++) {
              const mid = (lo + hi) / 2;
              if (stalls(ma + mid * (mc - ma), mb + mid * (mc - mb))) {
                lo = mid;
              } else {
                hi = mid;
              }
            }
            ma += hi * (mc - ma);
            mb += hi * (mc - mb);
          }
        }

        taX = tout[a].x * ma;
        taY = tout[a].y * ma;
        tbX = tin[b].x * mb;
        tbY = tin[b].y * mb;

        fits = true;
        for (let j = da + 1; j < db; j++) {
          const u = us[j - da - 1];

          const [h00, h10, h01, h11] = hermite(u);

          const pux = h00 * x[a] + h10 * taX + h01 * x[b] + h11 * tbX;
          const puy = h00 * y[a] + h10 * taY + h01 * y[b] + h11 * tbY;

          const gapx = pux - X[j];
          const gapy = puy - Y[j];

          const u2 = u * u;
          const hp00 = 6 * u2 - 6 * u;
          const hp10 = 3 * u2 - 4 * u + 1;
          const hp01 = -6 * u2 + 6 * u;
          const hp11 = 3 * u2 - 2 * u;

          const ppux = hp00 * x[a] + hp10 * taX + hp01 * x[b] + hp11 * tbX;
          const ppuy = hp00 * y[a] + hp10 * taY + hp01 * y[b] + hp11 * tbY;

          const hpp00 = 12 * u - 6;
          const hpp10 = 6 * u - 4;
          const hpp01 = -12 * u + 6;
          const hpp11 = 6 * u - 2;

          const pppux = hpp00 * x[a] + hpp10 * taX + hpp01 * x[b] + hpp11 * tbX;
          const pppuy = hpp00 * y[a] + hpp10 * taY + hpp01 * y[b] + hpp11 * tbY;

          const f = gapx * ppux + gapy * ppuy;
          const fp = ppux * ppux + ppuy * ppuy + gapx * pppux + gapy * pppuy;

          // fp is second derivative, > 0 means upward parabola aka min, otherwise no good
          if (fp > 0) {
            us[j - da - 1] = Math.max(0, Math.min(u - f / fp, 1));
          }

          {
            const u = us[j - da - 1];
            const [h00, h10, h01, h11] = hermite(u);

            const pux = h00 * x[a] + h10 * taX + h01 * x[b] + h11 * tbX;
            const puy = h00 * y[a] + h10 * taY + h01 * y[b] + h11 * tbY;

            const gapx = pux - X[j];
            const gapy = puy - Y[j];

            if (gapx * gapx + gapy * gapy > o.tolerancePx * o.tolerancePx) {
              fits = false;
            }
          }
        }

        if (fits) {
          break;
        }
      }

      if (!fits) break;
      fitMa = ma;
      fitMb = mb;
      fitUs = us;
      b++;
    }
    // two samples in one place: nothing fits, and the span is taken as it is
    if (b === a + 1) b++;
    b--;

    const k = nodes.length;
    samples[a].at = k;
    // a sample whose u did not land past the one before shares its place
    let lastU = 0;
    for (let j = a + 1; j < b; j++) {
      const u = fitUs[di[j] - da - 1];
      if (u > lastU && u < 1) lastU = u;
      samples[j].at = k + lastU;
    }
    nodes.push(
      node(
        samples[a],
        cut[a],
        samples[a].x + (fitMa / 3) * tout[a].x,
        samples[a].y + (fitMa / 3) * tout[a].y,
        samples[b].x - (fitMb / 3) * tin[b].x,
        samples[b].y - (fitMb / 3) * tin[b].y,
      ),
    );
    // tin[b] reads samples[b + 1], except at a corner or
    // the tip
    if (b < stableIndex || (b === stableIndex && (samples[b].corner || b === n - 1))) {
      settled = nodes.length;
    }
    a = b;
  }

  const last = samples[n - 1];
  last.at = nodes.length;
  nodes.push(node(last, last.corner, last.x, last.y, last.x, last.y));
  if (done) settled = nodes.length;

  return { samples, nodes, settled };
}

function node(
  s: Sample,
  corner: boolean,
  c1x: number,
  c1y: number,
  c2x: number,
  c2y: number,
): CubicNode {
  return { x: s.x, y: s.y, tStart: s.t, tEnd: s.tOut, corner, c1x, c1y, c2x, c2y };
}

// the unit tangent `share` of the way from t to (x, y)
function toward(t: XY, x: number, y: number, share: number) {
  const l = Math.sqrt(x * x + y * y);
  const mx = t.x + share * (x / l - t.x);
  const my = t.y + share * (y / l - t.y);
  const m = Math.sqrt(mx * mx + my * my);
  return { x: mx / m, y: my / m };
}

function speedRatio(dx: number, dy: number, t0x: number, t0y: number, t1x: number, t1y: number) {
  // P'(u)
  const c0x = t0x;
  const c0y = t0y;
  const c1x = -4 * t0x - 2 * t1x + 6 * dx;
  const c1y = -4 * t0y - 2 * t1y + 6 * dy;
  const c2x = 3 * t0x + 3 * t1x - 6 * dx;
  const c2y = 3 * t0y + 3 * t1y - 6 * dy;

  // (P' . P')' / 2 = k3 u^3 + k2 u^2 + k1 u + k0
  const k0 = c0x * c1x + c0y * c1y;
  const k1 = c1x * c1x + c1y * c1y + 2 * (c0x * c2x + c0y * c2y);
  const k2 = 3 * (c1x * c2x + c1y * c2y);
  const k3 = 2 * (c2x * c2x + c2y * c2y);

  // find roots
  // 3 k3 u^2 + 2 k2 u + k1
  // -2 k2 +- sqrt(4 k2^2 - 12 k3 k1) / 6 k3
  // -k2 +- sqrt(k2^2 - 3 k3 k1) / 3 k3

  const fenceposts = [0];
  if (k3 > 0) {
    const discrim = k2 * k2 - 3 * k3 * k1;
    if (discrim > 0) {
      const root = Math.sqrt(discrim);
      const r1 = (-k2 - root) / (3 * k3);
      const r2 = (-k2 + root) / (3 * k3);
      if (r1 > 0 && r1 < 1) fenceposts.push(r1);
      if (r2 > 0 && r2 < 1) fenceposts.push(r2);
    }
  }
  fenceposts.push(1);

  const startV2 = c0x * c0x + c0y * c0y;
  const endX = c0x + c1x + c2x;
  const endY = c0y + c1y + c2y;
  const endV2 = endX * endX + endY * endY;

  let lo = Math.min(startV2, endV2);
  let hi = Math.max(startV2, endV2);

  for (let i = 1; i < fenceposts.length; i++) {
    let u0 = fenceposts[i - 1];
    let u1 = fenceposts[i];

    let f0 = k0 + u0 * (k1 + u0 * (k2 + u0 * k3));
    const f1 = k0 + u1 * (k1 + u1 * (k2 + u1 * k3));

    if (f0 * f1 > 0) continue;

    for (let k = 0; k < 14; k++) {
      const mid = (u0 + u1) / 2;
      const fm = k0 + mid * (k1 + mid * (k2 + mid * k3));
      if (f0 * fm <= 0) {
        u1 = mid;
      } else {
        u0 = mid;
        f0 = fm;
      }
    }

    const u = (u0 + u1) / 2;
    const vx = c0x + u * (c1x + u * c2x);
    const vy = c0y + u * (c1y + u * c2y);
    const speed = vx * vx + vy * vy;
    if (speed < lo) lo = speed;
    if (speed > hi) hi = speed;
  }
  return lo / hi;
}

function hermite(u: number) {
  const u2 = u * u;
  const u3 = u2 * u;
  return [2 * u3 - 3 * u2 + 1, u3 - 2 * u2 + u, -2 * u3 + 3 * u2, u3 - u2];
}
