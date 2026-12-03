import { useSignal } from "@preact/signals";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { useApp } from "../context";
import { type ExportOverrides, NO_OVERRIDES } from "../exportOverrides";
import {
  type DarkColors,
  type ExportOptions,
  darkBackground,
  darkStroke,
  exportSvg,
  fitStrokes,
  inkBounds,
} from "../exportSvg";
import { usePlayhead } from "../hooks/usePlayhead";
import { loadObj, saveObj } from "../storage";
import { useStrokes } from "../strokeStore";
import { Segmented, Slider, Switch } from "./Controls";
import { CopyButton, Row, Size } from "./ExportControls";
import { Preview, highlight } from "./ExportPreview";
import { SplitSwatch } from "./Swatches";
import { Timeline } from "./Timeline";

// animation only
type Settings = Omit<
  ExportOptions,
  "width" | "height" | "margin" | "background" | "colors" | "dark" | "precision"
>;
const DEFAULTS: Settings = {
  maxPause: 2000,
  play: "loop",
  speed: 1,
  delay: 1000,
  hold: 5000,
  reset: 1000,
  timingTolerance: 25,
  method: "smil",
  respectReducedMotion: true,
};
const EXPORT_STORAGE_KEY = "rescrawl-export-2";
const SPEEDS = [1, 2, 4, 8];
const TIMING_TOLERANCES = [0, 25, 50, 100, "constant"] as const;

// shown in seconds, kept in ms
// one range, so the sliders line up
function TimeSlider({
  label,
  ms,
  onInput,
}: {
  label: string;
  ms: number;
  onInput: (ms: number) => void;
}) {
  return (
    <Slider
      label={`${label} (s)`}
      min={0}
      max={10}
      step={0.1}
      decimals={1}
      value={ms / 1000}
      onInput={(s) => onInput(Math.round(s * 1000))}
    />
  );
}

export function ExportDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { inkOptions, tool, selected } = useApp();
  const store = useStrokes();
  const all = store.strokes.value;
  const overrides = store.overrides.value;
  const ref = useRef<HTMLDialogElement>(null);
  const [settings, setSettings] = useState(() => loadObj(EXPORT_STORAGE_KEY, DEFAULTS));
  useEffect(() => saveObj(EXPORT_STORAGE_KEY, settings), [settings]);
  const set = (patch: Partial<Settings>) => setSettings((s) => ({ ...s, ...patch }));
  const { play, delay, speed, hold, reset, method } = settings;
  const { size, margin, precision, background, darkMode, light } = overrides;
  const override = (patch: Partial<ExportOverrides>) => {
    store.overrides.value = { ...overrides, ...patch };
  };
  const [scope, setScope] = useState<"all" | "selected">("all");
  const [tab, setTab] = useState<"preview" | "code">("preview");
  const [scheme, setScheme] = useState<"light" | "dark">("light");
  const [locked, setLocked] = useState(true);
  const [rows, setRows] = useState({
    animation: true,
    advanced: false,
    drawing: false,
  });
  const row = (name: keyof typeof rows) => ({
    open: rows[name],
    onToggle: (open: boolean) => setRows((r) => ({ ...r, [name]: open })),
  });

  const picked = tool === "select" ? selected.filter((i) => i < all.length) : [];
  const strokes = useMemo(
    () => (scope === "selected" && picked.length > 0 ? picked.map((i) => all[i]) : all),
    [all, scope, picked.join()],
  );
  const drawnColors = useMemo(() => [...new Set(strokes.map((s) => s.color))], [strokes]);
  const lightColor = (drawn: string) => light[drawn] ?? drawn;
  const dark = useMemo<DarkColors | null>(() => {
    if (!darkMode) return null;
    return {
      background: overrides.darkBackground === undefined ? background : overrides.darkBackground,
      colors: Object.fromEntries(drawnColors.map((c) => [c, overrides.dark[c] ?? lightColor(c)])),
    };
  }, [overrides, drawnColors]);
  const computedDark = {
    darkBackground: background === null ? null : darkBackground(background),
    dark: Object.fromEntries(drawnColors.map((c) => [c, darkStroke(lightColor(c))])),
  };
  const computed =
    dark?.background === computedDark.darkBackground &&
    drawnColors.every((c) => dark.colors[c] === computedDark.dark[c]);
  const fitted = useMemo(
    () => (open ? fitStrokes(strokes, inkOptions) : null),
    [open, strokes, inkOptions],
  );
  const ink = useMemo(() => (fitted ? inkBounds(strokes, fitted) : null), [fitted]);
  const out = size ?? {
    width: Math.max(1, Math.ceil(ink?.width ?? 0)),
    height: Math.max(1, Math.ceil(ink?.height ?? 0)),
  };
  const exported = useMemo(() => {
    if (fitted === null) return null;
    const { width, height } = out;
    return exportSvg(strokes, fitted, {
      ...settings,
      width,
      height,
      margin,
      background,
      colors: light,
      dark,
      precision,
    });
  }, [fitted, settings, overrides, dark, out.width, out.height]);
  const finest = exported?.finest ?? 0;
  const code = useMemo(() => (exported ? highlight(exported.svg) : null), [exported]);
  const gzipped = useGzipBytes(exported?.svg ?? "");

  const duration = useSignal(0);
  const clock = usePlayhead(duration, play === "loop");
  useEffect(() => {
    duration.value = exported?.duration ?? 0;
  }, [exported]);

  useEffect(() => {
    const dialog = ref.current!;
    // export the selection when there is one
    if (open) setScope(picked.length > 0 ? "selected" : "all");
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
    if (open) clock.startPlayback();
    else clock.pause();
  }, [open]);

  // `v` is NaN while the field is empty
  function resize(axis: "width" | "height", v: number) {
    if (Number.isNaN(v) || v < 1) return;
    const ratio = size?.ratio ?? out.width / out.height;
    const next = { width: out.width, height: out.height, ratio, [axis]: v };
    if (!locked) next.ratio = next.width / next.height;
    else if (axis === "width") next.height = Math.max(1, Math.round(v / ratio));
    else next.width = Math.max(1, Math.round(v * ratio));
    override({ size: next });
  }

  function download() {
    const url = URL.createObjectURL(new Blob([exported!.svg], { type: "image/svg+xml" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "rescrawl.svg";
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <dialog
      id="export-dialog"
      ref={ref}
      onClose={onClose}
      // the backdrop
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
    >
      {exported && (
        <div class={`export-content ${tab === "preview" ? scheme : ""}`}>
          <h2>Export settings</h2>
          <button class="close ghost" onClick={onClose} aria-label="Close">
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
              <path d="M6 6l12 12M18 6 6 18" />
            </svg>
          </button>
          <div class="export-main">
            <div class="tabs" role="tablist">
              <button
                class="ghost"
                role="tab"
                aria-selected={tab === "preview"}
                onClick={() => setTab("preview")}
              >
                Preview
              </button>
              <button
                class="ghost"
                role="tab"
                aria-selected={tab === "code"}
                onClick={() => setTab("code")}
              >
                Code
              </button>
            </div>
            {tab === "preview" ? (
              <div class="export-preview" role="tabpanel">
                <Preview exported={exported} dark={scheme === "dark"} elapsed={clock.elapsed}>
                  <Segmented
                    ariaLabel="Preview page"
                    options={[
                      { value: "light" as const, label: "Light" },
                      { value: "dark" as const, label: "Dark" },
                    ]}
                    value={scheme}
                    onPick={setScheme}
                  />
                </Preview>
                {play !== "off" && <Timeline clock={clock} />}
              </div>
            ) : (
              <div class="export-code" role="tabpanel">
                <pre>
                  <code>{code}</code>
                </pre>
                <CopyButton text={exported.svg} />
              </div>
            )}
          </div>
          <div class="export-settings">
            {picked.length > 0 && (
              <section>
                <Segmented
                  label="Strokes"
                  options={[
                    { value: "all" as const, label: "All" },
                    { value: "selected" as const, label: `Selected (${picked.length})` },
                  ]}
                  value={scope}
                  onPick={setScope}
                />
              </section>
            )}
            <section class="rows">
              <Row
                label="Drawing"
                summary={`${out.width} × ${out.height} px, ${drawnColors.length} ${
                  drawnColors.length === 1 ? "color" : "colors"
                }`}
                {...row("drawing")}
              >
                <Size
                  width={out.width}
                  height={out.height}
                  auto={size === null}
                  locked={locked}
                  onResize={resize}
                  onAuto={() => override({ size: null })}
                  onLock={() => setLocked(!locked)}
                />
                <Slider
                  label="Margin (px)"
                  min={0}
                  max={100}
                  step={1}
                  value={margin}
                  onInput={(v) => override({ margin: v })}
                />
                <Segmented
                  label="Path precision (decimals)"
                  // small outputs need more than 3
                  options={[
                    { value: "auto" as const, label: "Auto" },
                    ...Array.from({ length: Math.max(3, finest, precision ?? 0) + 1 }, (_, d) => ({
                      value: d,
                      label: String(d),
                      disabled: d > finest,
                      title: d > finest ? "No stroke is that precise" : undefined,
                    })),
                  ]}
                  value={precision ?? "auto"}
                  onPick={(v) => override({ precision: v === "auto" ? null : v })}
                />
                <div class="colors">
                  <div class="colors-head">
                    <span>Colors</span>
                    <Switch
                      label="Light/Dark"
                      title="Viewers in dark mode see the dark colors"
                      on={darkMode}
                      onChange={(v) => override({ darkMode: v })}
                    />
                  </div>
                  <div class="swatches">
                    <SplitSwatch
                      label="Background"
                      light={{
                        value: background,
                        onPick: (v) => override({ background: v }),
                        onClear: () => override({ background: null }),
                      }}
                      dark={
                        dark && {
                          value: dark.background,
                          onPick: (v) => override({ darkBackground: v }),
                          onClear: () => override({ darkBackground: null }),
                        }
                      }
                    />
                    <span class="divider" />
                    {drawnColors.map((c, i) => (
                      <SplitSwatch
                        key={c}
                        label={`Stroke color ${i + 1}`}
                        light={{
                          value: lightColor(c),
                          onPick: (v) => override({ light: { ...light, [c]: v } }),
                        }}
                        dark={
                          dark && {
                            value: dark.colors[c],
                            onPick: (v) => override({ dark: { ...overrides.dark, [c]: v } }),
                          }
                        }
                      />
                    ))}
                    {darkMode && (
                      <button
                        class="compute ghost"
                        title="Compute dark colors: dark strokes turn light, a light background turns dark"
                        aria-label="Compute dark colors"
                        disabled={computed}
                        onClick={() => override(computedDark)}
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
                          stroke-linejoin="round"
                        >
                          <path d="m21.64 3.64-1.28-1.28a1.21 1.21 0 0 0-1.72 0L2.36 18.64a1.21 1.21 0 0 0 0 1.72l1.28 1.28a1.2 1.2 0 0 0 1.72 0L21.64 5.36a1.2 1.2 0 0 0 0-1.72" />
                          <path d="m14 7 3 3M5 6v4M19 14v4M10 2v2M7 8H3M21 16h-4M11 3H9" />
                        </svg>
                      </button>
                    )}
                  </div>
                </div>
                <button class="reset" onClick={() => (store.overrides.value = NO_OVERRIDES)}>
                  Reset drawing settings
                </button>
              </Row>
              <Row
                label="Animation"
                summary={play === "off" ? "off" : `${play} at ${speed}x`}
                {...row("animation")}
              >
                <Segmented
                  ariaLabel="Animation"
                  options={[
                    { value: "off" as const, label: "Off" },
                    { value: "once" as const, label: "Once" },
                    { value: "loop" as const, label: "Loop" },
                  ]}
                  value={play}
                  onPick={(v) => set({ play: v })}
                />
                {play !== "off" && (
                  <>
                    <Segmented
                      label="Playback speed"
                      options={SPEEDS.map((v) => ({ value: v, label: `${v}x` }))}
                      value={speed}
                      onPick={(v) => set({ speed: v })}
                    />
                    <TimeSlider label="Start delay" ms={delay} onInput={(v) => set({ delay: v })} />
                    {play === "loop" && (
                      <>
                        <TimeSlider label="End hold" ms={hold} onInput={(v) => set({ hold: v })} />
                        <TimeSlider
                          label="Reset duration"
                          ms={reset}
                          onInput={(v) => set({ reset: v })}
                        />
                      </>
                    )}
                  </>
                )}
                <button class="reset" onClick={() => setSettings(DEFAULTS)}>
                  Reset animation settings
                </button>
              </Row>
              {play !== "off" && (
                <Row
                  label="Advanced"
                  summary={method === "smil" ? "SMIL" : "CSS"}
                  {...row("advanced")}
                >
                  <Segmented
                    label="Animation method"
                    options={[
                      { value: "smil" as const, label: "SMIL" },
                      { value: "css" as const, label: "CSS" },
                    ]}
                    value={method}
                    onPick={(v) => set({ method: v })}
                    hint={
                      method === "smil"
                        ? "Maximum compatibility with legacy browsers and other SVG renderers."
                        : "Requires a modern browser (>=2024)."
                    }
                  />
                  <Segmented
                    label="Timing tolerance (ms)"
                    options={TIMING_TOLERANCES.map((v) => ({
                      value: v,
                      label: v === "constant" ? "∞" : String(v),
                    }))}
                    value={settings.timingTolerance}
                    onPick={(v) => set({ timingTolerance: v })}
                  />
                  <TimeSlider
                    label="Max pause between strokes"
                    ms={settings.maxPause}
                    onInput={(v) => set({ maxPause: v })}
                  />
                  <Switch
                    label="Respect reduced motion"
                    on={settings.respectReducedMotion}
                    onChange={(v) => set({ respectReducedMotion: v })}
                  />
                </Row>
              )}
            </section>
            <div class="download">
              <p class="sizes">
                {formatSize(bytes(exported.svg))} raw,{" "}
                {gzipped === null ? "…" : formatSize(gzipped)} gzipped
              </p>
              <button class="primary" onClick={download}>
                Download
              </button>
            </div>
          </div>
        </div>
      )}
    </dialog>
  );
}

// null while computing
function useGzipBytes(text: string): number | null {
  const [size, setSize] = useState<number | null>(null);
  useEffect(() => {
    let current = true;
    setSize(null);
    gzipBytes(text).then((n) => {
      if (current) setSize(n);
    });
    return () => {
      current = false;
    };
  }, [text]);
  return size;
}

const bytes = (text: string) => new Blob([text]).size;
const formatSize = (n: number) => (n < 1024 ? `${n} B` : `${(n / 1024).toFixed(1)} KB`);

async function gzipBytes(text: string): Promise<number> {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"));
  return (await new Response(stream).arrayBuffer()).byteLength;
}
