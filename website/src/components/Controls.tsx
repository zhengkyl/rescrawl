import { useId } from "preact/hooks";

// `decimals`: fixed decimals for the readout; without it the value shows as is
export function Slider({
  label,
  min,
  max,
  step,
  value,
  onInput,
  decimals,
}: {
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
  onInput: (v: number) => void;
  decimals?: number;
}) {
  return (
    <label class="knob">
      <span>{label}</span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onInput={(e) => onInput(+(e.target as HTMLInputElement).value)}
      />
      <output>{decimals === undefined ? value : value.toFixed(decimals)}</output>
    </label>
  );
}

export function Switch({
  label,
  on,
  onChange,
}: {
  label: string;
  on: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <label class="switch">
      {label}
      <input
        type="checkbox"
        role="switch"
        checked={on}
        onChange={(e) => onChange((e.target as HTMLInputElement).checked)}
      />
    </label>
  );
}

type Option<T> = { value: T; label: string; disabled?: boolean; title?: string };

// Shows a label, a row of joined buttons with one selected, and an optional hint.
// `label`: shown above the buttons; without it, `ariaLabel` names the group for screen readers
export function Segmented<T extends string | number>({
  label,
  ariaLabel,
  options,
  value,
  onPick,
  hint,
}: {
  label?: string;
  ariaLabel?: string;
  options: Option<T>[];
  value: T;
  onPick: (value: T) => void;
  hint?: string;
}) {
  const id = useId();
  return (
    <div class="segmented">
      {label !== undefined && <span id={id}>{label}</span>}
      <div
        class="pill"
        role="group"
        aria-labelledby={label !== undefined ? id : undefined}
        aria-label={label === undefined ? ariaLabel : undefined}
      >
        {options.map((o) => (
          <button
            key={o.value}
            class={o.value === value ? "on" : ""}
            aria-pressed={o.value === value}
            disabled={o.disabled}
            title={o.title}
            onClick={() => onPick(o.value)}
          >
            {o.label}
          </button>
        ))}
      </div>
      {hint !== undefined && <p class="hint">{hint}</p>}
    </div>
  );
}
