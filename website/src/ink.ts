import {
  CURVE_DEFAULTS,
  type Curve,
  type CurveOptions,
  makeFitCurve,
  makeOutlineCurve,
  makeWidths,
  type Outline,
  OUTLINE_DEFAULTS,
  outlineInk,
  type Point,
  SPEED_DEFAULTS,
  startCurve,
  writeCurve,
  writeOutline,
} from "rescrawl";
import { PRESSURE_CURVES, type PressureCurve, SIZE_CURVES, type SizeCurve } from "./curves";
import { fromCubics, toCubics } from "./edit";
import { keepInput } from "./recentInput";
import { savedSignal } from "./storage";
import type { Brush, Stroke } from "./stroke";

// the settings draw new strokes, finished ones keep
// what they made
// zoom and size come from each stroke
export type CurveKnobs = Omit<CurveOptions, "zoom">;
const { zoom: _zoom, ...curveDefaults } = CURVE_DEFAULTS;

// `penPressure`: a pen's own, else from speed
// `minSize`: 0 to 1, of the stroke's size
export type OutlineKnobs = {
  penPressure: boolean;
  minSize: number;
  sizeCurve: SizeCurve;
  minSpeed: number;
  maxSpeed: number;
  pressureCurve: PressureCurve;
  speedWindowPx: number;
  taper: number;
  pooling: number;
};
export const outlineDefaults: OutlineKnobs = {
  penPressure: true,
  minSize: OUTLINE_DEFAULTS.minSize / OUTLINE_DEFAULTS.maxSize,
  sizeCurve: "linear",
  minSpeed: SPEED_DEFAULTS.minSpeed,
  maxSpeed: SPEED_DEFAULTS.maxSpeed,
  pressureCurve: "linear",
  speedWindowPx: SPEED_DEFAULTS.windowPx,
  taper: OUTLINE_DEFAULTS.taper,
  pooling: OUTLINE_DEFAULTS.pooling,
};

// bump when a knob's meaning, default or range changes
export const curveKnobs = savedSignal<CurveKnobs>("rescrawl-curve-8", curveDefaults);
export const outlineKnobs = savedSignal<OutlineKnobs>("rescrawl-outline-6", outlineDefaults);

// screen px at the zoom a stroke was drawn at: how far
// its outline may be off its widths, and the saved
// widths off the ones drawn
const OUTLINE_PX = 0.5;
const WIDTH_PX = 0.1;

type Look = Pick<Stroke, "size" | "color" | "zoom">;

// Draws a stroke with the settings as the press found
// them, the pen's as a line of one width. `end` makes the
// finished stroke.
// `pointer`: what drew it, PointerEvent.pointerType
export function startStroke(brush: Brush, look: Look, pointer: string) {
  const k = outlineKnobs.value;
  const knobs = { ...curveKnobs.value, ...k };
  const fit = makeFitCurve({ ...curveKnobs.value, zoom: look.zoom });
  const options = {
    minSize: look.size * k.minSize,
    maxSize: look.size,
    sizeCurve: SIZE_CURVES[k.sizeCurve].at,
    taper: k.taper,
    pooling: k.pooling,
  };
  const speed =
    k.penPressure && pointer === "pen"
      ? undefined
      : {
          minSpeed: k.minSpeed,
          maxSpeed: k.maxSpeed,
          pressureCurve: PRESSURE_CURVES[k.pressureCurve].at,
          windowPx: k.speedWindowPx,
        };
  const live = startCurve(fit, brush === "pen" ? undefined : makeOutlineCurve(options, speed));
  return {
    draw(points: Point[], now: number): string {
      const { curve, outline } = live.draw(points, now);
      return outline == null ? writeCurve(curve) : writeOutline(outline);
    },
    end(points: Point[]): Stroke {
      const { curve } = live.end(points);
      const stroke: Stroke = { ...look, nodes: fromCubics(curve.nodes) };
      if (brush === "brush") {
        stroke.widths = makeWidths(options, speed)(curve, WIDTH_PX / look.zoom);
      }
      keepInput(stroke, { ...look, brush, points, pointer, dpr: devicePixelRatio, knobs });
      return stroke;
    },
  };
}

type Line = Pick<Curve, "nodes" | "tolerance">;

const lines = new WeakMap<Stroke, Line>();

// the stroke's line as the library draws it
export function lineOf(stroke: Stroke): Line {
  let line = lines.get(stroke);
  if (line == null) {
    line = { nodes: toCubics(stroke.nodes), tolerance: OUTLINE_PX / stroke.zoom };
    lines.set(stroke, line);
  }
  return line;
}

// none for a line of one width
// `cutWidth`: see outlineInk
export function outlineOf(stroke: Stroke, cutWidth?: number): Outline | undefined {
  const { widths, size } = stroke;
  return widths && outlineInk({ ...lineOf(stroke), widths }, size, cutWidth);
}

const paths = new WeakMap<Stroke, string>();

// to stroke the line, or fill the outline
export function pathOf(stroke: Stroke): string {
  let path = paths.get(stroke);
  if (path == null) {
    const outline = outlineOf(stroke);
    path = outline == null ? writeCurve(lineOf(stroke)) : writeOutline(outline);
    paths.set(stroke, path);
  }
  return path;
}
