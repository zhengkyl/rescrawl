import { useLayoutEffect, useRef } from "preact/hooks";
import { PRESSURE_CURVES, type PressureCurve, SIZE_CURVES, type SizeCurve } from "../curves";
import {
  BRUSH_PRESETS,
  type BrushKnobs,
  brushKnobs,
  SPEED_PRESET,
  type SpeedKnobs,
  speedKnobs,
} from "../ink";
import type { Brush } from "../stroke";
import { BrushPad } from "./BrushPad";
import { Segmented, Slider, Switch } from "./Controls";
import { sameTexture, TEXTURES } from "./textures";
import "./brushEditor.css";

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

// each button draws its curve, the hint names the picked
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
  return (
    <Segmented
      label={label}
      options={options}
      value={value}
      onPick={onPick}
      hint={curves[value].label}
    />
  );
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

// the settings change the brush as they move, and the
// pad's ink, but no finished stroke
export function BrushEditor({
  tool,
  open,
  onClose,
}: {
  tool: Brush;
  open: boolean;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  // the press began on the backdrop, so a stroke or a
  // slider's drag can end there
  const outside = useRef(false);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  }, [open]);

  const brush = brushKnobs.value[tool];
  const speed = speedKnobs.value;
  const setBrush = (next: BrushKnobs) => {
    brushKnobs.value = { ...brushKnobs.value, [tool]: next };
  };
  const setSpeed = (next: SpeedKnobs) => (speedKnobs.value = next);
  const name = tool === "pen" ? "Pen" : "Brush";
  return (
    <dialog
      id="brush-editor"
      aria-label={`Edit ${name.toLowerCase()}`}
      ref={ref}
      onClose={onClose}
      onPointerDown={(e) => (outside.current = e.target === ref.current)}
      onClick={(e) => {
        if (outside.current && e.target === ref.current) onClose();
      }}
    >
      {open && (
        <div class="editor-content">
          <BrushPad tool={tool} onClose={onClose} />
          <div class="editor-settings">
            <section>
              <h2>{name}</h2>
              <p class="hint">Changes apply to new strokes.</p>
            </section>
            <section>
              <h2>Width</h2>
              <Slider
                label="Min size (%)"
                min={5}
                max={100}
                step={2.5}
                value={Math.round(brush.minSize * 1000) / 10}
                onInput={(v) => setBrush({ ...brush, minSize: v / 100 })}
              />
              {/* at 100% there's nothing to vary */}
              {brush.minSize < 1 && (
                <>
                  <CurvePicker<SizeCurve>
                    label="Pressure to size"
                    curves={SIZE_CURVES}
                    value={brush.sizeCurve}
                    onPick={(sizeCurve) => setBrush({ ...brush, sizeCurve })}
                  />
                  <KnobSliders values={brush} knobs={WIDTH_KNOBS} onChange={setBrush} />
                </>
              )}
            </section>
            <section>
              <h2>Line</h2>
              <KnobSliders values={brush} knobs={LINE_KNOBS} onChange={setBrush} />
            </section>
            <TextureControls
              texture={brush.texture}
              onChange={(texture) => setBrush({ ...brush, texture })}
            />
            <button class="reset" onClick={() => setBrush(BRUSH_PRESETS[tool])}>
              {`Reset ${name.toLowerCase()}`}
            </button>
            <section class="shared">
              <h2>Pressure from speed</h2>
              <p class="hint">
                Shared by every brush. For mouse and touch, and for a pen with pen pressure off.
              </p>
              <Switch
                label="Pen pressure"
                on={speed.penPressure}
                onChange={(penPressure) => setSpeed({ ...speed, penPressure })}
              />
              <CurvePicker<PressureCurve>
                label="Speed to pressure"
                curves={PRESSURE_CURVES}
                value={speed.pressureCurve}
                onPick={(pressureCurve) => setSpeed({ ...speed, pressureCurve })}
              />
              <KnobSliders values={speed} knobs={SPEED_KNOBS} onChange={setSpeed} />
              <button class="reset" onClick={() => setSpeed(SPEED_PRESET)}>
                Reset
              </button>
            </section>
          </div>
        </div>
      )}
    </dialog>
  );
}
