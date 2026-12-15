import type { InkTexture, Stroke } from "../stroke";

// SVG filters that move ink by noise. It's fixed to the
// page and sized by the stroke, so laid ink keeps its
// texture, and exports can match it.

// what the editor offers, its sliders start there
export const TEXTURES: Record<string, { label: string; texture: InkTexture }> = {
  crayon: { label: "Crayon", texture: { size: 0.6, shift: 0.5, octaves: 5 } },
  fine: { label: "Fine", texture: { size: 0.25, shift: 0.16, octaves: 5 } },
  // large, smooth noise, so the whole line wavers
  wobble: { label: "Wobble", texture: { size: 3, shift: 0.3, octaves: 2 } },
};

export const SEED = 1;
// the noise channels that shift x and y
export const SHIFT_X = "R";
export const SHIFT_Y = "A";
// device px, a smaller shift draws plain ink
const MIN_SHIFT_PX = 0.5;

// octaves down to about a device px, each half
// the size of the last, `most` at the most
export const octavesAt = (size: number, most: number, px: number) =>
  Math.max(1, Math.min(most, Math.floor(Math.log2(size * px)) + 1));

// none, or too fine to show
// `px`: device px a drawing px
export const isPlain = ({ texture, size }: Stroke, px: number) =>
  texture == null || texture.shift * size * px < MIN_SHIFT_PX;

export const sameTexture = (a?: InkTexture, b?: InkTexture) =>
  a?.size === b?.size && a?.shift === b?.shift && a?.octaves === b?.octaves;

// strokes that can share a filter, which moves each as
// it would alone
export const sharesFilter = (a: Stroke, b: Stroke) =>
  a.size === b.size && sameTexture(a.texture, b.texture);

export function TextureFilter({
  texture,
  size,
  px,
}: {
  texture: InkTexture;
  size: number;
  px: number;
}) {
  const noise = texture.size * size;
  return (
    <>
      <feTurbulence
        type="fractalNoise"
        baseFrequency={1 / noise}
        numOctaves={octavesAt(noise, texture.octaves, px)}
        seed={SEED}
      />
      <feDisplacementMap
        in="SourceGraphic"
        scale={2 * texture.shift * size}
        xChannelSelector={SHIFT_X}
        yChannelSelector={SHIFT_Y}
      />
    </>
  );
}
