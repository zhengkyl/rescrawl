import { clamp11, dist } from "../math.ts";
import type { Sample } from "./smooth.ts";

// corner threshold angle between in chord and out chord
const CORNER_TURN = Math.PI / 2;

// symmetric screen px window for detecting corners
export const CORNER_ARM = 4;

// A sample reads the samples that came within
// settleTime of it, by their times before retiming.
export function markCorners(samples: Sample[], arm: number, settleTime: number) {
  const n = samples.length;

  // how sharp a corner at i reads from the samples up to
  // `last`, or 0
  const scoreAt = (i: number, last: number) => {
    if (i === 0) return 0;
    const p = samples[i];
    // detect corners centered on a sample
    const local = turnAt(samples[i - 1], p, samples[i + 1]);
    if (local >= CORNER_TURN) return 4; // maximum score is PI, this always greater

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
    while (last + 1 < n && samples[last + 1].t <= samples[i].t + settleTime) last++;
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

function turnAt(a: Sample, p: Sample, b: Sample) {
  const cos = ((p.x - a.x) * (b.x - p.x) + (p.y - a.y) * (b.y - p.y)) / (dist(a, p) * dist(p, b));
  return Math.acos(clamp11(cos));
}
