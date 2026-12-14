import type { Signal } from "@preact/signals";
import { useApp } from "../context";
import { prefs } from "../prefs";
import { savedSignal } from "../storage";
import { type Brush, BRUSH_DEFAULTS, type BrushSettings } from "../stroke";
import { Slider } from "./Controls";
import { Swatches } from "./Swatches";

const PREVIEW_MS = 600; // after the size stops changing
// each [ or ] press, as a factor
const SIZE_STEP = 1.2;

export const brushes = savedSignal("rescrawl-brushes-1", BRUSH_DEFAULTS);
// screen px, at any zoom
export const eraser = savedSignal("rescrawl-eraser-1", { size: 20 });

export const SIZE_RANGE: Record<Brush | "eraser", { min: number; max: number; step: number }> = {
  pen: { min: 1, max: 20, step: 1 },
  brush: { min: 1, max: 60, step: 1 },
  eraser: { min: 4, max: 100, step: 1 },
};

let previewTimer: number | undefined;
// the canvas shows the size while it changes
export function previewSize(sizePreview: Signal<Brush | "eraser" | null>, tool: Brush | "eraser") {
  sizePreview.value = tool;
  clearTimeout(previewTimer);
  previewTimer = setTimeout(() => (sizePreview.value = null), PREVIEW_MS);
}

export function sizeOf(tool: Brush | "eraser"): number {
  return tool === "eraser" ? eraser.value.size : brushes.value[tool].size;
}

export function setSizeOf(tool: Brush | "eraser", size: number) {
  if (tool === "eraser") eraser.value = { size };
  else brushes.value = { ...brushes.value, [tool]: { ...brushes.value[tool], size } };
}

// the size on screen at this zoom
// the eraser's size is always screen px
export function screenSize(tool: Brush | "eraser", zoom: number): number {
  const size = sizeOf(tool);
  return tool === "eraser" || prefs.value.brushScaling === "screen" ? size : size * zoom;
}

// a new stroke's size in drawing px, rounded for the
// saved file
export function strokeSize(brush: Brush, zoom: number): number {
  const { size } = brushes.peek()[brush];
  return prefs.peek().brushScaling === "screen" ? Number((size / zoom).toPrecision(3)) : size;
}

// the next whole size up or down, within the tool's range
export function stepSize(tool: Brush | "eraser", size: number, dir: 1 | -1): number {
  const { min, max } = SIZE_RANGE[tool];
  const next =
    dir > 0
      ? Math.max(size + 1, Math.round(size * SIZE_STEP))
      : Math.min(size - 1, Math.round(size / SIZE_STEP));
  return Math.max(min, Math.min(max, next));
}

export function SizeSlider({
  tool,
  value,
  onInput,
}: {
  tool: Brush | "eraser";
  value: number;
  onInput: (size: number) => void;
}) {
  const { sizePreview } = useApp();
  function setSize(v: number) {
    onInput(v);
    previewSize(sizePreview, tool);
  }
  return <Slider label="Size" {...SIZE_RANGE[tool]} value={value} onInput={setSize} />;
}

export function BrushControls({ brush }: { brush: Brush }) {
  const { size, color } = brushes.value[brush];
  function set(patch: Partial<BrushSettings>) {
    const all = brushes.value;
    brushes.value = { ...all, [brush]: { ...all[brush], ...patch } };
  }
  return (
    <>
      <SizeSlider tool={brush} value={size} onInput={(v) => set({ size: v })} />
      <Swatches label="Color" value={color} onPick={(c) => set({ color: c })} />
    </>
  );
}
