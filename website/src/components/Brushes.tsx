import { useRef } from "preact/hooks";
import { useApp } from "../context";
import { savedSignal } from "../storage";
import { type Brush, BRUSH_DEFAULTS, type BrushSettings } from "../stroke";
import { Slider } from "./Controls";
import { Swatches } from "./Swatches";

const PREVIEW_MS = 600; // after the slider stops

export const brushes = savedSignal("rescrawl-brushes-1", BRUSH_DEFAULTS);
// screen px, at any zoom
export const eraser = savedSignal("rescrawl-eraser-1", { size: 20 });

export const SIZE_RANGE: Record<Brush | "eraser", { min: number; max: number; step: number }> = {
  pen: { min: 1, max: 20, step: 1 },
  brush: { min: 1, max: 60, step: 1 },
  eraser: { min: 4, max: 100, step: 1 },
};

// the canvas shows the size while it changes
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
  const previewTimer = useRef<number | undefined>(undefined);
  function setSize(v: number) {
    onInput(v);
    sizePreview.value = tool;
    clearTimeout(previewTimer.current);
    previewTimer.current = setTimeout(() => (sizePreview.value = null), PREVIEW_MS);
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
