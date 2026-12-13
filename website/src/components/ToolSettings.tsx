import type { Tool } from "../context";
import { type OutlineKnobs, outlineDefaults, outlineKnobs } from "../ink";
import { BrushControls, eraser, SizeSlider } from "./Brushes";
import { Switch } from "./Controls";
import { type Knob, Knobs, KnobSliders, ResetKnobs } from "./Knobs";

const BRUSH_KNOBS: Knob<OutlineKnobs>[] = [
  { key: "thinning", label: "Thinning", min: 0, max: 0.95, step: 0.05 },
  // the ranges keep min below max
  { key: "minSpeed", label: "Min speed (screen px/ms)", min: 0, max: 0.45, step: 0.01 },
  { key: "maxSpeed", label: "Max speed (screen px/ms)", min: 0.5, max: 4, step: 0.05 },
  { key: "speedWindowPx", label: "Speed window (screen px)", min: 0, max: 32, step: 1 },
  { key: "spread", label: "Spread (brush sizes)", min: 0, max: 3, step: 0.05 },
  { key: "pooling", label: "Pooling", min: 0, max: 1, step: 0.01 },
];

export function ToolSettings({ tool }: { tool: Tool }) {
  if (tool === "brush") {
    return (
      <>
        <BrushControls brush="brush" />
        <Switch
          label="Pen pressure"
          on={outlineKnobs.value.penPressure}
          onChange={(on) => {
            outlineKnobs.value = { ...outlineKnobs.value, penPressure: on };
          }}
        />
        <KnobSliders values={outlineKnobs} knobs={BRUSH_KNOBS} />
        <ResetKnobs
          values={outlineKnobs}
          defaults={outlineDefaults}
          keys={["penPressure", ...BRUSH_KNOBS.map((k) => k.key)]}
        />
      </>
    );
  }
  if (tool === "pen") return <BrushControls brush="pen" />;
  if (tool === "eraser") {
    return (
      <>
        <p class="hint">Drag over strokes to erase them.</p>
        <SizeSlider
          tool="eraser"
          value={eraser.value.size}
          onInput={(size) => (eraser.value = { size })}
        />
      </>
    );
  }
  return (
    <>
      <p class="hint">Click or drag to select strokes. Drag inside the box to move them.</p>
      <Knobs />
    </>
  );
}
