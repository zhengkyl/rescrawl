import { useRef } from "preact/hooks";
import { useApp } from "../context";
import { savedSignal } from "../storage";
import { type Brush, BRUSH_DEFAULTS, type BrushSettings } from "../stroke";
import { Slider } from "./Controls";
import { Swatches } from "./Swatches";

const PREVIEW_MS = 600; // after the slider stops

export const brushes = savedSignal("rescrawl-brushes-1", BRUSH_DEFAULTS);

export const SIZE_RANGE: Record<Brush, { min: number; max: number; step: number }> = {
  pen: { min: 0.5, max: 20, step: 0.5 },
  brush: { min: 1, max: 60, step: 1 },
};

export function BrushControls({ brush }: { brush: Brush }) {
  const { sizePreview } = useApp();
  const { size, color } = brushes.value[brush];
  function set(patch: Partial<BrushSettings>) {
    const all = brushes.value;
    brushes.value = { ...all, [brush]: { ...all[brush], ...patch } };
  }
  const previewTimer = useRef<number | undefined>(undefined);
  function setSize(v: number) {
    set({ size: v });
    sizePreview.value = brush;
    clearTimeout(previewTimer.current);
    previewTimer.current = setTimeout(() => (sizePreview.value = null), PREVIEW_MS);
  }
  return (
    <>
      <Slider label="Size" {...SIZE_RANGE[brush]} value={size} onInput={setSize} />
      <Swatches label="Color" value={color} onPick={(c) => set({ color: c })} />
    </>
  );
}
