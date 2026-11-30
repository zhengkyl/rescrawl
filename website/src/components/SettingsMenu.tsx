import { useEffect, useRef } from "preact/hooks";
import { useApp } from "../context";
import { useStrokes } from "../strokeStore";
import type { CursorStyle, Prefs, ScrollDevice, Texture } from "../prefs";
import { FADE_TO_PX, TEXTURE_STEP } from "./Canvas";
import { Slider } from "./Knobs";
import { PreviewPicker } from "./PreviewPicker";

// cursor previews: the crosshair as a thin plus, the outline as Canvas.tsx's ring
function CursorArt({ crosshair, circle }: { crosshair: boolean; circle: boolean }) {
  return (
    <svg aria-hidden="true" width="48" height="48" viewBox="0 0 48 48">
      {circle && (
        <g opacity="0.35" fill="none">
          <circle cx="24.5" cy="24.5" r="13" stroke="#fff" stroke-width="2" />
          <circle cx="24.5" cy="24.5" r="13" stroke="#1a1a1a" stroke-width="1" />
        </g>
      )}
      {crosshair && <path d="M24.5 15v19M15 24.5h19" stroke="#1a1a1a" stroke-width="1" />}
    </svg>
  );
}

// texture preview with spacing tight enough to show a few rows
function TextureArt({ texture }: { texture: Texture }) {
  return (
    <svg aria-hidden="true" width="48" height="48" viewBox="0 0 48 48">
      {texture === "dots" &&
        [6, 18, 30, 42].flatMap((y) =>
          [6, 18, 30, 42].map((x) => (
            <circle key={`${x},${y}`} cx={x} cy={y} r="1" fill="#cfcfcf" />
          )),
        )}
      {texture === "lines" && <path d="M0 6.5h48M0 18.5h48M0 30.5h48M0 42.5h48" stroke="#e8e8e8" />}
    </svg>
  );
}

const TEXTURES: { value: Texture; label: string }[] = [
  { value: "none", label: "Blank" },
  { value: "dots", label: "Dots" },
  { value: "lines", label: "Lines" },
];

// Trackpad: two-finger scrolling pans. Mouse: the wheel zooms, and a middle-button drag pans.
const SCROLL_DEVICES: { value: ScrollDevice; label: string }[] = [
  { value: "trackpad", label: "Trackpad" },
  { value: "mouse", label: "Mouse" },
];

const CURSORS: { value: CursorStyle; label: string; crosshair: boolean; circle: boolean }[] = [
  { value: "crosshair", label: "Crosshair", crosshair: true, circle: false },
  { value: "circle", label: "Outline", crosshair: false, circle: true },
  { value: "both", label: "Both", crosshair: true, circle: true },
];

export function SettingsMenu() {
  const store = useStrokes();
  const confirmRef = useRef<HTMLDialogElement>(null);
  const { prefs } = useApp();
  const set = (patch: Partial<Prefs>) => (prefs.value = { ...prefs.value, ...patch });
  const menuRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  // the popover opens in the top layer, outside the page layout, so position it under the button
  useEffect(() => {
    const menu = menuRef.current;
    if (menu === null) return;
    const place = (e: Event) => {
      const button = buttonRef.current;
      if ((e as ToggleEvent).newState !== "open" || button === null) return;
      const r = button.getBoundingClientRect();
      menu.style.left = `${r.left}px`;
      menu.style.top = `${r.bottom + 6}px`;
    };
    menu.addEventListener("beforetoggle", place);
    return () => menu.removeEventListener("beforetoggle", place);
  }, []);

  return (
    <>
      <button
        id="btn-settings"
        ref={buttonRef}
        popovertarget="settings-menu"
        title="Settings"
        aria-label="Settings"
      >
        <svg
          aria-hidden="true"
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.75"
          stroke-linecap="round"
        >
          <path d="M4 6h16M4 12h16M4 18h16" />
        </svg>
      </button>
      <div id="settings-menu" popover="auto" ref={menuRef}>
        <section>
          <h2 id="cursor-heading">Cursor</h2>
          <PreviewPicker
            labelledBy="cursor-heading"
            options={CURSORS.map((c) => ({
              value: c.value,
              label: c.label,
              art: <CursorArt crosshair={c.crosshair} circle={c.circle} />,
            }))}
            value={prefs.value.cursor}
            onPick={(v) => set({ cursor: v })}
          />
        </section>
        <section>
          <h2 id="texture-heading">Canvas</h2>
          <PreviewPicker
            labelledBy="texture-heading"
            options={TEXTURES.map((t) => ({
              value: t.value,
              label: t.label,
              art: <TextureArt texture={t.value} />,
            }))}
            value={prefs.value.texture}
            onPick={(v) => set({ texture: v })}
          />
          {prefs.value.texture !== "none" && (
            <Slider
              label="spacing (drawing px)"
              // At 100% zoom the range runs from the middle layer fully visible to the
              // finest layer fully visible. Larger spacings scale the grid up without
              // changing how it looks.
              min={FADE_TO_PX}
              max={FADE_TO_PX * TEXTURE_STEP}
              step={1}
              value={prefs.value.spacing}
              onInput={(v) => set({ spacing: v })}
            />
          )}
        </section>
        <section>
          <h2 id="scroll-heading">Scrolling with</h2>
          <div class="pill" role="group" aria-labelledby="scroll-heading">
            {SCROLL_DEVICES.map((d) => (
              <button
                key={d.value}
                class={prefs.value.scroll === d.value ? "on" : ""}
                aria-pressed={prefs.value.scroll === d.value}
                onClick={() => set({ scroll: d.value })}
              >
                {d.label}
              </button>
            ))}
          </div>
        </section>
        <section>
          <button
            class="clear"
            disabled={store.strokes.value.length === 0}
            onClick={() => {
              menuRef.current?.hidePopover();
              confirmRef.current?.showModal();
            }}
          >
            Clear drawing…
          </button>
        </section>
      </div>
      <dialog
        id="confirm-clear"
        ref={confirmRef}
        aria-labelledby="confirm-clear-title"
        // clicks on the dialog element itself land on the backdrop
        onClick={(e) => {
          if (e.target === confirmRef.current) confirmRef.current?.close();
        }}
      >
        <h2 id="confirm-clear-title">Clear the drawing?</h2>
        <p>All strokes are removed. Undo brings them back.</p>
        <div class="actions">
          <button onClick={() => confirmRef.current?.close()}>Cancel</button>
          <button
            class="danger"
            onClick={() => {
              store.replace([]);
              confirmRef.current?.close();
            }}
          >
            Clear
          </button>
        </div>
      </dialog>
    </>
  );
}
