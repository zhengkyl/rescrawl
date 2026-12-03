import { useSignal } from "@preact/signals";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { useApp } from "../context";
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
import { ColorTable, CopyButton, Row, Size } from "./ExportControls";
import { Preview, highlight } from "./ExportPreview";
import { Timeline } from "./Timeline";

// Options set in the dialog. maxPause, size, precision and dark colors are tracked
// separately.
type Settings = Omit<ExportOptions, "maxPause" | "width" | "height" | "precision" | "dark">;
const DEFAULTS: Settings = {
  margin: 0,
  play: "loop",
  speed: 1,
  delay: 1000,
  hold: 5000,
  reset: 1000,
  timingTolerance: 25,
  method: "smil",
  respectReducedMotion: true,
  background: null,
  colors: {},
};
const SPEEDS = [1, 2, 4, 8];
// ms; Infinity plays each stroke at constant speed
const TIMING_TOLERANCES = [0, 25, 50, 100, Infinity];

// Animation row summary: "off", or the play mode and speed, such as "loop at 2x". The times
// would be cut off in the row's width.
function animationSummary(o: Settings): string {
  return o.play === "off" ? "off" : `${o.play} at ${o.speed}x`;
}

// Colors row summary, such as "transparent, 2 colors, dark", where "dark" means dark mode
// is on; "dark mode" would be cut off in the row's width
function colorsSummary(background: string | null, strokeColors: number, darkMode: boolean) {
  const parts = [
    background ?? "transparent",
    `${strokeColors} ${strokeColors === 1 ? "color" : "colors"}`,
  ];
  if (darkMode) parts.push("dark");
  return parts.join(", ");
}

// Advanced row summary, such as "SMIL, 2 decimals"; the method shows when animating
function advancedSummary(o: Settings, decimals: number): string {
  const parts = [`${decimals} ${decimals === 1 ? "decimal" : "decimals"}`];
  if (o.play !== "off") parts.unshift(o.method === "smil" ? "SMIL" : "CSS");
  return parts.join(", ");
}

// Times are set in seconds in 0.1 s steps and kept in ms. The timing sliders share one range
// so their scales line up.
const TIME_MAX = 10;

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
      max={TIME_MAX}
      step={0.1}
      decimals={1}
      value={ms / 1000}
      onInput={(s) => onInput(Math.round(s * 1000))}
    />
  );
}

// dark colors picked by hand or computed; missing means use the light color
type DarkPicks = { background?: string | null; colors: Record<string, string> };

type Saved = Pick<Settings, "play" | "method" | "respectReducedMotion"> & {
  darkMode: boolean;
  pause: number | null;
};
const SAVED_DEFAULTS: Saved = {
  play: DEFAULTS.play,
  method: DEFAULTS.method,
  respectReducedMotion: DEFAULTS.respectReducedMotion,
  darkMode: false,
  pause: null,
};
const EXPORT_STORAGE_KEY = "rescrawl-export-1";

export function ExportDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { inkOptions, replay, tool, selected } = useApp();
  const all = useStrokes().strokes.value;
  const ref = useRef<HTMLDialogElement>(null);
  const [initial] = useState(() => loadObj(EXPORT_STORAGE_KEY, SAVED_DEFAULTS));
  const [settings, setSettings] = useState<Settings>({
    ...DEFAULTS,
    play: initial.play,
    method: initial.method,
    respectReducedMotion: initial.respectReducedMotion,
  });
  const set = (patch: Partial<Settings>) => setSettings((s) => ({ ...s, ...patch }));
  // null means each stroke's natural decimals
  const [precision, setPrecision] = useState<number | null>(null);
  // null means replay's longest pause
  const [pause, setPause] = useState(initial.pause);
  const [scope, setScope] = useState<"all" | "selected">("all");
  const [tab, setTab] = useState<"preview" | "code">("preview");
  const [scheme, setScheme] = useState<"light" | "dark">("light");
  // Output size; null means the ink's size rounded up to whole px. The margin is left out so
  // changing it scales the drawing and keeps the size.
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const [locked, setLocked] = useState(true);
  // width over height while locked, taken at the first edit after locking
  const [aspect, setAspect] = useState<number | null>(null);
  // which collapsed rows are open
  const [rows, setRows] = useState({
    animation: true,
    colors: false,
    size: false,
    advanced: false,
  });
  const row = (name: keyof typeof rows) => ({
    open: rows[name],
    onToggle: (open: boolean) => setRows((r) => ({ ...r, [name]: open })),
  });
  const [darkMode, setDarkMode] = useState(initial.darkMode);
  const [darkPicks, setDarkPicks] = useState<DarkPicks>({ colors: {} });
  const { margin, play, delay, speed, hold, reset, method, background, colors } = settings;
  const saved: Saved = {
    play,
    method,
    respectReducedMotion: settings.respectReducedMotion,
    darkMode,
    pause,
  };
  useEffect(() => saveObj(EXPORT_STORAGE_KEY, saved), Object.values(saved));

  // as in ZoomControl, the selection is used while the select tool is active
  const picked = tool === "select" ? selected.filter((i) => i < all.length) : [];
  const strokes = useMemo(
    () => (scope === "selected" && picked.length > 0 ? picked.map((i) => all[i]) : all),
    [all, scope, picked.join()],
  );
  const maxPause = pause ?? replay.value.maxPause;
  // stroke colors in the order they were first drawn
  const drawnColors = useMemo(() => [...new Set(strokes.map((s) => s.color))], [strokes]);
  const lightColor = (drawn: string) => colors[drawn] ?? drawn;
  // a dark color not picked uses its light color
  const dark = useMemo<DarkColors | null>(() => {
    if (!darkMode) return null;
    return {
      background: darkPicks.background === undefined ? background : darkPicks.background,
      colors: Object.fromEntries(drawnColors.map((c) => [c, darkPicks.colors[c] ?? lightColor(c)])),
    };
  }, [darkMode, darkPicks, background, colors, drawnColors]);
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
    return exportSvg(strokes, fitted, { ...settings, maxPause, dark, precision, width, height });
  }, [fitted, settings, maxPause, dark, precision, out.width, out.height]);
  // natural decimals depend on the output size, so the picked precision can exceed them
  const finest = exported?.finest ?? 0;
  const decimals = Math.min(precision ?? finest, finest);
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

  // a different set of strokes starts from its natural size
  useEffect(() => {
    setSize(null);
    setAspect(null);
  }, [strokes]);

  // `v` is NaN while the field is empty
  function resize(axis: "width" | "height", v: number) {
    if (Number.isNaN(v) || v < 1) return;
    const ratio = aspect ?? out.width / out.height;
    if (locked) setAspect(ratio);
    if (axis === "width") {
      setSize({ width: v, height: locked ? Math.max(1, Math.round(v / ratio)) : out.height });
    } else {
      setSize({ width: locked ? Math.max(1, Math.round(v * ratio)) : out.width, height: v });
    }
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
      // clicks on the dialog element itself land on the backdrop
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
              <Row label="Animation" summary={animationSummary(settings)} {...row("animation")}>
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
              </Row>
              <Row
                label="Colors"
                summary={colorsSummary(background, drawnColors.length, darkMode)}
                {...row("colors")}
              >
                <ColorTable
                  background={background}
                  strokes={drawnColors.map(lightColor)}
                  dark={
                    dark && {
                      background: dark.background,
                      strokes: drawnColors.map((c) => dark.colors[c]),
                    }
                  }
                  onBackground={(v) => set({ background: v })}
                  onStroke={(i, v) => set({ colors: { ...colors, [drawnColors[i]]: v } })}
                  onDarkBackground={(v) => setDarkPicks({ ...darkPicks, background: v })}
                  onDarkStroke={(i, v) =>
                    setDarkPicks({
                      ...darkPicks,
                      colors: { ...darkPicks.colors, [drawnColors[i]]: v },
                    })
                  }
                />
                <Switch label="Dark mode" on={darkMode} onChange={setDarkMode} />
                {darkMode && (
                  <div class="dark-actions">
                    <button
                      onClick={() =>
                        setDarkPicks({
                          background: background === null ? null : darkBackground(background),
                          colors: Object.fromEntries(
                            drawnColors.map((c) => [c, darkStroke(lightColor(c))]),
                          ),
                        })
                      }
                    >
                      Compute dark colors
                    </button>
                    <p class="hint">
                      Viewers in dark mode see the dark colors, which start the same as the light
                      ones. Computing them turns dark strokes light and a light background dark.
                    </p>
                  </div>
                )}
                {(Object.keys(colors).length > 0 ||
                  darkPicks.background !== undefined ||
                  Object.keys(darkPicks.colors).length > 0) && (
                  <button
                    onClick={() => {
                      set({ colors: {} });
                      setDarkPicks({ colors: {} });
                    }}
                  >
                    Reset stroke and dark colors
                  </button>
                )}
              </Row>
              <Row
                label="Size"
                summary={`${out.width} × ${out.height} px, ${margin} px margin`}
                {...row("size")}
              >
                <Size
                  width={out.width}
                  height={out.height}
                  locked={locked}
                  onResize={resize}
                  onLock={() => {
                    setLocked(!locked);
                    setAspect(null);
                  }}
                />
                <Slider
                  label="Margin (px)"
                  min={0}
                  max={100}
                  step={1}
                  value={margin}
                  onInput={(v) => set({ margin: v })}
                />
              </Row>
              <Row
                label="Advanced"
                summary={advancedSummary(settings, decimals)}
                {...row("advanced")}
              >
                {play !== "off" && (
                  <>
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
                    <Switch
                      label="Respect reduced motion"
                      on={settings.respectReducedMotion}
                      onChange={(v) => set({ respectReducedMotion: v })}
                    />
                    <TimeSlider
                      label="Max pause between strokes"
                      ms={maxPause}
                      onInput={setPause}
                    />
                    <Segmented
                      label="Timing tolerance (ms)"
                      options={TIMING_TOLERANCES.map((v) => ({
                        value: v,
                        label: v === Infinity ? "∞" : String(v),
                      }))}
                      value={settings.timingTolerance}
                      onPick={(v) => set({ timingTolerance: v })}
                    />
                  </>
                )}
                <Segmented
                  label="Path precision (decimals)"
                  // 0 to 3, or to the finest strokes' decimals when an output smaller than the
                  // drawing needs more
                  options={Array.from({ length: Math.max(3, finest) + 1 }, (_, d) => ({
                    value: d,
                    label: String(d),
                    // no stroke has that many decimals
                    disabled: d > finest,
                    title: d > finest ? "No stroke is that precise" : undefined,
                  }))}
                  value={decimals}
                  onPick={setPrecision}
                />
              </Row>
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

// Gzipped size of `text`, null while it is computed. Results for text that has since
// changed are dropped.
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
// bytes under 1 KB, otherwise KB with one decimal
const formatSize = (n: number) => (n < 1024 ? `${n} B` : `${(n / 1024).toFixed(1)} KB`);

async function gzipBytes(text: string): Promise<number> {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"));
  return (await new Response(stream).arrayBuffer()).byteLength;
}
