import type { ComponentChildren, RefObject } from "preact";
import { useRef, useState } from "preact/hooks";
import { useApp } from "../context";
import { download } from "../download";
import { DEFAULT_TITLE, NO_OVERRIDES, overrides, stem } from "../exportOverrides";
import { useNarrow } from "../hooks/useNarrow";
import { usePopoverMenu } from "../hooks/usePopoverMenu";
import { type CursorStyle, type Prefs, prefs, type ScrollDevice, type Texture } from "../prefs";
import { bugReport, hasInput, hasInputs, inputOf, KEPT_INPUTS, openInput } from "../recentInput";
import { readRecordings, writeRecordings } from "../recording";
import { fromScrawl, toScrawl } from "../scrawl";
import type { Stroke } from "../stroke";
import { useStrokes } from "../strokeStore";
import { FADE_TO_PX, TEXTURE_STEP } from "./Canvas";
import { Segmented, Slider, Switch } from "./Controls";
import { Dialog } from "./Drawer";
import { Icon } from "./Icon";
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

// trackpad: two-finger scrolling pans
// mouse: wheel zooms, middle-button drag pans
const SCROLL_DEVICES: { value: ScrollDevice; label: string }[] = [
  { value: "trackpad", label: "Trackpad" },
  { value: "mouse", label: "Mouse" },
];

const CURSORS: { value: CursorStyle; label: string; crosshair: boolean; circle: boolean }[] = [
  { value: "crosshair", label: "Crosshair", crosshair: true, circle: false },
  { value: "circle", label: "Outline", crosshair: false, circle: true },
  { value: "both", label: "Both", crosshair: true, circle: true },
];

function MenuPopover({
  menu,
  button,
  children,
}: {
  menu: RefObject<HTMLDivElement>;
  button: RefObject<HTMLElement>;
  children: ComponentChildren;
}) {
  usePopoverMenu(menu, button);
  return (
    <div id="settings-menu" popover="auto" ref={menu}>
      {children}
    </div>
  );
}

export function SettingsMenu({ onShortcuts }: { onShortcuts: () => void }) {
  const store = useStrokes();
  const confirmRef = useRef<HTMLDialogElement>(null);
  const { view, setSelected } = useApp();
  const fileRef = useRef<HTMLInputElement>(null);
  const inputFileRef = useRef<HTMLInputElement>(null);

  function saveScrawl() {
    const name = `${stem(overrides.value.title, DEFAULT_TITLE)}.scrawl`;
    // iOS Safari adds .txt to text/plain
    download(name, "application/octet-stream", toScrawl(store.strokes.value));
  }

  function saveReport() {
    const name = `${stem(overrides.value.title, DEFAULT_TITLE)}-report.txt`;
    download(name, "text/plain", bugReport(store.strokes.value));
  }

  function saveInput() {
    const name = `${stem(overrides.value.title, DEFAULT_TITLE)}.rawscrawl`;
    const inputs = store.strokes.value.flatMap((s) => inputOf(s) ?? []);
    const text = writeRecordings(inputs, [navigator.userAgent]);
    download(name, "application/octet-stream", text);
  }

  // a bug report has the drawing after the input
  const readInput = (text: string) => openInput(readRecordings(text.split(/^# scrawl /m)[0]));

  // one undo step
  async function open(file: File, read: (text: string) => Stroke[]) {
    let strokes;
    try {
      strokes = read(await file.text());
    } catch (e) {
      alert(`Couldn't open ${file.name}: ${(e as Error).message}`);
      return;
    }
    // the file names the drawing
    overrides.value = { ...NO_OVERRIDES, title: file.name.replace(/\.[^.]*$/, "") };
    store.replace(strokes);
    setSelected([]);
    view.fitToView();
  }
  const noInput = prefs.value.debug ? store.strokes.value.filter((s) => !hasInput(s)).length : 0;
  const set = (patch: Partial<Prefs>) => (prefs.value = { ...prefs.value, ...patch });
  const menuRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const narrow = useNarrow();
  const [drawerOpen, setDrawerOpen] = useState(false);
  function close() {
    menuRef.current?.hidePopover();
    setDrawerOpen(false);
  }

  const items = (
    <>
      <div class="menu-items">
        <label class="name">
          <input
            type="text"
            value={overrides.value.title}
            placeholder={DEFAULT_TITLE}
            aria-label="Drawing name"
            spellcheck={false}
            onInput={(e) =>
              (overrides.value = { ...overrides.value, title: e.currentTarget.value })
            }
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
            }}
          />
          <Icon size={14}>
            <path d="M4 20h4L19 9l-4-4L4 16zM13 7l4 4" />
          </Icon>
        </label>
        <button class="ghost" onClick={() => fileRef.current?.click()}>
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
            close();
            if (file != null) open(file, fromScrawl);
          }}
        />
        <button
          class="ghost"
          disabled={store.strokes.value.length === 0}
          onClick={() => {
            close();
            saveScrawl();
          }}
        >
          Save drawing<span class="hint">.scrawl</span>
        </button>
        <button
          class="ghost"
          onClick={() => {
            close();
            onShortcuts();
          }}
        >
          Shortcuts<span class="hint">?</span>
        </button>
        <hr />
        <button
          class="clear ghost"
          onClick={() => {
            close();
            confirmRef.current?.showModal();
          }}
        >
          Clear drawing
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
        <h2>Scroll behavior</h2>
        <Segmented
          ariaLabel="Scroll behavior"
          options={SCROLL_DEVICES}
          value={prefs.value.scroll}
          onPick={(v) => set({ scroll: v })}
        />
      </section>
      <section>
        <Switch label="Debug mode" on={prefs.value.debug} onChange={(on) => set({ debug: on })} />
        {prefs.value.debug && (
          <>
            <button
              title="Draws a recording or a bug report's input with the first pen and brush in your tray"
              onClick={() => inputFileRef.current?.click()}
            >
              Open input<span class="hint">.rawscrawl</span>
            </button>
            <input
              ref={inputFileRef}
              type="file"
              accept=".rawscrawl,.txt,text/plain"
              hidden
              onChange={(e) => {
                const input = e.currentTarget;
                const file = input.files?.[0];
                // clear so picking the same file fires a change
                input.value = "";
                close();
                if (file != null) open(file, readInput);
              }}
            />
            <button
              disabled={noInput === store.strokes.value.length}
              onClick={() => {
                close();
                saveInput();
              }}
            >
              Save input<span class="hint">.rawscrawl</span>
            </button>
            {noInput > 0 && (
              <p class="hint" style={{ contain: "inline-size" }}>
                {`${noInput} of ${store.strokes.value.length} strokes have no input in memory, so they can't be saved.`}
              </p>
            )}
          </>
        )}
      </section>
      <section>
        <h2>Bug report</h2>
        <button disabled={store.strokes.value.length === 0 && !hasInputs()} onClick={saveReport}>
          Save report<span class="hint">.txt</span>
        </button>
        <p class="hint" style={{ contain: "inline-size" }}>
          {`The drawing, and the pen's movement for the last ${KEPT_INPUTS} strokes drawn since the page loaded. Includes strokes you undid or erased.`}
        </p>
      </section>
    </>
  );
  return (
    <>
      <button
        id="btn-settings"
        ref={buttonRef}
        popovertarget={narrow ? undefined : "settings-menu"}
        onClick={() => setDrawerOpen(narrow)}
        title="Settings"
        aria-label="Settings"
      >
        <Icon>
          <path d="M4 6h16M4 12h16M4 18h16" />
        </Icon>
      </button>
      {narrow ? (
        <Dialog
          id="settings-drawer"
          title="Settings"
          open={drawerOpen}
          onClose={() => setDrawerOpen(false)}
        >
          <div id="settings-menu">{items}</div>
        </Dialog>
      ) : (
        <MenuPopover menu={menuRef} button={buttonRef}>
          {items}
        </MenuPopover>
      )}
      <dialog
        id="confirm-clear"
        ref={confirmRef}
        aria-labelledby="confirm-clear-title"
        // the backdrop
        onClick={(e) => {
          if (e.target === confirmRef.current) confirmRef.current?.close();
        }}
      >
        <h2 id="confirm-clear-title">Clear drawing?</h2>
        <p>Remove all strokes and reset zoom level.</p>
        <div class="actions">
          <button onClick={() => confirmRef.current?.close()}>Cancel</button>
          <button
            class="danger"
            onClick={() => {
              // an empty drawing gets no undo step
              if (store.strokes.value.length > 0) store.replace([]);
              setSelected([]);
              view.fitStrokes([]);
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
