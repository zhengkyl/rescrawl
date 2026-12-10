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
import { fromCubics, toCubics } from "./edit";
import { savedSignal } from "./storage";
import type { EditNode, Point, Stroke } from "./stroke";

// zoom and width come from each stroke
export type CurveKnobs = Omit<CurveOptions, "zoom">;
export type OutlineKnobs = Omit<OutlineOptions, "width">;
const { zoom: _zoom, ...curveDefaults } = CURVE_DEFAULTS;
const { width: _width, ...outlineDefaults } = OUTLINE_DEFAULTS;

// bump when a knob's meaning, default or range changes
export const curveKnobs = savedSignal<CurveKnobs>("rescrawl-curve-8", curveDefaults);
export const outlineKnobs = savedSignal<OutlineKnobs>("rescrawl-outline-1", outlineDefaults);

// finished strokes' fits, by their points, which an
// edit, a new color or size keeps
const fits = new WeakMap<Point[], { options: CurveKnobs; zoom: number; curve: Curve }>();

// the library's fit, even where the stroke was edited
// now: the pen is still down
// prev: this stroke's last curve, to skip work
export function fitStroke(stroke: Stroke, options: CurveKnobs, prev?: Curve, now?: number) {
  const { points, zoom } = stroke;
  if (prev !== undefined || now !== undefined) {
    return fitCurve(points, { ...options, zoom, now }, prev);
  }
  const kept = fits.get(points);
  if (kept !== undefined && kept.options === options && kept.zoom === zoom) return kept.curve;
  const curve = fitCurve(points, { ...options, zoom });
  fits.set(points, { options, zoom, curve });
  return curve;
}

// the fit with nodes edited by hand,
// its samples set the widths
export function editedCurve(fit: Curve, nodes: EditNode[]): Curve {
  return { ...fit, nodes: toCubics(nodes, fit.samples), settled: nodes.length };
}

// an edit starts from the fit's
export function nodesOf(stroke: Stroke, options: CurveKnobs): EditNode[] {
  return stroke.nodes ?? fromCubics(fitStroke(stroke, options).nodes);
}

// what the stroke draws
export function strokeCurve(stroke: Stroke, options: CurveKnobs): Curve {
  const fit = fitStroke(stroke, options);
  return stroke.nodes === undefined ? fit : editedCurve(fit, stroke.nodes);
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
