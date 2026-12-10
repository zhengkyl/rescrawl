// lengths are screen px, so they hold at any zoom
export type CurveOptions = {
  zoom: number; // screen px per drawing px

  // How much input a step reads, along the line and
  // ahead in time. The window smooths dense stretches,
  // steps out of a corner within it go, a pause longer than
  // windowMs is a stop, and a segment spans at most
  // windowMs. Ink settles within a few windows.
  // windowPx works best from 4 to 8: below, the hook a
  // hand makes leaving a corner shows, and above, ink
  // moves more while drawing.
  windowPx: number;
  windowMs: number;
  // a sample this near the last one kept is folded into
  // it, so a turn is read over at least this much line
  clearancePx: number;
  tolerancePx: number; // how far a skipped sample may lie off its segment
  streamline: number; // 0 to 1, how far samples trail the pen
  // the input device's frame period
  frameMs: number;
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
  windowPx: 4,
  windowMs: 100,
  clearancePx: 1.5,
  tolerancePx: 0.5,
  streamline: 0.25,
  frameMs: 1000 / 60,
  zoom: 1,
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
  if (o.tolerancePx <= 0) {
    throw new RangeError(`tolerancePx must be positive, got ${o.tolerancePx}`);
  }
  // at 0, a step however short makes a sample
  if (o.clearancePx <= 0)
    throw new RangeError(`clearancePx must be positive, got ${o.clearancePx}`);
  if (Number.isNaN(o.streamline) || o.streamline < 0 || o.streamline > 1) {
    throw new RangeError(`streamline must be 0 to 1, got ${o.streamline}`);
  }
  const px = 1 / o.zoom;
  o.windowPx *= px;
  o.clearancePx *= px;
  o.tolerancePx *= px;
  return o;
}
