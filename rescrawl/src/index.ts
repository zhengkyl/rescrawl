export type { CubicNode } from "./fit/cubics.ts";
export { makeFitCurve, type Curve, type FitCurve } from "./fit/curve.ts";
export type { Sample } from "./fit/smooth.ts";
export { startCurve, type LiveCurve } from "./live.ts";
export type { Point } from "./math.ts";
export {
  CURVE_DEFAULTS,
  OUTLINE_DEFAULTS,
  SPEED_DEFAULTS,
  type CurveOptions,
  type OutlineOptions,
  type SpeedOptions,
} from "./options.ts";
export {
  type Ink,
  makeOutlineCurve,
  type Outline,
  type OutlineCurve,
  outlineInk,
  type OutlineNode,
  type OutlineShape,
} from "./outline/outline.ts";
export { finalWidth, makeWidths, type WidthPoint } from "./outline/width.ts";
export { decimalsFor, writeCurve, writeOutline } from "./write.ts";
