// .ts ending for test files
import { CURVE_DEFAULTS, OUTLINE_DEFAULTS } from "rescrawl";
import type { BrushKnobs } from "./ink.ts";
import { TEXTURES } from "./texture.ts";
import type { BrushArt } from "./toolArts.ts";

// keys are saved in files and trays
// `knobs`: is only differences from defaults
export const PRESETS = {
  pen: { name: "Pen", art: "pen", size: 8, maxSize: 64, knobs: { minSize: 1 } },
  brush: { name: "Brush", art: "brush", size: 32, maxSize: 64, knobs: { minSize: 0.25 } },
  fountain: {
    name: "Fountain",
    art: "fountain",
    size: 16,
    maxSize: 64,
    knobs: { minSize: 0.15, taper: 3, pooling: 10 },
  },
  crayon: {
    name: "Crayon",
    art: "crayon",
    size: 16,
    maxSize: 64,
    knobs: { minSize: 1, texture: TEXTURES.crayon.texture },
  },
} satisfies Record<
  string,
  { name: string; art: BrushArt; size: number; maxSize: number; knobs: Partial<BrushKnobs> }
>;
export type Preset = keyof typeof PRESETS;

const { zoom: _zoom, ...curveDefaults } = CURVE_DEFAULTS;
const DEFAULT_KNOBS: BrushKnobs = {
  ...curveDefaults,
  minSize: OUTLINE_DEFAULTS.minSize / OUTLINE_DEFAULTS.maxSize,
  sizeCurve: "linear",
  taper: OUTLINE_DEFAULTS.taper,
  pooling: OUTLINE_DEFAULTS.pooling,
  texture: null,
  behind: false,
};

export const presetKnobs = (preset: Preset): BrushKnobs => ({
  ...DEFAULT_KNOBS,
  ...PRESETS[preset].knobs,
});
