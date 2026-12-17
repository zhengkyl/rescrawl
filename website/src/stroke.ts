import type { WidthPoint } from "rescrawl";

// a finished stroke: what the pen's input and the
// settings made, so neither changes it any more
// `id`: the same once it's edited, and not in files
export type Stroke = {
  id: number;
  nodes: StrokeNode[];
  // none for a line of one width
  widths?: WidthPoint[];
  size: number;
  color: string;
  // none for plain ink
  texture?: InkTexture;
  // in the layer painted under the other strokes
  behind?: boolean;
  // the view's when it was drawn, for how finely
  // it's drawn and saved
  zoom: number;
};

// noise that moves the ink by up to `shift`
// `size`: of the noise, like `shift` in stroke sizes
// `octaves`: at the most, finer than a pixel are left out
export type InkTexture = { size: number; shift: number; octaves: number };

// `t`, `dur`: when the pen came, and the ms it stayed
// `ix, iy`, `ox, oy`: the handles in and out,
// on the node at the ends
export type StrokeNode = {
  x: number;
  y: number;
  t: number;
  dur: number;
  ix: number;
  iy: number;
  ox: number;
  oy: number;
  corner: boolean;
};

let lastId = 0;
export const newId = (): number => ++lastId;

export const eventTime = (e: Event): number => performance.timeOrigin + e.timeStamp;
export const timeNow = (): number => performance.timeOrigin + performance.now();

export const strokeStart = (s: Stroke): number => s.nodes[0].t;
export const strokeEnd = (s: Stroke): number => {
  const last = s.nodes[s.nodes.length - 1];
  return last.t + last.dur;
};

// the layer behind, then the one in front
export const layersOf = (strokes: Stroke[]): Stroke[][] => [
  strokes.filter((s) => s.behind),
  strokes.filter((s) => !s.behind),
];
export const inPaintOrder = (strokes: Stroke[]): Stroke[] => layersOf(strokes).flat();

// ms cut from before each stroke by capping pauses
export function pauseOffsets(strokes: Stroke[], maxPause: number): number[] {
  const offsets: number[] = [];
  // the paint order can differ from the drawing order
  const drawn = [...strokes.entries()].sort(([, a], [, b]) => strokeStart(a) - strokeStart(b));
  let offset = drawn.length > 0 ? strokeStart(drawn[0][1]) : 0;
  let last = offset;
  for (const [i, s] of drawn) {
    offset += Math.max(0, strokeStart(s) - last - maxPause);
    last = Math.max(last, strokeEnd(s));
    offsets[i] = offset;
  }
  return offsets;
}
