import { type Tool, useApp } from "../context";
import { INK_DEFAULTS } from "../ink";
import { BrushControls } from "./Brushes";
import { Slider, Switch } from "./Controls";
import { type Knob, Knobs } from "./Knobs";

const BRUSH_KNOBS: Knob[] = [
  { key: "thinnest", label: "Thinnest (of size)", min: 0.05, max: 1, step: 0.05 },
  { key: "thinSpeed", label: "Thin speed (screen px/ms)", min: 0.05, max: 4, step: 0.05 },
  { key: "widthLag", label: "Width lag (ms)", min: 2, max: 300, step: 1 },
];

export function ToolSettings({ tool }: { tool: Tool }) {
  const { inkOptions, setInkOptions } = useApp();
  if (tool === "brush") {
    return (
      <>
        <BrushControls brush="brush" />
        <Switch
          label="Pen pressure"
          on={inkOptions.pressure === "auto"}
          onChange={(on) => setInkOptions((o) => ({ ...o, pressure: on ? "auto" : "speed" }))}
        />
        {BRUSH_KNOBS.map((k) => (
          <Slider
            key={k.key}
            label={k.label}
            min={k.min}
            max={k.max}
            step={k.step}
            value={inkOptions[k.key]}
            onInput={(v) => setInkOptions((o) => ({ ...o, [k.key]: v }))}
          />
        ))}
        <button
          class="reset"
          onClick={() =>
            setInkOptions((o) => ({
              ...o,
              pressure: INK_DEFAULTS.pressure,
              ...Object.fromEntries(BRUSH_KNOBS.map((k) => [k.key, INK_DEFAULTS[k.key]])),
            }))
          }
        >
          Reset
        </button>
      </>
    );
  }
  if (tool === "pen") return <BrushControls brush="pen" />;
  if (tool === "eraser") {
    return <p class="hint">Drag over strokes to erase them.</p>;
  }
  return (
    <>
      <p class="hint">Click or drag to select strokes; Shift adds to the selection.</p>
      <Knobs />
    </>
  );
}
