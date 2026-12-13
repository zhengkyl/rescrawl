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
  minSize: number; // drawing px, when sizeCurve outputs 0
  maxSize: number; // drawing px, when sizeCurve outputs 1
  sizeCurve: (pressure: number) => number;
  spread: number; // brush sizes the width trails the pressure by
  pooling: number; // 0 to 1, how fast a still pen's ink grows to maxSize
};

export type SpeedOptions = {
  minSpeed: number;
  maxSpeed: number;
  pressureCurve: (speed: number) => number;
  windowPx: number;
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
  minSize: 2,
  maxSize: 16,
  sizeCurve: (p) => p,
  spread: 1,
  pooling: 0.75,
};

export const SPEED_DEFAULTS: SpeedOptions = {
  minSpeed: 0, // px/ms, passed as 0 to pressureCurve
  maxSpeed: 0.5, // px/ms, passed as 1 to pressureCurve
  pressureCurve: (x) => 1 - x,
  windowPx: 16,
};

export function withDefaults<T extends object>(defaults: T, options: Partial<T>): T {
  const o = { ...defaults };
  for (const key in options) {
    const value = options[key];
    if (value != null) o[key] = value;
  }
  return o;
}

function assertAboveZero(name: string, v: number) {
  if (v <= 0) throw new RangeError(`${name} must be > 0, got ${v}`);
}

function assertNotNegative(name: string, v: number) {
  if (v < 0) throw new RangeError(`${name} must be >= 0, got ${v}`);
}

function assert0to1(name: string, v: number) {
  if (v < 0 || v > 1) throw new RangeError(`${name} must be 0 to 1, got ${v}`);
}

// converts screen px to drawing px
export function resolveCurveOptions(options: Partial<CurveOptions>): ResolvedCurveOptions {
  const { windowPx, clearancePx, tolerancePx, streamline, zoom, ...rest } = withDefaults(
    CURVE_DEFAULTS,
    options,
  );

  assertAboveZero("clearancePx", clearancePx);
  assertAboveZero("tolerancePx", tolerancePx);
  assertAboveZero("zoom", zoom);
  assert0to1("streamline", streamline);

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

export function resolveOutlineOptions(options: Partial<OutlineOptions>): OutlineOptions {
  const o = withDefaults(OUTLINE_DEFAULTS, options);
  assertNotNegative("spread", o.spread);
  assert0to1("pooling", o.pooling);
  return o;
}

export function resolveSpeedOptions(options: Partial<SpeedOptions>): SpeedOptions {
  const o = withDefaults(SPEED_DEFAULTS, options);
  // equal, every speed divides by zero
  if (o.maxSpeed === o.minSpeed) {
    throw new RangeError(`maxSpeed must differ from minSpeed, got ${o.maxSpeed}`);
  }
  return o;
}
