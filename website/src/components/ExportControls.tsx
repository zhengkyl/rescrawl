import { useEffect, useId, useRef, useState } from "preact/hooks";
import { usePopoverMenu } from "../hooks/usePopoverMenu";
import { Icon } from "./Icon";

export type Format = "svg" | "gif" | "mp4" | "png";

// `ready`: false until it can be exported
const FORMATS: { value: Format; label: string; ready: boolean }[] = [
  { value: "svg", label: "SVG", ready: true },
  { value: "gif", label: "GIF", ready: false },
  { value: "mp4", label: "MP4", ready: false },
  { value: "png", label: "PNG", ready: false },
];

export function FormatMenu({ value, onPick }: { value: Format; onPick: (format: Format) => void }) {
  const id = useId();
  const menuRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  usePopoverMenu(menuRef, buttonRef);
  const current = FORMATS.find((f) => f.value === value)!;
  return (
    <>
      <span id={`${id}-label`}>Export as</span>
      <button
        class="format-button"
        ref={buttonRef}
        popovertarget={`${id}-menu`}
        aria-labelledby={`${id}-label ${id}-value`}
      >
        <span id={`${id}-value`}>{current.label}</span>
        <Icon size={16}>
          <path d="m6 9 6 6 6-6" />
        </Icon>
      </button>
      <div id={`${id}-menu`} class="format-menu" popover="auto" ref={menuRef}>
        <div class="menu-items">
          {FORMATS.map((f) => (
            <button
              key={f.value}
              class="ghost"
              aria-pressed={f.value === value}
              disabled={!f.ready}
              title={f.ready ? undefined : "Not available yet"}
              onClick={() => {
                onPick(f.value);
                menuRef.current?.hidePopover();
              }}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>
    </>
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
  const id = useId();
  return (
    <div class="size">
      <span id={id}>Size</span>
      <div
        class={`size-row${auto ? " auto" : ""}`}
        role="group"
        aria-labelledby={id}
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
          <Icon size={16}>
            {locked ? (
              <path d="M9 17H7a5 5 0 0 1 0-10h2M15 7h2a5 5 0 0 1 0 10h-2M8 12h8" />
            ) : (
              <path d="M8 17H6a5 5 0 0 1 0-10h2M16 7h2a5 5 0 0 1 0 10h-2M12 4v2M12 18v2" />
            )}
          </Icon>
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
            <Icon size={16}>
              <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
              <path d="M3 3v5h5" />
            </Icon>
          </button>
        )}
      </div>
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
