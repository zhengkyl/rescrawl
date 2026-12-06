import { OUTLINE_DEFAULTS } from "rescrawl";
import type { Tool } from "../context";
import { type OutlineKnobs, outlineKnobs } from "../ink";
import { BrushControls, eraser, SizeSlider } from "./Brushes";
import { Switch } from "./Controls";
import { type Knob, Knobs, KnobSliders, ResetKnobs } from "./Knobs";

const BRUSH_KNOBS: Knob<OutlineKnobs>[] = [
  { key: "thinnest", label: "Thinnest (of size)", min: 0.05, max: 1, step: 0.05 },
  { key: "thinSpeed", label: "Thin speed (screen px/ms)", min: 0.05, max: 4, step: 0.05 },
  { key: "widthLag", label: "Width lag (ms)", min: 2, max: 300, step: 1 },
];

export function ToolSettings({ tool }: { tool: Tool }) {
  if (tool === "brush") {
    return (
      <>
        <BrushControls brush="brush" />
        <Switch
          label="Pen pressure"
          on={outlineKnobs.value.pressure === "auto"}
          onChange={(on) => {
            outlineKnobs.value = { ...outlineKnobs.value, pressure: on ? "auto" : "speed" };
          }}
        />
        <KnobSliders values={outlineKnobs} knobs={BRUSH_KNOBS} />
        <ResetKnobs
          values={outlineKnobs}
          defaults={OUTLINE_DEFAULTS}
          keys={["pressure", ...BRUSH_KNOBS.map((k) => k.key)]}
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
