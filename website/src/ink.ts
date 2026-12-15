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
import { savedSignal } from "./storage";
import type { Brush, InkTexture, Stroke } from "./stroke";

// zoom and size come from each stroke
type CurveKnobs = Omit<CurveOptions, "zoom">;
const { zoom: _zoom, ...curveDefaults } = CURVE_DEFAULTS;

// A brush, but for its size and color. It draws new
// strokes, finished ones keep what it made.
// `minSize`: 0 to 1, of the stroke's size; at 1 it
// draws a line of one width
export type BrushKnobs = CurveKnobs & {
  minSize: number;
  sizeCurve: SizeCurve;
  taper: number;
  pooling: number;
  texture: InkTexture | null;
};
const brushPreset: BrushKnobs = {
  ...curveDefaults,
  minSize: OUTLINE_DEFAULTS.minSize / OUTLINE_DEFAULTS.maxSize,
  sizeCurve: "linear",
  taper: OUTLINE_DEFAULTS.taper,
  pooling: OUTLINE_DEFAULTS.pooling,
  texture: null,
};
export const BRUSH_PRESETS: Record<Brush, BrushKnobs> = {
  pen: { ...brushPreset, minSize: 1 },
  brush: brushPreset,
};

// how speed turns to pressure, for every brush
// `penPressure`: a pen's own, else from speed
export type SpeedKnobs = {
  penPressure: boolean;
  minSpeed: number;
  maxSpeed: number;
  pressureCurve: PressureCurve;
  speedWindowPx: number;
};
export const SPEED_PRESET: SpeedKnobs = {
  penPressure: true,
  minSpeed: SPEED_DEFAULTS.minSpeed,
  maxSpeed: SPEED_DEFAULTS.maxSpeed,
  pressureCurve: "linear",
  speedWindowPx: SPEED_DEFAULTS.windowPx,
};

// bump when a knob's meaning, default or range changes
export const brushKnobs = savedSignal("rescrawl-brush-knobs-1", BRUSH_PRESETS);
export const speedKnobs = savedSignal("rescrawl-speed-1", SPEED_PRESET);

// screen px at the zoom a stroke was drawn at: how far
// its outline may be off its widths, and the saved
// widths off the ones drawn
const OUTLINE_PX = 0.5;
const WIDTH_PX = 0.1;

type Look = Pick<Stroke, "size" | "color" | "zoom">;

// `pointer`: what drew the points, PointerEvent.pointerType
function stages(brush: BrushKnobs, speed: SpeedKnobs, look: Look, pointer: string) {
  const fit = makeFitCurve({ ...brush, zoom: look.zoom });
  const options = {
    minSize: look.size * brush.minSize,
    maxSize: look.size,
    sizeCurve: SIZE_CURVES[brush.sizeCurve].at,
    taper: brush.taper,
    pooling: brush.pooling,
  };
  const fromSpeed =
    speed.penPressure && pointer === "pen"
      ? undefined
      : {
          minSpeed: speed.minSpeed,
          maxSpeed: speed.maxSpeed,
          pressureCurve: PRESSURE_CURVES[speed.pressureCurve].at,
          windowPx: speed.speedWindowPx,
        };
  const varies = brush.minSize < 1;
  const textured = { ...look, ...(brush.texture && { texture: brush.texture }) };
  return {
    fit,
    outline: varies ? makeOutlineCurve(options, fromSpeed) : undefined,
    // the stroke before its line is made
    look: { ...textured, nodes: [], ...(varies && { widths: [] }) } as Stroke,
    // and the samples its line was fit to
    finish(curve: Curve): { stroke: Stroke; samples: Point[] } {
      const { samples } = curve;
      const nodes = fromCubics(curve.nodes);
      if (!varies) return { stroke: { ...textured, nodes }, samples };
      const widths = makeWidths(options, fromSpeed)(curve, WIDTH_PX / look.zoom);
      return { stroke: { ...textured, nodes, widths }, samples };
    },
  };
}

// draws a stroke with the settings as the press found
// them; `end` makes the finished stroke
export function startStroke(brush: BrushKnobs, speed: SpeedKnobs, look: Look, pointer: string) {
  const { fit, outline, look: stroke, finish } = stages(brush, speed, look, pointer);
  const live = startCurve(fit, outline);
  return {
    look: stroke,
    draw(points: Point[], now: number): string {
      const { curve, outline } = live.draw(points, now);
      return outline == null ? writeCurve(curve) : writeOutline(outline);
    },
    end: (points: Point[]) => finish(live.end(points).curve),
  };
}

// the stroke these points make, finished
// `now`: as it was then, the pen still down
export function makeStroke(
  brush: BrushKnobs,
  speed: SpeedKnobs,
  look: Look,
  pointer: string,
  points: Point[],
  now?: number,
) {
  const { fit, finish } = stages(brush, speed, look, pointer);
  return finish(fit(points, now));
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
