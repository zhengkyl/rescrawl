import {
  CURVE_DEFAULTS,
  type Curve,
  type CurveOptions,
  makeFitCurve,
  makeOutlineCurve,
  type Outline,
  type OutlineCurve,
  OUTLINE_DEFAULTS,
  SPEED_DEFAULTS,
  writeCurve,
  writeOutline,
} from "rescrawl";
import { fromCubics, toCubics } from "./edit";
import { savedSignal } from "./storage";
import type { EditNode, Point, Stroke } from "./stroke";

// zoom and size come from each stroke
export type CurveKnobs = Omit<CurveOptions, "zoom">;
const { zoom: _zoom, ...curveDefaults } = CURVE_DEFAULTS;

// `penPressure`: a pen's own, else from speed
// `thinning`: 0 to 1, minSize is size × (1 − thinning)
export type OutlineKnobs = {
  penPressure: boolean;
  thinning: number;
  minSpeed: number;
  maxSpeed: number;
  speedWindowPx: number;
  spread: number;
  pooling: number;
};
export const outlineDefaults: OutlineKnobs = {
  penPressure: true,
  thinning: 1 - OUTLINE_DEFAULTS.minSize / OUTLINE_DEFAULTS.maxSize,
  minSpeed: SPEED_DEFAULTS.minSpeed,
  maxSpeed: SPEED_DEFAULTS.maxSpeed,
  speedWindowPx: SPEED_DEFAULTS.windowPx,
  spread: OUTLINE_DEFAULTS.spread,
  pooling: OUTLINE_DEFAULTS.pooling,
};

// bump when a knob's meaning, default or range changes
export const curveKnobs = savedSignal<CurveKnobs>("rescrawl-curve-8", curveDefaults);
export const outlineKnobs = savedSignal<OutlineKnobs>("rescrawl-outline-5", outlineDefaults);

// none for the pen, which strokes the curve
// a pen's own pressure, else from speed
export function outlinerFor(stroke: Stroke, k: OutlineKnobs): OutlineCurve | undefined {
  if (stroke.brush === "pen") return undefined;
  const { size } = stroke;
  return makeOutlineCurve(
    {
      minSize: size * (1 - k.thinning),
      maxSize: size,
      spread: k.spread,
      pooling: k.pooling,
    },
    k.penPressure && stroke.pointer === "pen"
      ? undefined
      : { minSpeed: k.minSpeed, maxSpeed: k.maxSpeed, windowPx: k.speedWindowPx },
  );
}

// finished strokes' fits, by their points, which an
// edit, a new color or size keeps
const fits = new WeakMap<Point[], { options: CurveKnobs; zoom: number; curve: Curve }>();

// the library's fit, even where the stroke was edited
// now: the pen is still down
export function fitStroke(stroke: Stroke, options: CurveKnobs, now?: number) {
  const { points, zoom } = stroke;
  const fit = makeFitCurve({ ...options, zoom });
  if (now != null) return fit(points, now);
  const kept = fits.get(points);
  if (kept != null && kept.options === options && kept.zoom === zoom) return kept.curve;
  const curve = fit(points);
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
  return stroke.nodes == null ? fit : editedCurve(fit, stroke.nodes);
}

// the pen strokes the curve, a brush fills the outline
export function writeInk({ curve, outline }: { curve: Curve; outline?: Outline }): string {
  return outline == null ? writeCurve(curve) : writeOutline(outline);
}

export function writeStroke(stroke: Stroke, curve: Curve, options: OutlineKnobs): string {
  return writeInk({ curve, outline: outlinerFor(stroke, options)?.(curve) });
}
