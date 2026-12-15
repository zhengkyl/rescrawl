import { signal } from "@preact/signals";
import type { ComponentChildren } from "preact";
import { savedSignal } from "../storage";

// a prototype: SVG filters over all ink on the canvas,
// each with its own knobs, sized in brush sizes, so
// each stroke's texture follows its width

export type TextureKind =
  | "none"
  | "crayon"
  | "crayonFine"
  | "wobble"
  | "chalk"
  | "sketch"
  | "wetRough"
  | "wetCrayon"
  | "bleed"
  | "marker"
  | "gloss";

export type TextureValues = Record<string, number>;

// values by texture, as the sliders left them
export const inkTexture = savedSignal("rescrawl-texture-4", {
  kind: "none" as TextureKind,
  values: {} as Partial<Record<TextureKind, TextureValues>>,
});

// device px a drawing px, to the nearest power of 2,
// so zooming re-renders ink once a doubling
export const inkPx = signal(1);

export type TextureKnob = {
  key: string;
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
};

// a stroke at the current zoom
// `size`: the stroke's size, drawing px
// `px`: device px a drawing px
export type TextureAt = { size: number; px: number };

// `filter`: primitives over the stroke's ink, null
// where the texture doesn't show at this zoom
// `pad`: how far the filter moves ink out, drawing px
// `shared`: strokes of one size may share a filter;
// the noise is fixed to the page, so shifting them
// together moves each as it would alone
// `displaced`: the noise channels that move the ink,
// where exports draw the texture
// `opacity`: each stroke's ink, under the filter
export type Texture = {
  kind: TextureKind;
  group: string;
  label: string;
  note: string;
  knobs: TextureKnob[];
  filter: (v: TextureValues, at: TextureAt) => ComponentChildren | null;
  pad?: (v: TextureValues, at: TextureAt) => number;
  shared?: boolean;
  displaced?: { x: Channel; y: Channel };
  opacity?: (v: TextureValues) => number;
};

// fixed, so laid ink keeps its texture
export const SEED = 1;
// device px; a smaller shift draws plain ink
export const MIN_SHIFT_PX = 0.5;

// octaves down to about a device px, each half
// the size of the last, `most` at the most
export const octavesAt = (size: number, most: number, px: number) =>
  Math.max(1, Math.min(most, Math.floor(Math.log2(size * px)) + 1));

export type Channel = "R" | "G" | "B" | "A";

// ink moved by noise along its channels `x` and `y`,
// up to `shift`, with noise of `size`, both in brush
// sizes, and `octaves` at the most
export type Displacement = {
  size: number;
  shift: number;
  octaves: number;
  x: Channel;
  y: Channel;
};

// noise shifting the edges of `input` by up to the
// stroke's shift, along the noise's channels `x` and `y`
function edges(v: TextureValues, at: TextureAt, input: string, x: Channel, y: Channel) {
  const shift = v.shift * at.size;
  if (shift * at.px < MIN_SHIFT_PX) return null;
  const size = v.size * at.size;
  return (
    <>
      <feTurbulence
        type="fractalNoise"
        baseFrequency={1 / size}
        numOctaves={octavesAt(size, v.octaves, at.px)}
        seed={SEED}
      />
      <feDisplacementMap in={input} scale={2 * shift} xChannelSelector={x} yChannelSelector={y} />
    </>
  );
}

const edgeKnobs = (size: number, shift: number, octaves: number): TextureKnob[] => [
  { key: "size", label: "Noise size (brush sizes)", min: 0.02, max: 8, step: 0.01, value: size },
  { key: "shift", label: "Shift (brush sizes)", min: 0, max: 2, step: 0.01, value: shift },
  { key: "octaves", label: "Most octaves", min: 1, max: 8, step: 1, value: octaves },
];
const wetKnobs = (edge: number): TextureKnob[] => [
  { key: "edge", label: "Edge (brush sizes)", min: 0.05, max: 4, step: 0.05, value: edge },
  { key: "lightness", label: "Lightness", min: 0, max: 1, step: 0.05, value: 0.5 },
];

// ink × (1 − lightness × inside), the inside as white
// from a blur, then a steeper alpha
const wet = (v: TextureValues, at: TextureAt) => (
  <>
    <feGaussianBlur in="SourceAlpha" stdDeviation={(v.edge * at.size) / 2} />
    <feColorMatrix values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 2 -1" />
    <feComposite in="SourceGraphic" operator="arithmetic" k1={-v.lightness} k2={1} result="wet" />
  </>
);

const pad = (v: TextureValues, at: TextureAt) => v.shift * at.size;

// noise of `v.size` brush sizes, as "noise"
const noise = (v: TextureValues, at: TextureAt, type = "fractalNoise") => {
  const size = v.size * at.size;
  return (
    <feTurbulence
      type={type}
      baseFrequency={1 / size}
      numOctaves={octavesAt(size, v.octaves, at.px)}
      seed={SEED}
      result="noise"
    />
  );
};

// gaps where the noise's G is low, about `coverage`
// of the ink kept; fractal noise spreads about
// 0.12 around 0.5, close to a bell curve
function chalk(v: TextureValues, at: TextureAt) {
  const cut = 0.5 - 0.07 * Math.log(v.coverage / (1 - v.coverage));
  const shift = v.shift * at.size;
  return (
    <>
      {noise(v, at)}
      <feColorMatrix
        in="noise"
        values={`0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 ${v.hardness} 0 0 ${0.5 - v.hardness * cut}`}
        result="grain"
      />
      <feComposite in="SourceGraphic" in2="grain" operator="in" result="dry" />
      {shift * at.px >= MIN_SHIFT_PX && (
        <feDisplacementMap
          in="dry"
          in2="noise"
          scale={2 * shift}
          xChannelSelector="R"
          yChannelSelector="A"
        />
      )}
    </>
  );
}

// two copies at `opacity`, moved by two pairs of the
// noise's channels, multiplied where they cross
function sketch(v: TextureValues, at: TextureAt) {
  const shift = v.shift * at.size;
  if (shift * at.px < MIN_SHIFT_PX) return null;
  return (
    <>
      {noise(v, at)}
      <feComponentTransfer in="SourceGraphic" result="pass">
        <feFuncA type="linear" slope={v.opacity} />
      </feComponentTransfer>
      <feDisplacementMap
        in="pass"
        in2="noise"
        scale={2 * shift}
        xChannelSelector="R"
        yChannelSelector="G"
        result="first"
      />
      <feDisplacementMap
        in="pass"
        in2="noise"
        scale={2 * shift}
        xChannelSelector="B"
        yChannelSelector="A"
        result="second"
      />
      <feBlend in="first" in2="second" mode="multiply" />
    </>
  );
}

// ink blurred out by `spread`, kept along the creases
// of turbulence noise, under the stroke
function bleed(v: TextureValues, at: TextureAt) {
  // alpha falls from 1 to 0 over this much noise
  const soft = 0.1;
  return (
    <>
      <feGaussianBlur in="SourceGraphic" stdDeviation={(v.spread * at.size) / 2} result="spread" />
      {noise(v, at, "turbulence")}
      <feColorMatrix
        in="noise"
        values={`0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  ${-1 / soft} 0 0 0 ${v.fibers / soft}`}
        result="fibers"
      />
      <feComposite in="spread" in2="fibers" operator="in" result="fringe" />
      <feComponentTransfer in="fringe" result="fringe">
        <feFuncA type="linear" slope={v.strength} />
      </feComponentTransfer>
      <feMerge>
        <feMergeNode in="fringe" />
        <feMergeNode in="SourceGraphic" />
      </feMerge>
    </>
  );
}

// a white highlight from light on the ink as a height
// map: its alpha blurred by `roundness`, plus bumps
// from noise of `size`
function gloss(v: TextureValues, at: TextureAt) {
  const blur = (v.roundness * at.size) / 2;
  // Chrome takes the height's slope across device
  // px, so a blur over more of them reads flatter
  const scale = v.height * Math.max(1, blur * at.px);
  return (
    <>
      <feGaussianBlur in="SourceAlpha" stdDeviation={blur} result="height" />
      {v.bumps > 0 && (
        <>
          {noise(v, at)}
          <feComposite
            in="height"
            in2="noise"
            operator="arithmetic"
            k2={1}
            k3={v.bumps}
            result="height"
          />
        </>
      )}
      <feSpecularLighting
        in="height"
        surfaceScale={scale}
        specularConstant={v.shine}
        specularExponent={20}
        lighting-color="white"
        result="light"
      >
        <feDistantLight azimuth={v.light} elevation={45} />
      </feSpecularLighting>
      <feComposite in="light" in2="SourceAlpha" operator="in" result="lit" />
      <feComposite in="SourceGraphic" in2="lit" operator="arithmetic" k2={1} k3={1} />
    </>
  );
}

// defaults from a size 8 brush, where they were tuned
export const TEXTURES: Texture[] = [
  {
    kind: "crayon",
    group: "Crayon",
    label: "Crayon",
    note: "The Stack Overflow crayon, shifting x by the noise's red and y by its alpha.",
    knobs: edgeKnobs(0.6, 0.5, 5),
    filter: (v, at) => edges(v, at, "SourceGraphic", "R", "A"),
    pad,
    shared: true,
    displaced: { x: "R", y: "A" },
  },
  {
    kind: "crayonFine",
    group: "Crayon",
    label: "Fine",
    note: "Crayon with smaller noise and a smaller shift.",
    knobs: edgeKnobs(0.25, 0.16, 5),
    filter: (v, at) => edges(v, at, "SourceGraphic", "R", "A"),
    pad,
    shared: true,
    displaced: { x: "R", y: "A" },
  },
  {
    kind: "wobble",
    group: "Crayon",
    label: "Wobble",
    note: "Crayon with large, smooth noise, so the whole line wavers as from an unsteady hand.",
    knobs: edgeKnobs(3, 0.3, 2),
    filter: (v, at) => edges(v, at, "SourceGraphic", "R", "A"),
    pad,
    shared: true,
    displaced: { x: "R", y: "A" },
  },
  {
    kind: "chalk",
    group: "Dry",
    label: "Chalk",
    note: "Noise cuts gaps into the ink, as on rough paper, then moves its edges like Crayon. Coverage is the share of ink kept, Hardness how sharp the gaps are.",
    knobs: [
      ...edgeKnobs(0.2, 0.12, 2),
      { key: "coverage", label: "Coverage", min: 0.1, max: 0.95, step: 0.05, value: 0.85 },
      { key: "hardness", label: "Hardness", min: 1, max: 40, step: 1, value: 10 },
    ],
    filter: chalk,
    pad,
    shared: true,
  },
  {
    kind: "sketch",
    group: "Dry",
    label: "Sketch",
    note: "Two lighter copies of the ink, moved apart by noise and multiplied, like a line gone over twice. Where they cross, colors darken.",
    knobs: [
      ...edgeKnobs(1.5, 0.25, 3),
      { key: "opacity", label: "Opacity of each", min: 0.3, max: 1, step: 0.05, value: 0.7 },
    ],
    filter: sketch,
    pad,
    shared: true,
  },
  {
    kind: "wetRough",
    group: "Wet",
    label: "Rough",
    note: "A blur lightens the stroke's inside, then one octave of coarse noise wobbles its edges.",
    knobs: [...wetKnobs(0.75), ...edgeKnobs(0.5, 0.25, 1)],
    filter: (v, at) => (
      <>
        {wet(v, at)}
        {edges(v, at, "wet", "R", "G")}
      </>
    ),
    pad,
  },
  {
    kind: "wetCrayon",
    group: "Wet",
    label: "Crayon",
    note: "A blur lightens the stroke's inside, then crayon edges, at the first Fine's settings.",
    knobs: [...wetKnobs(0.75), ...edgeKnobs(0.38, 0.25, 4)],
    filter: (v, at) => (
      <>
        {wet(v, at)}
        {edges(v, at, "wet", "R", "A")}
      </>
    ),
    pad,
  },
  {
    kind: "bleed",
    group: "Wet",
    label: "Bleed",
    note: "Ink soaks out along paper fibers: a blur of the ink, kept along the creases of turbulence noise. Fibers sets how much of the noise counts as a crease.",
    knobs: [
      { key: "spread", label: "Spread (brush sizes)", min: 0.05, max: 2, step: 0.05, value: 0.8 },
      { key: "size", label: "Fiber size (brush sizes)", min: 0.05, max: 8, step: 0.01, value: 1.5 },
      { key: "octaves", label: "Most octaves", min: 1, max: 8, step: 1, value: 3 },
      { key: "fibers", label: "Fibers", min: 0, max: 0.6, step: 0.01, value: 0.2 },
      { key: "strength", label: "Strength", min: 0.5, max: 4, step: 0.1, value: 2.5 },
    ],
    filter: bleed,
    pad: (v, at) => 1.5 * v.spread * at.size,
    shared: true,
  },
  {
    kind: "marker",
    group: "Paint",
    label: "Marker",
    note: "Translucent ink, darker where strokes cross. Raising Shift adds Crayon's edges.",
    knobs: [
      { key: "opacity", label: "Opacity", min: 0.1, max: 1, step: 0.05, value: 0.6 },
      ...edgeKnobs(0.25, 0, 4),
    ],
    filter: (v, at) => edges(v, at, "SourceGraphic", "R", "A"),
    pad,
    shared: true,
    opacity: (v) => v.opacity,
  },
  {
    kind: "gloss",
    group: "Paint",
    label: "Gloss",
    note: "Light on the ink as if raised, like gel pen or wet paint. Roundness blurs the edges into a slope, Bumps adds noise to the surface.",
    knobs: [
      {
        key: "roundness",
        label: "Roundness (brush sizes)",
        min: 0.05,
        max: 2,
        step: 0.05,
        value: 0.4,
      },
      { key: "height", label: "Height", min: 0.5, max: 10, step: 0.5, value: 3 },
      { key: "shine", label: "Shine", min: 0, max: 3, step: 0.05, value: 1 },
      { key: "light", label: "Light angle (degrees)", min: 0, max: 360, step: 5, value: 225 },
      { key: "bumps", label: "Bumps", min: 0, max: 1, step: 0.05, value: 0 },
      { key: "size", label: "Bump size (brush sizes)", min: 0.05, max: 4, step: 0.01, value: 0.3 },
      { key: "octaves", label: "Most octaves", min: 1, max: 8, step: 1, value: 3 },
    ],
    filter: gloss,
    pad: (v, at) => v.roundness * at.size,
  },
];

// the saved values, else the defaults
export function textureValues(texture: Texture): TextureValues {
  const saved = inkTexture.value.values[texture.kind];
  return Object.fromEntries(texture.knobs.map((k) => [k.key, saved?.[k.key] ?? k.value]));
}

// the texture as exports draw it, null for plain ink
export function exportedTexture(): Displacement | null {
  const texture = TEXTURES.find((t) => t.kind === inkTexture.value.kind);
  if (texture?.displaced == null) return null;
  const { size, shift, octaves } = textureValues(texture);
  return { size, shift, octaves, ...texture.displaced };
}
