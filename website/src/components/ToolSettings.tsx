import type { Tool } from "../context";
import { type OutlineKnobs, outlineDefaults, outlineKnobs } from "../ink";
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

// size and color are on the held tool's ink dot
export const hasSettings = (tool: Tool) => tool !== "eraser" && tool !== "hand";

// the fit knobs shape what the pen and brush draw
export function ToolSettings({ tool }: { tool: Tool }) {
  if (tool === "brush") {
    return (
      <>
        <section>
          <h2>Width</h2>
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
        </section>
        <Knobs />
      </>
    );
  }
  if (tool === "pen") return <Knobs />;
  if (tool === "select") {
    return (
      <>
        <p class="hint">Click or drag to select strokes. Drag inside the box to move them.</p>
        <Knobs />
      </>
    );
  }
  return null;
}
