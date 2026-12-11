// lengths are screen px, so they hold at any zoom
export type CurveOptions = {
  zoom: number;
  windowPx: number; // lookahead/behind window
  windowMs: number; // lookahead timing window
  clearancePx: number; // min distance between kept samples
  tolerancePx: number; // max distance between fit and samples
  streamline: number; // 0 to 1, how far samples trail the pen
  frameMs: number; // time between samples
};

export type ResolvedCurveOptions = Omit<
  CurveOptions,
  "windowPx" | "clearancePx" | "tolerancePx"
> & {
  window: number;
  clearance: number;
  tolerance: number;
};

export type OutlineOptions = {
  pressure: "auto" | "speed"; // "auto" uses pressure if available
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

export function withDefaults<T extends object>(defaults: T, options: Partial<T>): T {
  const o = { ...defaults };
  for (const key in options) {
    const value = options[key];
    if (value !== undefined) o[key] = value;
  }
  return o;
}

function assertPositive(name: string, v: number) {
  if (v <= 0) throw new RangeError(`${name} must be positive, got ${v}`);
}

// converts screen px to drawing px
export function resolveCurveOptions(options: Partial<CurveOptions>): ResolvedCurveOptions {
  const { windowPx, clearancePx, tolerancePx, streamline, zoom, ...rest } = withDefaults(
    CURVE_DEFAULTS,
    options,
  );

  assertPositive("clearance", clearancePx);
  assertPositive("tolerance", tolerancePx);
  assertPositive("zoom", zoom);

  if (0 > streamline || streamline > 1)
    throw new RangeError(`streamline must be 0 to 1, got ${streamline}`);

  const px = 1 / zoom;
  return {
    ...rest,
    window: windowPx * px,
    clearance: clearancePx * px,
    tolerance: tolerancePx * px,
    streamline,
    zoom,
  };
}
