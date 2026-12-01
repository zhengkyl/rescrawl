import { useRef } from "preact/hooks";
import { useApp } from "../context";
import { usePopoverMenu } from "../hooks/usePopoverMenu";
import type { CursorStyle, Prefs, ScrollDevice, Texture } from "../prefs";
import { fromScrawl, toScrawl } from "../scrawl";
import { useStrokes } from "../strokeStore";
import { FADE_TO_PX, TEXTURE_STEP } from "./Canvas";
import { Slider } from "./Knobs";
import { PreviewPicker } from "./PreviewPicker";

function CursorPreview({ crosshair, circle }: { crosshair: boolean; circle: boolean }) {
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

function TexturePreview({ texture }: { texture: Texture }) {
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
  const { prefs, view } = useApp();
  const fileRef = useRef<HTMLInputElement>(null);

  function saveScrawl() {
    const text = toScrawl(store.strokes.value);
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "drawing.scrawl";
    a.click();
    URL.revokeObjectURL(url);
  }

  // replaces the drawing as one undo step and fits the view to it
  async function openScrawl(file: File) {
    let strokes;
    try {
      strokes = fromScrawl(await file.text());
    } catch (e) {
      alert(`Couldn't open ${file.name}: ${(e as Error).message}`);
      return;
    }
    store.replace(strokes);
    view.fitToView();
  }
  const set = (patch: Partial<Prefs>) => (prefs.value = { ...prefs.value, ...patch });
  const menuRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  usePopoverMenu(menuRef, buttonRef);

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
        <div class="menu-items">
          <button onClick={() => fileRef.current?.click()}>
            Open drawing<span class="hint">.scrawl</span>
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".scrawl,text/plain"
            hidden
            onChange={(e) => {
              const input = e.currentTarget;
              const file = input.files?.[0];
              // clear so picking the same file fires a change
              input.value = "";
              menuRef.current?.hidePopover();
              if (file !== undefined) openScrawl(file);
            }}
          />
          <button
            disabled={store.strokes.value.length === 0}
            onClick={() => {
              menuRef.current?.hidePopover();
              saveScrawl();
            }}
          >
            Save drawing<span class="hint">.scrawl</span>
          </button>
          <hr />
          <button
            class="reset"
            onClick={() => {
              menuRef.current?.hidePopover();
              confirmRef.current?.showModal();
            }}
          >
            Reset drawing
          </button>
        </div>
        <section>
          <h2 id="texture-heading">Canvas</h2>
          <PreviewPicker
            labelledBy="texture-heading"
            options={TEXTURES.map((t) => ({
              value: t.value,
              label: t.label,
              art: <TexturePreview texture={t.value} />,
            }))}
            value={prefs.value.texture}
            onPick={(v) => set({ texture: v })}
          />
          {prefs.value.texture !== "none" && (
            <Slider
              label="Spacing (drawing px)"
              min={FADE_TO_PX}
              max={FADE_TO_PX * TEXTURE_STEP}
              step={1}
              value={prefs.value.spacing}
              onInput={(v) => set({ spacing: v })}
            />
          )}
        </section>
        <section>
          <h2 id="cursor-heading">Cursor</h2>
          <PreviewPicker
            labelledBy="cursor-heading"
            options={CURSORS.map((c) => ({
              value: c.value,
              label: c.label,
              art: <CursorPreview crosshair={c.crosshair} circle={c.circle} />,
            }))}
            value={prefs.value.cursor}
            onPick={(v) => set({ cursor: v })}
          />
        </section>
        <section>
          <h2 id="scroll-heading">Scroll behavior</h2>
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
      </div>
      <dialog
        id="confirm-reset"
        ref={confirmRef}
        aria-labelledby="confirm-reset-title"
        // clicks on the dialog element itself land on the backdrop
        onClick={(e) => {
          if (e.target === confirmRef.current) confirmRef.current?.close();
        }}
      >
        <h2 id="confirm-reset-title">Reset drawing?</h2>
        <p>Remove all strokes and reset zoom level.</p>
        <div class="actions">
          <button onClick={() => confirmRef.current?.close()}>Cancel</button>
          <button
            class="danger"
            onClick={() => {
              // an empty drawing gets no undo step
              if (store.strokes.value.length > 0) store.replace([]);
              view.fitStrokes([]);
              confirmRef.current?.close();
            }}
          >
            Reset
          </button>
        </div>
      </dialog>
    </>
  );
}
