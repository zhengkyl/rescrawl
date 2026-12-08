import type { Signal } from "@preact/signals";
import { CURVE_DEFAULTS } from "rescrawl";
import { type CurveKnobs, curveKnobs } from "../ink";
import { Slider } from "./Controls";

type NumberKeys<T> = { [K in keyof T]-?: T[K] extends number ? K : never }[keyof T];

export type Knob<T> = {
  key: NumberKeys<T>;
  label: string;
  min: number;
  max: number;
  step: number;
};

const KNOB_SECTIONS: { label: string; knobs: Knob<CurveKnobs>[] }[] = [
  {
    label: "Smoothing",
    knobs: [
      // how far samples trail the pen
      { key: "smoothing", label: "Strength", min: 0, max: 1, step: 0.05 },
      // smooths dense stretches before the trail
      { key: "smoothWindow", label: "Window (screen px)", min: 0, max: 16, step: 0.5 },
    ],
  },
  {
    label: "Centerline",
    knobs: [
      // closer samples are the pen not moving
      { key: "minMove", label: "Min move (screen px)", min: 0, max: 6, step: 0.1 },
      { key: "lookahead", label: "Lookahead (screen px)", min: 0, max: 32, step: 0.5 },
    ],
  },
  {
    label: "Fit",
    knobs: [
      // a segment stops refitting this long after its start
      { key: "settleTime", label: "Settle time (ms)", min: 20, max: 1000, step: 10 },
      { key: "refitRounds", label: "Refit rounds", min: 0, max: 10, step: 1 },
      // how far a skipped sample may lie off its segment
      { key: "tolerance", label: "Tolerance (screen px)", min: 0.05, max: 8, step: 0.05 },
    ],
  },
];

export function KnobSliders<T>({ values, knobs }: { values: Signal<T>; knobs: Knob<T>[] }) {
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
          value={values.value[k.key] as number}
          onInput={(v) => (values.value = { ...values.value, [k.key]: v })}
        />
      ))}
    </>
  );
}

export function ResetKnobs<T>({
  values,
  defaults,
  keys,
}: {
  values: Signal<T>;
  defaults: T;
  keys: (keyof T)[];
}) {
  return (
    <button
      class="reset"
      onClick={() => {
        const reset = Object.fromEntries(keys.map((k) => [k, defaults[k]]));
        values.value = { ...values.value, ...reset };
      }}
    >
      Reset
    </button>
  );
}

// shared by the pen and the brush
export function Knobs() {
  return (
    <>
      {KNOB_SECTIONS.map((section) => (
        <section key={section.label}>
          <h2>{section.label}</h2>
          <KnobSliders values={curveKnobs} knobs={section.knobs} />
        </section>
      ))}
      <ResetKnobs
        values={curveKnobs}
        defaults={CURVE_DEFAULTS}
        keys={KNOB_SECTIONS.flatMap((s) => s.knobs.map((k) => k.key))}
      />
    </>
  );
}
