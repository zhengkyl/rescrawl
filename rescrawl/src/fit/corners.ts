import { clamp11, dist, type XY } from "../math.ts";
import type { Sample } from "./smooth.ts";

// corner threshold angle between in chord and out chord
const CORNER_TURN = Math.PI / 2;
// past this turn, the tangents start to break
const BREAK_TURN = Math.PI / 3;

// How far the tangents at p break from the circle
// toward the chords, from 0 to 1 at a corner. It grows
// with the turn from BREAK_TURN to CORNER_TURN, and
// with how far the circle through the three bows the
// long chord out, from half the short chord to all of
// it: there the circle's turn is at the short end.
export function cornerShare(a: XY, p: XY, b: XY) {
  const chordIn = dist(a, p);
  const chordOut = dist(p, b);
  // a point that didn't move shows no turn
  if (chordIn === 0 || chordOut === 0) return 0;
  const turn = turnAt(a, p, b);
  const bow = (Math.max(chordIn, chordOut) / 2) * Math.tan(turn / 2);
  const byTurn = (turn - BREAK_TURN) / (CORNER_TURN - BREAK_TURN);
  const byBow = (2 * bow) / Math.min(chordIn, chordOut) - 1;
  return Math.min(1, Math.max(0, byTurn, byBow));
}

// A sample reads the samples that came within
// windowMs of it, by their times before retiming.
export function markCorners(samples: Sample[], arm: number, windowMs: number) {
  const n = samples.length;

  // how sharp a corner at i reads from the samples up to
  // `last`, or 0
  const scoreAt = (i: number, last: number) => {
    if (i === 0) return 0;
    const p = samples[i];
    // detect corners centered on a sample
    if (cornerShare(samples[i - 1], p, samples[i + 1]) === 1) return 4; // maximum score is PI, this always greater

    // detect corners from non-centered samples

    // both arms need a sample past arm
    const s = p.s;
    if (s - samples[0].s <= arm || samples[last].s - s <= arm) return 0;

    let lo = i - 1;
    while (s - samples[lo].s <= arm) lo--;
    let hi = i + 1;
    while (samples[hi].s - s <= arm) hi++;

    const a = samples[lo];
    const b = samples[hi];
    const turn = turnAt(a, p, b);
    if (turn < CORNER_TURN) return 0;
    const straightness = (dist(a, p) / (s - a.s)) * (dist(p, b) / (b.s - s));
    return turn * straightness;
  };

  for (let i = 1, last = 1; i < n - 1; i++) {
    while (last + 1 < n && samples[last + 1].t <= samples[i].t + windowMs) last++;
    // the pen stopped, and can start off in any direction
    if (last === i) {
      samples[i].corner = true;
      continue;
    }
    const score = scoreAt(i, last);
    if (score === 0) continue;
    let isBest = true;
    // choose sharpest corner within arm
    if (score <= Math.PI) {
      const s = samples[i].s;
      for (let j = i - 1; isBest && j >= 0 && s - samples[j].s <= arm; j--) {
        isBest = scoreAt(j, last) < score;
      }
      for (let j = i + 1; isBest && j < last && samples[j].s - s <= arm; j++) {
        isBest = scoreAt(j, last) <= score;
      }
    }
    samples[i].corner = isBest;
  }
}

function turnAt(a: XY, p: XY, b: XY) {
  const cos = ((p.x - a.x) * (b.x - p.x) + (p.y - a.y) * (b.y - p.y)) / (dist(a, p) * dist(p, b));
  return Math.acos(clamp11(cos));
}
