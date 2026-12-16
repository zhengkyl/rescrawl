import type { Signal } from "@preact/signals";
import { type Brush, editBrush, MIN_SIZE } from "../brushes";
import { useApp } from "../context";
import { useNarrow } from "../hooks/useNarrow";
import { PRESETS } from "../presets";
import { Swatches } from "./Swatches";
import "./brushControls.css";

const PREVIEW_MS = 600; // after the size stops changing

let previewTimer: number | undefined;
// the canvas shows the size while it changes
export function previewSize(sizePreview: Signal<number | null>, id: number) {
  sizePreview.value = id;
  clearTimeout(previewTimer);
  previewTimer = setTimeout(() => (sizePreview.value = null), PREVIEW_MS);
}

// the thumb's, less its rim
const DOT_MAX = 26;

// A brush's size and color in a bar, over the tray and in
// the settings' pad. The slider's thumb shows both.
export function BrushControls({ brush: { id, preset, size, color } }: { brush: Brush }) {
  const { sizePreview } = useApp();
  const narrow = useNarrow();
  return (
    <div class="ink-bar" role="group" aria-label="Size and color">
      <label class="size">
        <input
          type="range"
          aria-label="Size"
          min={MIN_SIZE}
          max={PRESETS[preset].maxSize}
          value={size}
          style={{ "--dot": `${Math.min(size, DOT_MAX)}px`, "--color": color }}
          onInput={(e) => {
            editBrush(id, { size: +e.currentTarget.value });
            previewSize(sizePreview, id);
          }}
        />
        <output>{size}</output>
      </label>
      <Swatches
        label="Color"
        value={color}
        recents={narrow ? 1 : undefined}
        onPick={(c) => editBrush(id, { color: c })}
      />
    </div>
  );
}
