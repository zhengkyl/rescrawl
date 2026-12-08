// lengths are screen px, so they hold at any zoom
export type CurveOptions = {
  zoom: number; // screen px per drawing px

  smoothWindow: number; // arc length window, smooths dense stretches
  smoothing: number; // 0 to 1, how far samples trail the pen
  minMove: number;
  framePeriod: number; // ms between input frames
  lookahead: number; // a corner's arms take half each

  tolerance: number;
  refitRounds: number; // rounds of resolving sample's u
  settleTime: number; // most ms of drawing one segment may span
};

export type OutlineOptions = {
  // "auto": the points' own pressure when they carry one, else from speed
  pressure: "auto" | "speed";
  thinSpeed: number; // screen px/ms at which pressure halves
  width: number; // max width in drawing px
  thinnest: number; // outline min width as a fraction of width
  widthLag: number; // ms for the width to catch up
};

export const CURVE_DEFAULTS: CurveOptions = {
  zoom: 1,
  smoothWindow: 4,
  smoothing: 0.25,
  minMove: 1,
  framePeriod: 1000 / 60,
  lookahead: 8,
  tolerance: 0.5,
  refitRounds: 2,
  settleTime: 100,
};

export const OUTLINE_DEFAULTS: OutlineOptions = {
  pressure: "auto",
  thinSpeed: 0.5,
  width: 16,
  thinnest: 0.5,
  widthLag: 80,
};

// a spread would copy an undefined over its default
export function withDefaults<T extends object>(defaults: T, options: Partial<T>): T {
  const given = Object.entries(options).filter(([, v]) => v !== undefined);
  return { ...defaults, ...Object.fromEntries(given) };
}

// converts screen px to drawing px
export function resolveCurveOptions(options: Partial<CurveOptions>): CurveOptions {
  const o = withDefaults(CURVE_DEFAULTS, options);
  if (o.zoom <= 0) throw new RangeError(`zoom must be positive, got ${o.zoom}`);
  if (o.tolerance <= 0) throw new RangeError(`tolerance must be positive, got ${o.tolerance}`);
  if (Number.isNaN(o.smoothing) || o.smoothing < 0 || o.smoothing > 1) {
    throw new RangeError(`smoothing must be 0 to 1, got ${o.smoothing}`);
  }
  const px = 1 / o.zoom;
  o.smoothWindow *= px;
  o.minMove *= px;
  o.lookahead *= px;
  o.tolerance *= px;
  return o;
}
