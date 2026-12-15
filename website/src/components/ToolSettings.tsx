import type { Tool } from "../context";
import { PRESSURE_CURVES, type PressureCurve, SIZE_CURVES, type SizeCurve } from "../curves";
import { type OutlineKnobs, outlineDefaults, outlineKnobs } from "../ink";
import { Segmented, Slider, Switch } from "./Controls";
import { type Knob, Knobs, KnobSliders, ResetKnobs } from "./Knobs";
import { inkTexture, TEXTURES, type TextureKind, textureValues } from "./textures";

const WIDTH_KNOBS: Knob<OutlineKnobs>[] = [
  // shorter looks lumpy
  { key: "taper", label: "Taper (brush sizes)", min: 1, max: 3, step: 0.05 },
  { key: "pooling", label: "Pooling (brush sizes/s)", min: 0, max: 10, step: 0.5 },
];

const SPEED_KNOBS: Knob<OutlineKnobs>[] = [
  // the ranges keep min below max
  { key: "minSpeed", label: "Min speed (screen px/ms)", min: 0, max: 0.45, step: 0.01 },
  { key: "maxSpeed", label: "Max speed (screen px/ms)", min: 0.5, max: 4, step: 0.05 },
  { key: "speedWindowPx", label: "Speed window (screen px)", min: 0, max: 32, step: 1 },
];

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

const TEXTURE_GROUPS = [...new Set(TEXTURES.map((t) => t.group))];

function Texture() {
  const { kind, values } = inkTexture.value;
  const texture = TEXTURES.find((t) => t.kind === kind);
  const pick = (v: TextureKind) => (inkTexture.value = { ...inkTexture.value, kind: v });
  const set = (next: Record<string, number>) =>
    (inkTexture.value = { kind, values: { ...values, [kind]: next } });
  const current = texture != null ? textureValues(texture) : {};
  return (
    <section>
      <h2>Texture</h2>
      <p class="hint">
        A prototype. It applies to all ink on the canvas. Sizes are in brush sizes, so each stroke's
        texture follows its width. Zooming out drops octaves finer than a pixel, and strokes whose
        shift falls under half a pixel draw plain.
      </p>
      {TEXTURE_GROUPS.map((group, i) => {
        const options = TEXTURES.filter((t) => t.group === group).map((t) => ({
          value: t.kind,
          label: t.label,
        }));
        if (i === 0) options.unshift({ value: "none", label: "None" });
        return (
          <Segmented
            key={group}
            label={group}
            options={options}
            value={options.some((o) => o.value === kind) ? kind : undefined}
            onPick={pick}
          />
        );
      })}
      {texture != null && (
        <>
          <p class="hint">
            {texture.note}{" "}
            {texture.displaced != null ? "Exports draw it too." : "Exports draw plain ink."}
          </p>
          {texture.knobs.map((k) => (
            <Slider
              key={k.key}
              label={k.label}
              min={k.min}
              max={k.max}
              step={k.step}
              value={current[k.key]}
              onInput={(v) => set({ ...current, [k.key]: v })}
            />
          ))}
          <button class="reset" onClick={() => set({})}>
            Reset
          </button>
        </>
      )}
    </section>
  );
}

// size and color are on the held tool's ink dot
export const hasSettings = (tool: Tool) => tool !== "eraser" && tool !== "hand";

// the fit knobs shape what the pen and brush draw
export function ToolSettings({ tool }: { tool: Tool }) {
  if (tool === "brush") {
    return (
      <>
        <Texture />
        <section>
          <h2>Width</h2>
          <Slider
            label="Min size (%)"
            min={5}
            max={100}
            step={2.5}
            value={Math.round(outlineKnobs.value.minSize * 1000) / 10}
            onInput={(v) => {
              outlineKnobs.value = { ...outlineKnobs.value, minSize: v / 100 };
            }}
          />
          <CurvePicker<SizeCurve>
            label="Pressure to size"
            curves={SIZE_CURVES}
            value={outlineKnobs.value.sizeCurve}
            onPick={(sizeCurve) => {
              outlineKnobs.value = { ...outlineKnobs.value, sizeCurve };
            }}
          />
          <KnobSliders values={outlineKnobs} knobs={WIDTH_KNOBS} />
          <ResetKnobs
            values={outlineKnobs}
            defaults={outlineDefaults}
            keys={["minSize", "sizeCurve", ...WIDTH_KNOBS.map((k) => k.key)]}
          />
        </section>
        <section>
          <h2>Pressure from speed</h2>
          <p class="hint">For mouse and touch, and for a pen with pen pressure off.</p>
          <Switch
            label="Pen pressure"
            on={outlineKnobs.value.penPressure}
            onChange={(on) => {
              outlineKnobs.value = { ...outlineKnobs.value, penPressure: on };
            }}
          />
          <CurvePicker<PressureCurve>
            label="Speed to pressure"
            curves={PRESSURE_CURVES}
            value={outlineKnobs.value.pressureCurve}
            onPick={(pressureCurve) => {
              outlineKnobs.value = { ...outlineKnobs.value, pressureCurve };
            }}
          />
          <KnobSliders values={outlineKnobs} knobs={SPEED_KNOBS} />
          <ResetKnobs
            values={outlineKnobs}
            defaults={outlineDefaults}
            keys={["penPressure", "pressureCurve", ...SPEED_KNOBS.map((k) => k.key)]}
          />
        </section>
        <Knobs />
      </>
    );
  }
  if (tool === "pen") {
    return (
      <>
        <Texture />
        <Knobs />
      </>
    );
  }
  if (tool === "select") {
    return <p class="hint">Click or drag to select strokes. Drag inside the box to move them.</p>;
  }
  return null;
}
