// the curves the settings offer, 0 to 1 in and out
// saved by key

const smoothstep = (x: number) => x * x * (3 - 2 * x);

// pressure to size
export const SIZE_CURVES = {
  linear: { label: "Linear", at: (p: number) => p },
  soft: { label: "Soft, a light press draws thicker", at: (p: number) => Math.sqrt(p) },
  firm: { label: "Firm, a light press stays thin", at: (p: number) => p * p },
  smooth: { label: "S-curve", at: smoothstep },
  // where most of the pen samples' pressure lies
  narrow: {
    label: "Narrow, full size from pressure 0.5",
    at: (p: number) => Math.min(Math.max((p - 0.15) / 0.35, 0), 1),
  },
};

// speed to pressure, min speed at 0 and max at 1
export const PRESSURE_CURVES = {
  linear: { label: "Linear", at: (v: number) => 1 - v },
  early: { label: "Early, thins at low speeds", at: (v: number) => 1 - Math.sqrt(v) },
  late: { label: "Late, thins near max speed", at: (v: number) => 1 - v * v },
  smooth: { label: "S-curve", at: (v: number) => 1 - smoothstep(v) },
  reversed: { label: "Reversed, faster is thicker", at: (v: number) => v },
};

export type SizeCurve = keyof typeof SIZE_CURVES;
export type PressureCurve = keyof typeof PRESSURE_CURVES;
