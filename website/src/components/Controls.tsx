import type { ComponentChildren } from "preact";
import { useId } from "preact/hooks";

// `decimals`: fixed decimals for the readout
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
  title,
  on,
  onChange,
}: {
  label: string;
  title?: string;
  on: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <label class="switch" title={title}>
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

// with an icon, the label names the button
type Option<T> = {
  value: T;
  label: string;
  icon?: ComponentChildren;
  disabled?: boolean;
  title?: string;
};

// `ariaLabel`: when there's no visible label
// `value` undefined picks none, as for mixed values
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
  value: T | undefined;
  onPick: (value: T, button: HTMLButtonElement) => void;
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
            title={o.title ?? (o.icon !== undefined ? o.label : undefined)}
            aria-label={o.icon !== undefined ? o.label : undefined}
            onClick={(e) => onPick(o.value, e.currentTarget)}
          >
            {o.icon ?? o.label}
          </button>
        ))}
      </div>
      {hint !== undefined && <p class="hint">{hint}</p>}
    </div>
  );
}
