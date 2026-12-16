import type { InkTexture, Stroke } from "./stroke";

// Textures move ink by noise. It's fixed to the page and
// sized by the stroke, so laid ink keeps its texture. The
// canvas and SVG files draw it with a filter, the other
// exports pixel by pixel, as the filter would.

// what the editor offers, its sliders start there
export const TEXTURES: Record<string, { label: string; texture: InkTexture }> = {
  crayon: { label: "Crayon", texture: { size: 0.6, shift: 0.5, octaves: 3 } },
  fine: { label: "Fine", texture: { size: 0.25, shift: 0.16, octaves: 3 } },
  // large, smooth noise, so the whole line wavers
  wobble: { label: "Wobble", texture: { size: 3, shift: 0.3, octaves: 2 } },
};

// of the noise; a boil counts up from it
export const SEED = 1;
// the noise channels that shift x and y
export const SHIFT_X = "R";
export const SHIFT_Y = "A";
// device px, a smaller shift draws plain ink
const MIN_SHIFT_PX = 0.5;

// a stroke's texture in drawing px
export type Noise = InkTexture;

// none for plain ink, or a shift too fine to show
// `px`: device px a drawing px
export function noiseOf({ texture, size }: Stroke, px: number): Noise | null {
  if (texture == null || texture.shift * size * px < MIN_SHIFT_PX) return null;
  const noise = texture.size * size;
  // down to about a device px, each half the last
  const most = Math.floor(Math.log2(noise * px)) + 1;
  const octaves = Math.max(1, Math.min(texture.octaves, most));
  return { size: noise, shift: texture.shift * size, octaves };
}

export const sameTexture = (a: InkTexture, b: InkTexture) =>
  a.size === b.size && a.shift === b.shift && a.octaves === b.octaves;

// neighbors with the same noise, which one filter moves
// as it would each alone; plain strokes are alone
// `members`: indices
export type InkRun = { noise: Noise | null; members: number[] };

export function inkRuns(strokes: Stroke[], px: number): InkRun[] {
  const runs: InkRun[] = [];
  strokes.forEach((s, i) => {
    const noise = noiseOf(s, px);
    const last = runs[runs.length - 1];
    if (noise != null && last?.noise != null && sameTexture(noise, last.noise)) {
      last.members.push(i);
    } else runs.push({ noise, members: [i] });
  });
  return runs;
}
