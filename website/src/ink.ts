import {
  CURVE_DEFAULTS,
  type Curve,
  type CurveOptions,
  makeFitCurve,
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
import { type Box, inkBox } from "./box";
import { cached } from "./cached";
import { PRESSURE_CURVES, type PressureCurve, SIZE_CURVES, type SizeCurve } from "./curves";
import { fromCubics, toCubics } from "./edit";
import { savedSignal } from "./storage";
import { type InkTexture, newId, type Preset, type Stroke } from "./stroke";

// zoom and size come from each stroke
type CurveKnobs = Omit<CurveOptions, "zoom">;
const { zoom: _zoom, ...curveDefaults } = CURVE_DEFAULTS;

// a brush, but for its name, size and color
// `minSize`: 0 to 1, of the stroke's size; at 1 it
// draws a line of one width
export type BrushKnobs = CurveKnobs & {
  minSize: number;
  sizeCurve: SizeCurve;
  taper: number;
  pooling: number;
  texture: InkTexture | null;
};
const brushKnobs: BrushKnobs = {
  ...curveDefaults,
  minSize: OUTLINE_DEFAULTS.minSize / OUTLINE_DEFAULTS.maxSize,
  sizeCurve: "linear",
  taper: OUTLINE_DEFAULTS.taper,
  pooling: OUTLINE_DEFAULTS.pooling,
  texture: null,
};
export const PRESET_KNOBS: Record<Preset, BrushKnobs> = {
  pen: { ...brushKnobs, minSize: 1 },
  brush: brushKnobs,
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
export const speedKnobs = savedSignal("rescrawl-speed-1", SPEED_PRESET);

// screen px at the zoom a stroke was drawn at: how far
// its outline may be off its widths, and the saved
// widths off the ones drawn
const OUTLINE_PX = 0.5;
const WIDTH_PX = 0.1;

// a brush as a press finds it
// `size`: drawing px
// `zoom`: the view's
// `pointer`: PointerEvent.pointerType
export type Nib = {
  size: number;
  color: string;
  zoom: number;
  pointer: string;
  knobs: BrushKnobs;
  speed: SpeedKnobs;
};

// Draws a stroke from a press's points: `draw` with the
// pen still down, then `end` once it's lifted. Both
// return the stroke, and the samples its line was fit to.
export function startStroke({ size, color, zoom, pointer, knobs, speed }: Nib) {
  const id = newId();
  const live = startCurve(makeFitCurve({ ...knobs, zoom }));
  const fromSpeed =
    speed.penPressure && pointer === "pen"
      ? undefined
      : {
          minSpeed: speed.minSpeed,
          maxSpeed: speed.maxSpeed,
          pressureCurve: PRESSURE_CURVES[speed.pressureCurve].at,
          windowPx: speed.speedWindowPx,
        };
  const widths =
    knobs.minSize < 1
      ? makeWidths(
          {
            minSize: size * knobs.minSize,
            maxSize: size,
            sizeCurve: SIZE_CURVES[knobs.sizeCurve].at,
            taper: knobs.taper,
            pooling: knobs.pooling,
          },
          fromSpeed,
        )
      : undefined;
  // `tolerance`: drawing px the widths may be off
  function made(curve: Curve, tolerance: number): { stroke: Stroke; samples: Point[] } {
    const stroke: Stroke = { id, nodes: fromCubics(curve.nodes), size, color, zoom };
    if (widths != null) stroke.widths = widths(curve, tolerance);
    if (knobs.texture != null) stroke.texture = knobs.texture;
    return { stroke, samples: curve.samples };
  }
  return {
    // all the widths, as dropping some would move laid ink
    draw: (points: Point[], now: number) => made(live.draw(points, now).curve, 0),
    end: (points: Point[]) => made(live.end(points).curve, WIDTH_PX / zoom),
  };
}

// the stroke's line as the library draws it
export const lineOf = cached(({ nodes, zoom }: Stroke): Pick<Curve, "nodes" | "tolerance"> => ({
  nodes: toCubics(nodes),
  tolerance: OUTLINE_PX / zoom,
}));

// none for a line of one width
// `cutWidth`: see outlineInk
export function outlineOf(stroke: Stroke, cutWidth?: number): Outline | undefined {
  const { widths, size } = stroke;
  return widths && outlineInk({ ...lineOf(stroke), widths }, size, cutWidth);
}

const inkOf = cached((stroke: Stroke) => {
  const line = lineOf(stroke);
  const outline = outlineOf(stroke);
  return {
    d: outline == null ? writeCurve(line) : writeOutline(outline),
    box: inkBox(line.nodes, outline, stroke.size),
  };
});

// to stroke the line, or fill the outline
export const pathOf = (stroke: Stroke): string => inkOf(stroke).d;

// around the ink, without its texture
export const boxOf = (stroke: Stroke): Box => inkOf(stroke).box;
