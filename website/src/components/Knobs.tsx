import { useApp } from "../context";
import { INK_DEFAULTS, type InkOptions } from "../ink";
import { Slider } from "./Controls";

type NumberKeys<T> = { [K in keyof T]-?: T[K] extends number ? K : never }[keyof T];

export type Knob = {
  key: NumberKeys<InkOptions>;
  label: string;
  min: number;
  max: number;
  step: number;
};

const KNOB_SECTIONS: { label: string; knobs: Knob[] }[] = [
  {
    label: "Centerline",
    knobs: [
      // closer samples are the pen not moving
      { key: "minMove", label: "Min move (screen px)", min: 0, max: 6, step: 0.1 },
      // dense stretches pulled, sparse ones barely touched
      { key: "smoothWindow", label: "Smooth window (screen px)", min: 0, max: 16, step: 0.5 },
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

export function KnobSliders({ knobs }: { knobs: Knob[] }) {
  const { inkOptions, setInkOptions } = useApp();
  return (
    <>
      {knobs.map((k) => (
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
    </>
  );
}

export function ResetKnobs({ keys }: { keys: (keyof InkOptions)[] }) {
  const { setInkOptions } = useApp();
  return (
    <button
      class="reset"
      onClick={() =>
        setInkOptions((o) => ({
          ...o,
          ...Object.fromEntries(keys.map((k) => [k, INK_DEFAULTS[k]])),
        }))
      }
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
          <KnobSliders knobs={section.knobs} />
        </section>
      ))}
      <ResetKnobs keys={KNOB_SECTIONS.flatMap((s) => s.knobs.map((k) => k.key))} />
    </>
  );
}
