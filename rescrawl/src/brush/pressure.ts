import { dist } from "../math.ts";
import type { InkOptions } from "../options.ts";
import type { Sample } from "../centerline/smooth.ts";

export function setSpeedPressure(samples: Sample[], o: InkOptions) {
  const n = samples.length;
  for (let i = 0; i + 1 < n; i++) {
    const curr = samples[i];
    const next = samples[i + 1];
    const speed = dist(curr, next) / (next.t - curr.tOut);
    curr.p = 1 / (1 + speed / o.thinSpeed);
  }
  if (n === 1) samples[0].p = 1;
  if (n > 1) samples[n - 1].p = samples[n - 2].p;
}
