import { type Tool, useApp } from "../context";
import { INK_DEFAULTS, type InkOptions } from "../ink";
import { REPLAY_DEFAULTS } from "../stroke";
import { BrushControls } from "./Brushes";
import { Slider, Switch } from "./Controls";
import { type Knob, Knobs } from "./Knobs";

const BRUSH_KNOBS: Knob[] = [
  { key: "thinnest", label: "Thinnest (of size)", min: 0.05, max: 1, step: 0.05 },
  { key: "thinSpeed", label: "Thin speed (screen px/ms)", min: 0.05, max: 4, step: 0.05 },
  { key: "widthLag", label: "Width lag (ms)", min: 2, max: 300, step: 1 },
];

function resetInk(o: InkOptions, keys: (keyof InkOptions)[]): InkOptions {
  return { ...o, ...Object.fromEntries(keys.map((k) => [k, INK_DEFAULTS[k]])) };
}

export function ToolSettings({ tool }: { tool: Tool }) {
  const { inkOptions, setInkOptions, replay } = useApp();
  if (tool === "brush") {
    return (
      <>
        <BrushControls style="brush" />
        <Switch
          label="Pen pressure, where a stylus recorded it"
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
          onClick={() =>
            setInkOptions((o) => resetInk(o, ["pressure", ...BRUSH_KNOBS.map((k) => k.key)]))
          }
        >
          Reset
        </button>
      </>
    );
  }
  if (tool === "replay") {
    return (
      <>
        <Slider
          label="Max pause between strokes (s)"
          min={0}
          max={10}
          step={0.1}
          decimals={1}
          value={replay.value.maxPause / 1000}
          onInput={(v) => (replay.value = { ...replay.value, maxPause: Math.round(v * 1000) })}
        />
        <button onClick={() => (replay.value = { ...REPLAY_DEFAULTS })}>Reset</button>
      </>
    );
  }
  if (tool === "pen") return <BrushControls style="pen" />;
  if (tool === "eraser") {
    return (
      <p class="hint">
        Drag over strokes to erase them. Erased strokes fade until you release, and Escape cancels.
        A stylus eraser end also erases with the other tools.
      </p>
    );
  }
  return (
    <>
      <p class="hint">Click or drag to select strokes; Shift adds to the selection.</p>
      <Knobs />
    </>
  );
}
