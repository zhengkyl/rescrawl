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

type Bounds = { minX: number; minY: number; maxX: number; maxY: number };

export function strokesBounds(strokes: Stroke[]): Bounds | null {
  if (strokes.length === 0) return null;
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const stroke of strokes)
    for (const pt of stroke.points) {
      if (pt.x < minX) minX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y > maxY) maxY = pt.y;
    }
  return { minX, minY, maxX, maxY };
}
