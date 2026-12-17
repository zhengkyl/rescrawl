import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { type Brush, brushOf, editBrush, lastBrush, removed } from "../brushes";
import { useApp } from "../context";
import { PRESSURE_CURVES, type PressureCurve, SIZE_CURVES, type SizeCurve } from "../curves";
import { type BrushKnobs, SPEED_PRESET, type SpeedKnobs, speedKnobs } from "../ink";
import { type BrushScaling, prefs } from "../prefs";
import { presetKnobs, PRESETS } from "../presets";
import { sameTexture, TEXTURES } from "../texture";
import { type BrushArt, BRUSH_ARTS, TOOL_ARTS } from "../toolArts";
import { BrushControls } from "./BrushControls";
import { BrushPad } from "./BrushPad";
import { Segmented, Slider, Switch } from "./Controls";
import { Dialog } from "./Drawer";
import { meetTray, Removed, SettingsTray } from "./SettingsTray";
import { Art } from "./ToolArt";
import "./brushSettings.css";

type NumberKeys<T> = { [K in keyof T]-?: T[K] extends number ? K : never }[keyof T];

type Knob<T> = { key: NumberKeys<T>; label: string; min: number; max: number; step: number };

const WIDTH_KNOBS: Knob<BrushKnobs>[] = [
  // shorter looks lumpy
  { key: "taper", label: "Taper (brush sizes)", min: 1, max: 3, step: 0.05 },
  { key: "pooling", label: "Pooling (brush sizes/s)", min: 0, max: 10, step: 0.5 },
];
const LINE_KNOBS: Knob<BrushKnobs>[] = [
  // how far samples trail the pen
  { key: "streamline", label: "Streamline", min: 0, max: 1, step: 0.05 },
  // how much input a step reads, along the line and
  // ahead in time; the library takes any px, but
  // works best from 4 to 8
  { key: "windowPx", label: "Window (screen px)", min: 4, max: 8, step: 0.5 },
  { key: "windowMs", label: "Window (ms)", min: 20, max: 1000, step: 10 },
  // a closer sample folds into the last one kept
  { key: "clearancePx", label: "Clearance (screen px)", min: 0.1, max: 6, step: 0.1 },
  // how far a skipped sample may lie off its segment
  { key: "tolerancePx", label: "Tolerance (screen px)", min: 0.05, max: 8, step: 0.05 },
];
const SPEED_KNOBS: Knob<SpeedKnobs>[] = [
  // the ranges keep min below max
  { key: "minSpeed", label: "Min speed (screen px/ms)", min: 0, max: 0.45, step: 0.01 },
  { key: "maxSpeed", label: "Max speed (screen px/ms)", min: 0.5, max: 4, step: 0.05 },
  { key: "speedWindowPx", label: "Speed window (screen px)", min: 0, max: 32, step: 1 },
];

function KnobSliders<T>({
  values,
  knobs,
  onChange,
}: {
  values: T;
  knobs: Knob<T>[];
  onChange: (next: T) => void;
}) {
  return (
    <>
      {knobs.map((k) => (
        <Slider
          key={k.key}
          label={k.label}
          min={k.min}
          max={k.max}
          step={k.step}
          // a number, as NumberKeys picks them
          value={values[k.key] as number}
          onInput={(v) => onChange({ ...values, [k.key]: v })}
        />
      ))}
    </>
  );
}

// each button draws its curve
function CurvePicker<K extends string>({
  label,
  curves,
  value,
  onPick,
}: {
  label: string;
  curves: Record<K, { label: string; at: (x: number) => number }>;
  value: K;
  onPick: (key: K) => void;
}) {
  const options = (Object.keys(curves) as K[]).map((key) => {
    const line = Array.from({ length: 21 }, (_, i) => {
      const x = i / 20;
      return `${2 + 16 * x} ${18 - 16 * curves[key].at(x)}`;
    });
    const icon = (
      <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
        <path
          d={`M${line.join("L")}`}
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </svg>
    );
    return { value: key, label: curves[key].label, icon };
  });
  return <Segmented label={label} options={options} value={value} onPick={onPick} />;
}

function TextureControls({
  texture,
  onChange,
}: {
  texture: BrushKnobs["texture"];
  onChange: (texture: BrushKnobs["texture"]) => void;
}) {
  const kinds = Object.entries(TEXTURES);
  const kind = kinds.find(([, t]) => texture != null && sameTexture(t.texture, texture));
  return (
    <section>
      <h2>
        Texture <span class="badge">Experimental</span>
      </h2>
      <Segmented
        ariaLabel="Texture"
        options={[
          { value: "none", label: "None" },
          ...kinds.map(([value, { label }]) => ({ value, label })),
        ]}
        // none of them once a slider moved
        value={texture == null ? "none" : kind?.[0]}
        onPick={(v) => onChange(v === "none" ? null : TEXTURES[v].texture)}
      />
      {texture != null && (
        <KnobSliders
          values={texture}
          knobs={[
            { key: "size", label: "Noise size (brush sizes)", min: 0.02, max: 8, step: 0.01 },
            { key: "shift", label: "Shift (brush sizes)", min: 0, max: 2, step: 0.01 },
            { key: "octaves", label: "Most octaves", min: 1, max: 8, step: 1 },
          ]}
          onChange={onChange}
        />
      )}
    </section>
  );
}

function NameField({ brush: { id, name } }: { brush: Brush }) {
  // not blank, once left for another brush too
  const fill = () => {
    const brush = brushOf(id);
    if (brush?.name.trim() === "") editBrush(id, { name: PRESETS[brush.preset].name });
  };
  useEffect(() => fill, []);
  return (
    <label class="field brush-name">
      <input
        type="text"
        value={name}
        aria-label="Brush name"
        spellcheck={false}
        onInput={(e) => editBrush(id, { name: e.currentTarget.value })}
        onBlur={fill}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
        }}
      />
    </label>
  );
}

// px, the tips as they stand in the tray
const TIP_HEIGHT = 48;

function ArtPicker({ brush: { id, art, color } }: { brush: Brush }) {
  return (
    <div class="arts">
      <Segmented<BrushArt>
        ariaLabel="Tool"
        options={BRUSH_ARTS.map((value) => ({
          value,
          label: TOOL_ARTS[value].label,
          icon: <Art art={value} color={color} height={TIP_HEIGHT} />,
        }))}
        value={art}
        onPick={(art) => editBrush(id, { art })}
      />
    </div>
  );
}

// its knobs change as they move, and the pad's ink, but
// no finished stroke
function BrushTab({ brush }: { brush: Brush }) {
  const { id, preset, knobs } = brush;
  const set = (patch: Partial<BrushKnobs>) => editBrush(id, { knobs: { ...knobs, ...patch } });
  return (
    <>
      <ArtPicker brush={brush} />
      <Switch
        label="Draw behind"
        title="New strokes go under the ones drawn without this"
        on={knobs.behind}
        onChange={(behind) => set({ behind })}
      />
      <section>
        <h2>Width</h2>
        <Slider
          label="Min size (%)"
          min={5}
          max={100}
          step={2.5}
          value={Math.round(knobs.minSize * 1000) / 10}
          onInput={(v) => set({ minSize: v / 100 })}
        />
        {/* at 100% there's nothing to vary */}
        {knobs.minSize < 1 && (
          <>
            <CurvePicker<SizeCurve>
              label="Pressure to size"
              curves={SIZE_CURVES}
              value={knobs.sizeCurve}
              onPick={(sizeCurve) => set({ sizeCurve })}
            />
            <KnobSliders values={knobs} knobs={WIDTH_KNOBS} onChange={set} />
          </>
        )}
      </section>
      <section>
        <h2>Line</h2>
        <KnobSliders values={knobs} knobs={LINE_KNOBS} onChange={set} />
      </section>
      <TextureControls texture={knobs.texture} onChange={(texture) => set({ texture })} />
      <button class="reset" onClick={() => set(presetKnobs(preset))}>
        Reset brush
      </button>
    </>
  );
}

const BRUSH_SCALINGS: { value: BrushScaling; label: string }[] = [
  { value: "canvas", label: "Canvas" },
  { value: "screen", label: "Screen" },
];

function GlobalTab() {
  const speed = speedKnobs.value;
  const set = (patch: Partial<SpeedKnobs>) => (speedKnobs.value = { ...speed, ...patch });
  return (
    <>
      <section>
        <h2>Pressure from speed</h2>
        <Switch
          label="Pen pressure"
          on={speed.penPressure}
          onChange={(penPressure) => set({ penPressure })}
        />
        <CurvePicker<PressureCurve>
          label="Speed to pressure"
          curves={PRESSURE_CURVES}
          value={speed.pressureCurve}
          onPick={(pressureCurve) => set({ pressureCurve })}
        />
        <KnobSliders values={speed} knobs={SPEED_KNOBS} onChange={set} />
        <button class="reset" onClick={() => set(SPEED_PRESET)}>
          Reset
        </button>
      </section>
      <section>
        <h2>Brush size scaling</h2>
        <Segmented
          ariaLabel="Brush size scaling"
          options={BRUSH_SCALINGS}
          value={prefs.value.brushScaling}
          onPick={(brushScaling) => (prefs.value = { ...prefs.value, brushScaling })}
        />
      </section>
    </>
  );
}

type Tab = "global" | "brush";

// the tray's tools, the settings of the brush held or of
// them all, and a pad to test them on
export function BrushSettings({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { tool, setTool } = useApp();
  const ref = useRef<HTMLDivElement>(null);
  const [picked, setPicked] = useState<Tab>("brush");
  const held = brushOf(tool);
  // without a brush there's only the global one
  const tab = held == null ? "global" : picked;
  useEffect(() => {
    if (open) setPicked("brush");
    else removed.value = null;
  }, [open]);
  const last = held ?? lastBrush();
  const shown = held == null || tab === "global" ? "global" : held.id;
  // a phone scrolls the pad too, the knobs are new
  useLayoutEffect(() => ref.current?.scrollTo(0, 0), [shown]);
  return (
    <Dialog
      id="brush-settings"
      title="Brush settings"
      top={
        <>
          <SettingsTray onPick={() => setPicked("brush")} onClose={onClose} />
          <Removed />
        </>
      }
      topHeight={meetTray}
      open={open}
      onClose={onClose}
    >
      <div class="brush-settings" ref={ref}>
        <div class="tabs">
          <Segmented<Tab>
            ariaLabel="Settings of"
            options={[
              { value: "global", label: "Global" },
              { value: "brush", label: "Brush", disabled: last == null },
            ]}
            value={tab}
            onPick={(next) => {
              setPicked(next);
              // picks up the last one held
              if (next === "brush" && held == null) setTool(last!.id);
            }}
          />
        </div>
        {held != null && tab === "brush" && <NameField key={`name ${held.id}`} brush={held} />}
        <BrushPad brush={last} onClose={onClose}>
          {held != null && (
            <div class="pad-ink">
              <BrushControls brush={held} />
            </div>
          )}
        </BrushPad>
        <div class="knobs" key={shown}>
          {held == null || tab === "global" ? <GlobalTab /> : <BrushTab brush={held} />}
        </div>
      </div>
    </Dialog>
  );
}
