export { type Curve, fitCurve } from "./fit/curve.ts";
export type { CubicNode } from "./fit/cubics.ts";
export type { Sample } from "./fit/smooth.ts";
export type { Point } from "./math.ts";
export {
  CURVE_DEFAULTS,
  type CurveOptions,
  OUTLINE_DEFAULTS,
  type OutlineOptions,
} from "./options.ts";
export {
  buildOutline,
  type Outline,
  type OutlineNode,
  type OutlineShape,
} from "./outline/outline.ts";
export { decimalsFor, writeCurve, writeOutline } from "./write.ts";
