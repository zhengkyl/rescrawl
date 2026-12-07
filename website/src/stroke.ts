export type Point = { x: number; y: number; t: number; p?: number };
export type Brush = "pen" | "brush";
export type Stroke = {
  points: Point[];
  zoom: number;
  brush: Brush;
  size: number;
  color: string;
  // the input, missing when unknown
  pointer?: string; // PointerEvent.pointerType
  dpr?: number; // window.devicePixelRatio
  // the curve edited by hand, drawn in place of the fit
  nodes?: EditNode[];
};

// `t`: the input's time at the node, for its width
// `ix, iy`, `ox, oy`: the handles in and out,
// on the node at the ends
// `edited`: changed by hand, where tests compare the fit
export type EditNode = {
  x: number;
  y: number;
  t: number;
  ix: number;
  iy: number;
  ox: number;
  oy: number;
  corner: boolean;
  edited: boolean;
};

export type BrushSettings = { size: number; color: string };
export const BRUSH_DEFAULTS: Record<Brush, BrushSettings> = {
  pen: { size: 8, color: "#000000" },
  brush: { size: 16, color: "#000000" },
};

export const eventTime = (e: Event): number => performance.timeOrigin + e.timeStamp;
export const timeNow = (): number => performance.timeOrigin + performance.now();

export const strokeStart = (s: Stroke): number => s.points[0].t;
export const strokeEnd = (s: Stroke): number => s.points[s.points.length - 1].t;

// ms cut from before each stroke by capping pauses
export function pauseOffsets(strokes: Stroke[], maxPause: number): number[] {
  const offsets: number[] = [];
  let offset = strokes.length > 0 ? strokeStart(strokes[0]) : 0;
  let last = offset;
  for (const s of strokes) {
    offset += Math.max(0, strokeStart(s) - last - maxPause);
    last = Math.max(last, strokeEnd(s));
    offsets.push(offset);
  }
  return offsets;
}
