import type { Signal } from "@preact/signals";
import { useApp } from "../context";
import { prefs } from "../prefs";
import { savedSignal } from "../storage";
import { type Brush, BRUSH_DEFAULTS, type BrushSettings } from "../stroke";
import { Slider } from "./Controls";
import { Swatches } from "./Swatches";
import { clamp } from "../math";

const PREVIEW_MS = 600; // after the size stops changing
// each [ or ] press, as a factor
const SIZE_STEP = 1.2;

export const brushes = savedSignal("rescrawl-brushes-1", BRUSH_DEFAULTS);

const SIZE_RANGE: Record<Brush, { min: number; max: number; step: number }> = {
  pen: { min: 1, max: 20, step: 1 },
  brush: { min: 1, max: 60, step: 1 },
};

let previewTimer: number | undefined;
// the canvas shows the size while it changes
export function previewSize(sizePreview: Signal<Brush | null>, brush: Brush) {
  sizePreview.value = brush;
  clearTimeout(previewTimer);
  previewTimer = setTimeout(() => (sizePreview.value = null), PREVIEW_MS);
}

function setBrush(brush: Brush, patch: Partial<BrushSettings>) {
  brushes.value = { ...brushes.value, [brush]: { ...brushes.value[brush], ...patch } };
}

// the size on screen at this zoom
export function screenSize(brush: Brush, zoom: number): number {
  const { size } = brushes.value[brush];
  return prefs.value.brushScaling === "screen" ? size : size * zoom;
}

// a new stroke's size in drawing px, rounded for the
// saved file
export function strokeSize(brush: Brush, zoom: number): number {
  const { size } = brushes.peek()[brush];
  return prefs.peek().brushScaling === "screen" ? Number((size / zoom).toPrecision(3)) : size;
}

// to the next whole size up or down, within the
// brush's range
export function stepSize(brush: Brush, dir: 1 | -1) {
  const { min, max } = SIZE_RANGE[brush];
  const { size } = brushes.value[brush];
  const next =
    dir > 0
      ? Math.max(size + 1, Math.round(size * SIZE_STEP))
      : Math.min(size - 1, Math.round(size / SIZE_STEP));
  setBrush(brush, { size: clamp(next, min, max) });
}

export function BrushControls({ brush }: { brush: Brush }) {
  const { sizePreview } = useApp();
  const { size, color } = brushes.value[brush];
  return (
    <>
      <Slider
        label="Size"
        {...SIZE_RANGE[brush]}
        value={size}
        onInput={(v) => {
          setBrush(brush, { size: v });
          previewSize(sizePreview, brush);
        }}
      />
      <Swatches label="Color" value={color} onPick={(c) => setBrush(brush, { color: c })} />
    </>
  );
}
