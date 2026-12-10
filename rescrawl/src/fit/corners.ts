import { clamp11, dist, type XY } from "../math.ts";
import type { Sample } from "./smooth.ts";

const HARD_TURN = Math.PI / 2;
const SOFT_TURN = Math.PI / 3;

// blend tangents from circle-through-p towards in/out-chords
// based off turn ratio or sagitta (dist from arc to chord)
export function cornerBlend(a: XY, p: XY, b: XY) {
  const chordIn = dist(a, p);
  const chordOut = dist(p, b);
  if (chordIn === 0 || chordOut === 0) return 0;
  const turn = turnAt(a, p, b);
  // scales from 0 to 1 between SOFT_TURN and HARD_TURN
  const byTurn = (turn - SOFT_TURN) / (HARD_TURN - SOFT_TURN);

  const long = Math.max(chordIn, chordOut);
  const short = Math.min(chordIn, chordOut);
  const sagitta = (long / 2) * Math.tan(turn / 2); // worst case estimate
  // scales from 0 to 1 between (short / 2) and short
  const byBow = (2 * sagitta) / short - 1;
  return Math.min(1, Math.max(0, byTurn, byBow));
}

export function markCorners(samples: Sample[], windowMs: number) {
  const n = samples.length;
  for (let i = 1, last = 1; i < n - 1; i++) {
    while (last + 1 < n && samples[last + 1].t <= samples[i].t + windowMs) last++;
    // the pen stopped, and can start off in any direction
    if (last === i) samples[i].corner = true;
    else samples[i].corner = cornerBlend(samples[i - 1], samples[i], samples[i + 1]) === 1;
  }
}

function turnAt(a: XY, p: XY, b: XY) {
  const cos = ((p.x - a.x) * (b.x - p.x) + (p.y - a.y) * (b.y - p.y)) / (dist(a, p) * dist(p, b));
  return Math.acos(clamp11(cos));
}
