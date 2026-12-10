import type { Sample } from "../fit/smooth.ts";
import { dist, lerp } from "../math.ts";
import type { OutlineOptions } from "../options.ts";

// from 0 to 1, the pen's own or from speed
function pressures(samples: Sample[], o: OutlineOptions): number[] {
  const n = samples.length;
  if (n === 0) return [];
  if (o.pressure === "auto" && samples[0].p !== undefined) return samples.map((s) => s.p ?? 0);
  if (n === 1) return [1];

  const out: number[] = [];
  for (let i = 0; i + 1 < n; i++) {
    const curr = samples[i];
    const next = samples[i + 1];
    const speed = dist(curr, next) / (next.t - curr.tOut);
    out.push(1 / (1 + speed / o.thinSpeed));
  }
  out.push(out[n - 2]);
  return out;
}

function ease(r: number, target: number, dt: number, lag: number) {
  return r + (target - r) * (1 - Math.exp(-dt / lag));
}

export function sampleRadii(samples: Sample[], o: OutlineOptions): Float64Array {
  const hi = o.width / 2;
  const lo = hi * o.thinnest;

  const p = pressures(samples, o);
  const out = new Float64Array(samples.length);
  let r = lo;
  for (let i = 0; i < samples.length; i++) {
    const curr = samples[i];

    const pause = curr.tOut - curr.t;
    if (pause > 0) {
      r = ease(r, hi, pause, o.widthLag);
    }

    if (i + 1 < samples.length) {
      const next = samples[i + 1];
      r = ease(r, lerp(lo, hi, p[i]), next.t - curr.tOut, o.widthLag);
    }

    out[i] = r;
  }
  return out;
}
