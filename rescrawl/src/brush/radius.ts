import type { Sample } from "../centerline/smooth.ts";
import { lerp } from "../math.ts";
import type { InkOptions } from "../options.ts";

function nextEma(current: number, target: number, nextDelta: number, tauConst: number) {
  const stepWeight = nextDelta / tauConst;
  const alpha = 1 - Math.exp(-stepWeight);
  return current + (target - current) * alpha;
}

export function pressureRadii(samples: Sample[], o: InkOptions): Float64Array {
  const hi = o.width / 2;
  const lo = hi * o.thinnest;

  const out = new Float64Array(samples.length);
  let r = lo;
  for (let i = 0; i < samples.length; i++) {
    const curr = samples[i];

    const pause = curr.tOut - curr.t;
    if (pause > 0) {
      r = nextEma(r, hi, pause, o.widthLag);
    }

    if (i + 1 < samples.length) {
      const next = samples[i + 1];
      r = nextEma(r, lerp(lo, hi, curr.p), next.t - curr.tOut, o.widthLag);
    }

    out[i] = r;
  }
  return out;
}
