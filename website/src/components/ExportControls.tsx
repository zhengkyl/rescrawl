import type { ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";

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

// emptying a field goes back to auto
export function Size({
  width,
  height,
  auto,
  locked,
  onResize,
  onAuto,
  onLock,
}: {
  width: number;
  height: number;
  auto: boolean;
  locked: boolean;
  onResize: (axis: "width" | "height", v: number) => void;
  onAuto: () => void;
  onLock: () => void;
}) {
  return (
    <div
      class={`size-row${auto ? " auto" : ""}`}
      role="group"
      aria-label="Size in px"
      onChange={(e) => {
        if ((e.target as HTMLInputElement).value === "") onAuto();
      }}
    >
      <label class="field">
        <span aria-hidden="true">W</span>
        <input
          type="number"
          aria-label="width"
          min={1}
          value={width}
          onInput={(e) => onResize("width", e.currentTarget.valueAsNumber)}
        />
      </label>
      <button
        class={`lock ghost${locked ? " on" : ""}`}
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
          onInput={(e) => onResize("height", e.currentTarget.valueAsNumber)}
        />
      </label>
      {auto ? (
        <span class="unit">px</span>
      ) : (
        <button class="ghost" title="Automatic size" aria-label="Automatic size" onClick={onAuto}>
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
            <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
            <path d="M3 3v5h5" />
          </svg>
        </button>
      )}
    </div>
  );
}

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
