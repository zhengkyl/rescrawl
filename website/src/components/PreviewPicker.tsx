import type { ComponentChildren } from "preact";

type PreviewOption<T> = { value: T; label: string; art: ComponentChildren };

// Radio group of tiles, each a picture of the option above its label. The picked tile gets
// a ring.
// `labelledBy`: id of the group's heading
export function PreviewPicker<T extends string>({
  labelledBy,
  options,
  value,
  onPick,
}: {
  labelledBy: string;
  options: PreviewOption<T>[];
  value: T;
  onPick: (value: T) => void;
}) {
  return (
    <div class="previews" role="radiogroup" aria-labelledby={labelledBy}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            class={`preview ghost${on ? " on" : ""}`}
            role="radio"
            aria-checked={on}
            onClick={() => onPick(o.value)}
          >
            {o.art}
            <span>{o.label}</span>
          </button>
        );
      })}
    </div>
  );
}
