import { chordRule, type XY } from "../math.ts";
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

// chords longer than SPARSE tolerances get held points
// on their arc, so a long span can't skip over them
const SPARSE = 20;

// tip tangent while drawing: chord rotated this share
// toward the circle's tangent, as the chord lags turns
// by half and the circle overshoots where turns end
const TURN_KEPT = 0.5;

// min/max speed ratio, below this handles are too long
// or short and the curve bunches up or loops
const ALPHA = 0.6;

// det / (A C) below this is rounding noise, use the arc
// for one held point it's sin^2 of the tangents' angle
const SINGULAR = 1e-6;

// least squares + newton u steps, more save < 1% segments
const FIT_ITERATIONS = 3;

// greedy hermite fit: a span takes samples until one is
// out of tolerance, past a cut, or windowMs later
// `prev`: its settled nodes are kept, the rest refit
// `stableIndex`: samples up to here won't change
// `done`: the pen is up, so all nodes settle
// writes `at` on every sample
export function fitCubics(
  samples: Sample[],
  o: { tolerance: number; windowMs: number },
  stableIndex: number,
  prev: CubicFit,
  done: boolean,
): CubicFit {
  const { tolerance, windowMs } = o;
  const n = samples.length;

  // refit from the first unsettled node's sample
  let resume = 0;
  while (resume < prev.samples.length && prev.samples[resume].at !== prev.settled) resume++;
  for (let i = 0; i < resume; i++) samples[i].at = prev.samples[i].at;
  const nodes = prev.nodes.slice(0, prev.settled);
  let settled = nodes.length;

  const x = samples.map((s) => s.x);
  const y = samples.map((s) => s.y);

  // length and unit direction of each step
  const len: number[] = [];
  const dir: XY[] = [];
  for (let i = 0; i + 1 < n; i++) {
    const dx = x[i + 1] - x[i];
    const dy = y[i + 1] - y[i];
    const l = Math.sqrt(dx * dx + dy * dy);
    len.push(l);
    // corner drop can leave 2 samples in one place
    dir.push(l === 0 ? { x: 0, y: 0 } : { x: dx / l, y: dy / l });
  }

  // tangent at i of the circle through i - 1, i, i + 1:
  // each step's direction weighted by the other's length
  // undefined if the line goes straight back
  const circleAt = (i: number) => {
    const tx = len[i] * dir[i - 1].x + len[i - 1] * dir[i].x;
    const ty = len[i] * dir[i - 1].y + len[i - 1] * dir[i].y;
    const l = Math.sqrt(tx * tx + ty * ty);
    return l === 0 ? undefined : { x: tx / l, y: ty / l };
  };

  // tip tangent from samples up to i, see TURN_KEPT
  const guessAt = (i: number) => {
    const u = dir[i - 1];
    // a circle through a corner reads the corner's turn
    const c =
      i > 1 && samples[i - 1].blend < 1 && samples[i - 2].blend < 1 ? circleAt(i - 1) : undefined;
    if (c === undefined) return u;
    // circle tangent at i - 1 mirrored across the chord
    // is its tangent at i
    const along = c.x * u.x + c.y * u.y;
    if (along <= 0) return u;
    const gx = (1 - TURN_KEPT) * u.x + TURN_KEPT * (2 * along * u.x - c.x);
    const gy = (1 - TURN_KEPT) * u.y + TURN_KEPT * (2 * along * u.y - c.y);
    const l = Math.sqrt(gx * gx + gy * gy);
    return { x: gx / l, y: gy / l };
  };

  // tangents break at a cut, so a node goes there
  const cut = samples.map((s) => s.blend > 0);
  const tin: XY[] = [];
  const tout: XY[] = [];
  if (n > 1) {
    tin.push(dir[0]);
    tout.push(dir[0]);
  }
  for (let i = 1; i < n; i++) {
    if (i === n - 1) {
      // circle needs the next sample, guess till stable
      tin.push(i === stableIndex ? dir[i - 1] : guessAt(i));
      tout.push(tin[i]);
    } else if (samples[i].blend === 1) {
      tin.push(dir[i - 1]);
      tout.push(dir[i]);
    } else {
      // circle tangent, blended toward each chord
      const t = circleAt(i) ?? dir[i];
      const blend = samples[i].blend;
      tin.push(cut[i] ? toward(t, dir[i - 1], blend) : t);
      tout.push(cut[i] ? toward(t, dir[i], blend) : t);
    }
  }

  // fit targets: samples, plus points on the arc between
  // sparse ones, sample i is held point heldIndex[i]
  const heldX: number[] = [];
  const heldY: number[] = [];
  const heldIndex: number[] = [];
  for (let i = 0; i < n; i++) {
    heldIndex.push(heldX.length);
    heldX.push(x[i]);
    heldY.push(y[i]);
    if (i === n - 1) continue;
    const between = Math.ceil(len[i] / (SPARSE * tolerance)) - 1;
    if (between < 1) continue;
    const m = chordRule(len[i], tout[i].x, tout[i].y, tin[i + 1].x, tin[i + 1].y);
    for (let j = 1; j <= between; j++) {
      const h = hermite(j / (between + 1));
      heldX.push(combine(h, x[i], m * tout[i].x, x[i + 1], m * tin[i + 1].x));
      heldY.push(combine(h, y[i], m * tout[i].y, y[i + 1], m * tin[i + 1].y));
    }
  }
  // running length along the held points
  const heldS = [0];
  for (let j = 1; j < heldX.length; j++) {
    const dx = heldX[j] - heldX[j - 1];
    const dy = heldY[j] - heldY[j - 1];
    heldS.push(heldS[j - 1] + Math.sqrt(dx * dx + dy * dy));
  }

  let a = resume;
  while (a < n - 1) {
    // longest span that fit: handle lengths, held point u's
    let fitMa = 0;
    let fitMb = 0;
    let fitUs: number[] = [];
    const ta = tout[a];
    const ha = heldIndex[a];

    let b = a + 1;
    while (b < n) {
      // the first step is always taken
      if (b > a + 1 && (cut[b - 1] || samples[b].t - samples[a].tOut > windowMs)) break;
      const tb = tin[b];
      const hb = heldIndex[b];

      const dx = x[b] - x[a];
      const dy = y[b] - y[a];
      const chordLength = Math.sqrt(dx * dx + dy * dy);
      if (chordLength === 0) break;

      // handle lengths of a circular arc
      const mc = chordRule(chordLength, ta.x, ta.y, tb.x, tb.y);

      // 2 samples: the arc, sparse held points are on it
      if (b === a + 1) {
        fitMa = mc;
        fitMb = mc;
        fitUs = [];
        b++;
        continue;
      }

      // initial u by length along the held points
      const us: number[] = [];
      const arc = heldS[hb] - heldS[ha];
      for (let j = ha + 1; j < hb; j++) us.push((heldS[j] - heldS[ha]) / arc);

      const stalls = (m1: number, m2: number) =>
        m1 <= 0 ||
        m2 <= 0 ||
        speedRatio(dx, dy, ta.x * m1, ta.y * m1, tb.x * m2, tb.y * m2) < ALPHA * ALPHA;

      const cos = ta.x * tb.x + ta.y * tb.y;
      let ma = 0;
      let mb = 0;
      let fits = true;
      for (let i = 0; i < FIT_ITERATIONS; i++) {
        // least squares for ma, mb with u fixed
        // [A B; B C] [ma; mb] = [E; F]
        // r: held point minus the curve without handles
        let A = 0;
        let B = 0;
        let C = 0;
        let E = 0;
        let F = 0;
        for (let j = ha + 1; j < hb; j++) {
          const [h00, h10, h01, h11] = hermite(us[j - ha - 1]);
          const rx = heldX[j] - h00 * x[a] - h01 * x[b];
          const ry = heldY[j] - h00 * y[a] - h01 * y[b];
          A += h10 * h10;
          B += h10 * h11 * cos;
          C += h11 * h11;
          E += h10 * (ta.x * rx + ta.y * ry);
          F += h11 * (tb.x * rx + tb.y * ry);
        }
        const det = A * C - B * B;
        const singular = det <= SINGULAR * A * C;
        ma = singular ? mc : (E * C - B * F) / det;
        mb = singular ? mc : (A * F - B * E) / det;

        if (stalls(ma, mb)) {
          // when does this stall?
          if (stalls(mc, mc)) {
            fits = false;
            break;
          }
          // bisect toward the arc's handles till no stall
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

        const taX = ta.x * ma;
        const taY = ta.y * ma;
        const tbX = tb.x * mb;
        const tbY = tb.y * mb;

        // newton step each u toward its nearest point,
        // then check tolerance at the new u
        fits = true;
        for (let j = ha + 1; j < hb; j++) {
          const k = j - ha - 1;
          const u = us[k];
          const h = hermite(u);
          const gapX = combine(h, x[a], taX, x[b], tbX) - heldX[j];
          const gapY = combine(h, y[a], taY, y[b], tbY) - heldY[j];
          const d1 = hermiteD(u);
          const velX = combine(d1, x[a], taX, x[b], tbX);
          const velY = combine(d1, y[a], taY, y[b], tbY);
          const d2 = hermiteDD(u);
          const accX = combine(d2, x[a], taX, x[b], tbX);
          const accY = combine(d2, y[a], taY, y[b], tbY);

          // f, fp: 1st and 2nd derivative of |gap|^2 / 2
          // fp > 0 means a min, otherwise no good
          const f = gapX * velX + gapY * velY;
          const fp = velX * velX + velY * velY + gapX * accX + gapY * accY;
          if (fp > 0) us[k] = Math.max(0, Math.min(u - f / fp, 1));

          const g = hermite(us[k]);
          const gx = combine(g, x[a], taX, x[b], tbX) - heldX[j];
          const gy = combine(g, y[a], taY, y[b], tbY) - heldY[j];
          if (gx * gx + gy * gy > tolerance * tolerance) fits = false;
        }
        if (fits) break;
      }

      if (!fits) break;
      fitMa = ma;
      fitMb = mb;
      fitUs = us;
      b++;
    }
    // last sample that fit, a + 1 if it's in a's place
    b = Math.max(b - 1, a + 1);

    const k = nodes.length;
    samples[a].at = k;
    // keep `at` increasing and below the next node
    let lastU = 0;
    for (let j = a + 1; j < b; j++) {
      const u = fitUs[heldIndex[j] - ha - 1];
      if (u > lastU && u < 1) lastU = u;
      samples[j].at = k + lastU;
    }
    nodes.push(
      node(
        samples[a],
        cut[a],
        samples[a].x + (fitMa / 3) * ta.x,
        samples[a].y + (fitMa / 3) * ta.y,
        samples[b].x - (fitMb / 3) * tin[b].x,
        samples[b].y - (fitMb / 3) * tin[b].y,
      ),
    );
    // span end and tin[b] read samples[b + 1],
    // except at a hard corner or the tip
    if (b < stableIndex || (b === stableIndex && (samples[b].blend === 1 || b === n - 1))) {
      settled = nodes.length;
    }
    a = b;
  }

  // last node, no span after it
  const last = samples[n - 1];
  last.at = nodes.length;
  nodes.push(node(last, cut[n - 1], last.x, last.y, last.x, last.y));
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

// unit tangent `share` of the way from t to d
function toward(t: XY, d: XY, share: number) {
  const mx = t.x + share * (d.x - t.x);
  const my = t.y + share * (d.y - t.y);
  const m = Math.sqrt(mx * mx + my * my);
  return { x: mx / m, y: my / m };
}

// min speed^2 / max speed^2 along the hermite curve
// from (0, 0) to (dx, dy) with tangents t0, t1
function speedRatio(dx: number, dy: number, t0x: number, t0y: number, t1x: number, t1y: number) {
  // P'(u) = c0 + c1 u + c2 u^2
  const c0x = t0x;
  const c0y = t0y;
  const c1x = -4 * t0x - 2 * t1x + 6 * dx;
  const c1y = -4 * t0y - 2 * t1y + 6 * dy;
  const c2x = 3 * t0x + 3 * t1x - 6 * dx;
  const c2y = 3 * t0y + 3 * t1y - 6 * dy;

  // (P' . P')' / 2 = k0 + k1 u + k2 u^2 + k3 u^3
  const k0 = c0x * c1x + c0y * c1y;
  const k1 = c1x * c1x + c1y * c1y + 2 * (c0x * c2x + c0y * c2y);
  const k2 = 3 * (c1x * c2x + c1y * c2y);
  const k3 = 2 * (c2x * c2x + c2y * c2y);

  // speed extremes are at the ends or roots of (P' . P')'
  // its turning points, roots of 3 k3 u^2 + 2 k2 u + k1,
  // split [0, 1] so each piece has at most one root
  const stops = [0];
  if (k3 > 0) {
    const discrim = k2 * k2 - 3 * k3 * k1;
    if (discrim > 0) {
      const root = Math.sqrt(discrim);
      const r1 = (-k2 - root) / (3 * k3);
      const r2 = (-k2 + root) / (3 * k3);
      if (r1 > 0 && r1 < 1) stops.push(r1);
      if (r2 > 0 && r2 < 1) stops.push(r2);
    }
  }
  stops.push(1);

  const startV2 = c0x * c0x + c0y * c0y;
  const endX = c0x + c1x + c2x;
  const endY = c0y + c1y + c2y;
  const endV2 = endX * endX + endY * endY;

  let lo = Math.min(startV2, endV2);
  let hi = Math.max(startV2, endV2);

  // bisect each piece's root
  for (let i = 1; i < stops.length; i++) {
    let u0 = stops[i - 1];
    let u1 = stops[i];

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

// first derivative
function hermiteD(u: number) {
  const u2 = u * u;
  return [6 * u2 - 6 * u, 3 * u2 - 4 * u + 1, -6 * u2 + 6 * u, 3 * u2 - 2 * u];
}

// second derivative
function hermiteDD(u: number) {
  return [12 * u - 6, 6 * u - 4, -12 * u + 6, 6 * u - 2];
}

// x or y of the curve from p0 to p1 with tangents t0,
// t1, for hermite basis weights h
function combine(h: number[], p0: number, t0: number, p1: number, t1: number) {
  return h[0] * p0 + h[1] * t0 + h[2] * p1 + h[3] * t1;
}
