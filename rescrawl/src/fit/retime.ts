import { lerp } from "../math.ts";
import type { Sample } from "./smooth.ts";

// Firefox on windows uses clock with 15.6ms per tick
// chrome unaffected b/c high precision clock
// duplicates are spread backwards across `frameMs`
// stable values are guaranteed beyond end's `reach`
export function retimeDuplicateTimestamps(samples: Sample[], frameMs: number, reach: number) {
  for (let start = 0; start < samples.length;) {
    const tick = samples[start].t;
    let end = start + 1;
    while (end < samples.length && samples[end].t === tick) end++;
    let startT = tick - frameMs;
    if (start > 0) {
      const prev = samples[start - 1];
      // if a point from this tick was folded into prev by clearance
      const folded = prev.tLast === tick;
      startT = Math.max(folded ? prev.t : prev.tLast, startT);
      prev.tLast = startT;
    }

    let t = startT;
    let from = samples[Math.max(start - 1, 0)].s;
    const to = samples[end - 1].s;
    for (let j = start; j < end - 1; j++) {
      const s = samples[j].s;
      const step = s - from;
      const part = to - from;

      // reaches past stable points
      const isUnstable = to - s <= reach;
      t = lerp(t, tick, isUnstable ? step / part : 1 - Math.exp(-step / reach));
      samples[j].t = t;
      samples[j].tLast = t;
      from = s;
    }
    start = end;
  }
}
