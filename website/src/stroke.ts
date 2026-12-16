import type { WidthPoint } from "rescrawl";

// what a brush starts as
export type Preset = "pen" | "brush";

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

export const PRESET_LOOKS: Record<Preset, { size: number; color: string }> = {
  pen: { size: 8, color: "#000000" },
  brush: { size: 16, color: "#000000" },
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
