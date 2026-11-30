import { type ComponentChildren, Fragment } from "preact";
import { useEffect, useId, useRef, useState } from "preact/hooks";

// checkerboard for the transparent swatch, 6 px squares on a 24 px swatch
const CHECKER = Array.from({ length: 16 }, (_, i) => [i % 4, Math.floor(i / 4)])
  .filter(([x, y]) => (x + y) % 2 === 1)
  .map(([x, y]) => `M${x * 6} ${y * 6}h6v6h-6z`)
  .join("");

// A collapsible group of settings. The closed row shows the label, a summary of the current
// values, and a chevron.
export function Row({
  label,
  summary,
  open,
  onToggle,
  children,
}: {
  label: string;
  summary: string;
  open: boolean;
  onToggle: (open: boolean) => void;
  children: ComponentChildren;
}) {
  return (
    <details open={open} onToggle={(e) => onToggle(e.currentTarget.open)}>
      <summary>
        <span class="label">{label}</span>
        <span class="value">{summary}</span>
        <svg
          aria-hidden="true"
          width="12"
          height="12"
          viewBox="0 0 12 12"
          fill="none"
          stroke="currentColor"
          stroke-width="1.5"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <path d="M4.5 2.5 8 6l-3.5 3.5" />
        </svg>
      </summary>
      <div class="row-body">{children}</div>
    </details>
  );
}

// Background and stroke colors, with a dark column beside the light one when dark mode is
// on. Strokes are listed by drawn color, one row each; `dark.strokes` is in the same order.
export function ColorTable({
  background,
  strokes,
  dark,
  onBackground,
  onStroke,
  onDarkBackground,
  onDarkStroke,
}: {
  background: string | null;
  strokes: string[];
  dark: { background: string | null; strokes: string[] } | null;
  onBackground: (color: string | null) => void;
  onStroke: (index: number, color: string) => void;
  onDarkBackground: (color: string | null) => void;
  onDarkStroke: (index: number, color: string) => void;
}) {
  return (
    <div class={`color-table${dark ? " dark" : ""}`}>
      {dark && (
        <>
          <span />
          <span class="column">light</span>
          <span class="column">dark</span>
        </>
      )}
      <span>background</span>
      <BackgroundSwatch label="background" value={background} onPick={onBackground} />
      {dark && (
        <BackgroundSwatch
          label="dark background"
          value={dark.background}
          onPick={onDarkBackground}
        />
      )}
      {strokes.map((color, i) => (
        <Fragment key={i}>
          <span>{i === 0 ? "strokes" : ""}</span>
          <ColorSwatch
            label={`stroke color ${i + 1}`}
            value={color}
            onPick={(v) => onStroke(i, v)}
          />
          {dark && (
            <ColorSwatch
              label={`dark stroke color ${i + 1}`}
              value={dark.strokes[i]}
              onPick={(v) => onDarkStroke(i, v)}
            />
          )}
        </Fragment>
      ))}
    </div>
  );
}

// A color input drawn as a round swatch. The native picker opens from a click on the label.
function ColorSwatch({
  label,
  value,
  onPick,
}: {
  label: string;
  value: string;
  onPick: (color: string) => void;
}) {
  return (
    <label class="swatch" style={{ background: value }} title={label}>
      <input
        type="color"
        aria-label={label}
        value={value}
        onInput={(e) => onPick(e.currentTarget.value)}
      />
    </label>
  );
}

// A swatch that is transparent, shown as a checkerboard, or a color. A click on a
// transparent swatch makes it white and opens the picker; the x on a colored swatch makes it
// transparent again.
function BackgroundSwatch({
  label,
  value,
  onPick,
}: {
  label: string;
  value: string | null;
  onPick: (color: string | null) => void;
}) {
  return (
    <span class="background-swatch">
      <label
        class={`swatch${value === null ? " transparent" : ""}`}
        style={value === null ? undefined : { background: value }}
        title={value === null ? `${label}: transparent` : label}
      >
        {value === null && (
          <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24">
            <path d={CHECKER} fill="#d4d4d4" />
          </svg>
        )}
        <input
          type="color"
          aria-label={label}
          value={value ?? "#ffffff"}
          onClick={() => {
            if (value === null) onPick("#ffffff");
          }}
          onInput={(e) => onPick(e.currentTarget.value)}
        />
      </label>
      {value !== null && (
        <button
          class="clear"
          title={`Make ${label} transparent`}
          aria-label={`Make ${label} transparent`}
          onClick={() => onPick(null)}
        >
          <svg
            aria-hidden="true"
            width="8"
            height="8"
            viewBox="0 0 8 8"
            fill="none"
            stroke="currentColor"
            stroke-width="1.5"
            stroke-linecap="round"
          >
            <path d="M2 2l4 4M6 2 2 6" />
          </svg>
        </button>
      )}
    </span>
  );
}

// Width and height inputs, marked W and H, with a link between them that locks the aspect
// ratio. A broken link means unlocked.
export function Size({
  width,
  height,
  locked,
  onResize,
  onLock,
}: {
  width: number;
  height: number;
  locked: boolean;
  onResize: (axis: "width" | "height", v: number) => void;
  onLock: () => void;
}) {
  return (
    <div class="size-row" role="group" aria-label="Size in px">
      <label class="field">
        <span aria-hidden="true">W</span>
        <input
          type="number"
          aria-label="width"
          min={1}
          value={width}
          onInput={(e) => onResize("width", (e.target as HTMLInputElement).valueAsNumber)}
        />
      </label>
      <button
        class={`lock${locked ? " on" : ""}`}
        aria-pressed={locked}
        title={locked ? "Aspect ratio locked" : "Lock aspect ratio"}
        aria-label="Lock aspect ratio"
        onClick={onLock}
      >
        <svg
          aria-hidden="true"
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.75"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          {locked ? (
            <path d="M9 17H7a5 5 0 0 1 0-10h2M15 7h2a5 5 0 0 1 0 10h-2M8 12h8" />
          ) : (
            <path d="M8 17H6a5 5 0 0 1 0-10h2M16 7h2a5 5 0 0 1 0 10h-2M12 4v2M12 18v2" />
          )}
        </svg>
      </button>
      <label class="field">
        <span aria-hidden="true">H</span>
        <input
          type="number"
          aria-label="height"
          min={1}
          value={height}
          onInput={(e) => onResize("height", (e.target as HTMLInputElement).valueAsNumber)}
        />
      </label>
      <span class="unit">px</span>
    </div>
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

// shows "Copied" or "Copy failed" for 1.5 s after a click
export function CopyButton({ text }: { text: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  function show(next: "copied" | "failed") {
    setState(next);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setState("idle"), 1500);
  }
  return (
    <button
      class="copy"
      onClick={() =>
        navigator.clipboard.writeText(text).then(
          () => show("copied"),
          () => show("failed"),
        )
      }
    >
      {state === "copied" ? "Copied" : state === "failed" ? "Copy failed" : "Copy"}
    </button>
  );
}
