import {
  buildOutline,
  CURVE_DEFAULTS,
  type Curve,
  type CurveOptions,
  fitCurve,
  type Outline,
  OUTLINE_DEFAULTS,
  type OutlineOptions,
  writeCurve,
  writeOutline,
} from "rescrawl";
import { savedSignal } from "./storage";
import type { Stroke } from "./stroke";

// zoom and width come from each stroke
export type CurveKnobs = Omit<CurveOptions, "zoom">;
export type OutlineKnobs = Omit<OutlineOptions, "width">;
const { zoom: _zoom, ...curveDefaults } = CURVE_DEFAULTS;
const { width: _width, ...outlineDefaults } = OUTLINE_DEFAULTS;

// bump when a knob's meaning changes
export const curveKnobs = savedSignal<CurveKnobs>("rescrawl-curve-1", curveDefaults);
export const outlineKnobs = savedSignal<OutlineKnobs>("rescrawl-outline-1", outlineDefaults);

// now: the pen is still down
// prev: this stroke's last curve, to skip work
export function fitStroke(stroke: Stroke, options: CurveKnobs, prev?: Curve, now?: number) {
  return fitCurve(stroke.points, { ...options, zoom: stroke.zoom, now }, prev);
}

// none for the pen
// `cutWidth`: cut for masks that wide
export function buildStrokeOutline(
  stroke: Stroke,
  curve: Curve,
  options: OutlineKnobs,
  cutWidth?: number,
): Outline {
  if (stroke.brush === "pen") return { shapes: [], tolerance: curve.tolerance };
  return buildOutline(curve, { ...options, width: stroke.size }, cutWidth);
}

// the pen strokes it, a brush fills it
export function writeStroke(stroke: Stroke, curve: Curve, options: OutlineKnobs): string {
  if (stroke.brush === "pen") return writeCurve(curve);
  return writeOutline(buildStrokeOutline(stroke, curve, options));
}
