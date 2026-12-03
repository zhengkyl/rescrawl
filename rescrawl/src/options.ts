// lengths other than width are screen px
export type InkOptions = {
  zoom: number; // screen px per drawing px

  smoothWindow: number; // use an arc length window to only smooth dense sections
  minMove: number;
  framePeriod: number; // ms between input frames
  lookahead: number; // a corner's arms take half each

  tolerance: number;
  refitRounds: number; // rounds of resolving sample's u
  settleTime: number; // most ms of drawing one segment may span

  // "auto": the points' own pressure when they carry one, else from speed
  pressure: "auto" | "speed";
  thinSpeed: number; // screen px/ms at which pressure halves
  width: number; // line width or outline max width in drawing px
  thinnest: number; // outline min width as a fraction of width
  widthLag: number; // ms for the width to catch up
};

export const INK_DEFAULTS: InkOptions = {
  zoom: 1,
  smoothWindow: 4,
  minMove: 1,
  framePeriod: 1000 / 60,
  lookahead: 8,
  tolerance: 0.5,
  refitRounds: 2,
  settleTime: 100,
  pressure: "auto",
  thinSpeed: 0.5,
  width: 16,
  thinnest: 0.5,
  widthLag: 80,
};

// fills in defaults and converts screen px to drawing px
export function resolveOptions(options: Partial<InkOptions>): InkOptions {
  // a spread would copy an undefined over its default
  const given = Object.entries(options).filter(([, v]) => v !== undefined);
  const o: InkOptions = { ...INK_DEFAULTS, ...Object.fromEntries(given) };
  if (o.zoom <= 0) throw new RangeError(`zoom must be positive, got ${o.zoom}`);
  if (o.tolerance <= 0) throw new RangeError(`tolerance must be positive, got ${o.tolerance}`);

  const px = 1 / o.zoom;
  o.zoom = 1; // applied below
  o.smoothWindow *= px;
  o.minMove *= px;
  o.lookahead *= px;
  o.tolerance *= px;
  o.thinSpeed *= px;
  return o;
}
