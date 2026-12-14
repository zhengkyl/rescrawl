import type { Curve } from "../fit/curve.ts";
import { resolveSpeedOptions, type SpeedOptions } from "../options.ts";
import { clamp } from "../math.ts";

export function makeSpeedPressure(options: Partial<SpeedOptions> = {}): (curve: Curve) => Curve {
  const o = resolveSpeedOptions(options);
  return (curve) => {
    const ss = curve.samples;
    const window = o.windowPx / curve.zoom;
    let from = 0;
    const samples = ss.map((s, i) => {
      while (from + 1 < i && s.s - ss[from + 1].s >= window) from++;
      const distance = (s.s - ss[from].s) * curve.zoom;
      // the first sample has gone nowhere yet
      if (distance === 0) return { ...s, p: 0.5 };
      // Infinity where untimed
      const speed = distance / (s.t - ss[from].t);
      const speedRatio = (speed - o.minSpeed) / (o.maxSpeed - o.minSpeed);
      return { ...s, p: o.pressureCurve(clamp(speedRatio, 0, 1)) };
    });
    return { ...curve, samples };
  };
}
