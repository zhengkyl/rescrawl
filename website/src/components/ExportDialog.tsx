import { useSignal } from "@preact/signals";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import { blotTransition } from "../blot";
import { useApp } from "../context";
import { download } from "../download";
import {
  DEFAULT_TITLE,
  type ExportOverrides,
  NO_OVERRIDES,
  overrides,
  stem,
} from "../exportOverrides";
import { encodePng, exportFrames, type Frames } from "../exportFrames";
import { type DarkColors, type ExportOptions, exportSvg, inkBounds } from "../exportSvg";
import { usePlayhead } from "../hooks/usePlayhead";
import { curveKnobs, outlineKnobs, strokeCurve } from "../ink";
import { savedSignal } from "../storage";
import { useStrokes } from "../strokeStore";
import { Segmented, Slider, Switch } from "./Controls";
import { CopyButton, type Format, FormatMenu, Size } from "./ExportControls";
import { CanvasFrame, Preview, SvgFrame, highlight } from "./ExportPreview";
import { ExportTimeline, PhaseFields, type PhaseName } from "./ExportTimeline";
import { Icon } from "./Icon";
import { SwatchMenu } from "./Swatches";

// animation only, but for the format
type Settings = Omit<
  ExportOptions,
  "width" | "height" | "margin" | "background" | "colors" | "dark" | "precision"
> & { format: Format };
const DEFAULTS: Settings = {
  format: "svg",
  maxPause: 2000,
  play: "loop",
  speed: 1,
  delay: 1000,
  hold: 5000,
  reset: 1000,
  ghost: 0,
  timingTolerance: 25,
  method: "smil",
  respectReducedMotion: true,
};
const settings = savedSignal("rescrawl-export-6", DEFAULTS);
const SPEEDS = [1, 2, 4, 8];
const TIMING_TOLERANCES = [0, 25, 50, 100, "constant"] as const;
const METHOD_HINTS = {
  smil: "Maximum compatibility with legacy browsers and other SVG renderers.",
  css: "Requires a modern browser (>=2024).",
};

type Tab = "image" | "timing" | "svg";
const TABS: Record<Tab, string> = { image: "Image", timing: "Timing", svg: "SVG" };
const RESET_LABELS: Record<Tab, string> = {
  image: "Reset image settings",
  timing: "Reset timing settings",
  svg: "Reset SVG settings",
};
// a ring that fades, on the setting of a phase
const FLASH: Keyframe[] = [
  { outline: "2px solid var(--accent)", outlineOffset: "2px" },
  { outline: "2px solid transparent", outlineOffset: "2px" },
];

const SUN = (
  <Icon>
    <circle cx="12" cy="12" r="4.5" fill="currentColor" />
    <path
      stroke-width="2"
      d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8"
    />
  </Icon>
);
const MOON = (
  <Icon>
    <path fill="currentColor" d="M20.5 14.5A8.5 8.5 0 1 1 9.5 3.5a8 8 0 0 0 11 11z" />
  </Icon>
);

export function ExportDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { selected } = useApp();
  const curveOptions = curveKnobs.value;
  const outlineOptions = outlineKnobs.value;
  const store = useStrokes();
  const all = store.strokes.value;
  const ref = useRef<HTMLDialogElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const set = (patch: Partial<Settings>) => (settings.value = { ...settings.value, ...patch });
  const { format, play, speed, delay, hold, reset, maxPause, ghost, method } = settings.value;
  const svg = format === "svg";
  const animated = svg && play !== "none";
  const loop = animated && play === "loop";
  const { size, margin, precision, background, darkMode, light, title, fileName } = overrides.value;
  const titleStem = stem(title, DEFAULT_TITLE);
  const override = (patch: Partial<ExportOverrides>) => {
    overrides.value = { ...overrides.value, ...patch };
  };
  const [scope, setScope] = useState<"all" | "selected">("all");
  const [view, setView] = useState<"preview" | "code">("preview");
  const [page, setPage] = useState<"light" | "dark">("light");
  const [locked, setLocked] = useState(true);
  const [tab, setTab] = useState<Tab>("image");
  // a new object for each press, to flash again
  const [flash, setFlash] = useState<{ phase: PhaseName } | null>(null);
  const tabs = [
    "image" as const,
    ...(animated ? ["timing" as const] : []),
    ...(svg ? ["svg" as const] : []),
  ];
  const shown = tabs.includes(tab) ? tab : "image";

  const strokes = useMemo(
    () => (scope === "selected" && selected.length > 0 ? selected.map((i) => all[i]) : all),
    [all, scope, selected],
  );
  const drawnColors = useMemo(() => [...new Set(strokes.map((s) => s.color))], [strokes]);
  const lightColor = (drawn: string) => light[drawn] ?? drawn;
  // a PNG holds one scheme
  const dark = useMemo<DarkColors | null>(() => {
    if (!svg || !darkMode) return null;
    const { dark, darkBackground = background } = overrides.value;
    return {
      background: darkBackground,
      colors: Object.fromEntries(drawnColors.map((c) => [c, dark[c] ?? lightColor(c)])),
    };
  }, [overrides.value, drawnColors, svg]);
  // the curves as drawn on the canvas
  const curves = useMemo(
    () => (open ? strokes.map((s) => strokeCurve(s, curveOptions)) : null),
    [open, strokes, curveOptions],
  );
  const ink = useMemo(
    () => (curves ? inkBounds(strokes, curves, outlineOptions) : null),
    [curves, outlineOptions],
  );
  const out = size ?? {
    width: Math.max(1, Math.ceil(ink?.width ?? 0)),
    height: Math.max(1, Math.ceil(ink?.height ?? 0)),
  };
  const exported = useMemo(() => {
    if (curves == null || !svg) return null;
    const { width, height } = out;
    return exportSvg(strokes, curves, outlineOptions, {
      ...settings.value,
      width,
      height,
      margin,
      background,
      colors: light,
      dark,
      precision,
    });
  }, [curves, outlineOptions, settings.value, overrides.value, dark, out.width, out.height]);
  const frames = useMemo(() => {
    if (curves == null || format !== "png") return null;
    return exportFrames(strokes, curves, outlineOptions, {
      ...settings.value,
      play: "none",
      width: out.width,
      height: out.height,
      margin,
      background,
      colors: light,
    });
  }, [curves, outlineOptions, settings.value, margin, background, light, out.width, out.height]);
  const finest = exported?.finest ?? 0;
  const code = useMemo(() => (exported ? highlight(exported.svg) : null), [exported]);
  const gzipped = useGzipBytes(exported?.svg ?? "");

  const duration = useSignal(0);
  const clock = usePlayhead(duration, loop);
  useEffect(() => {
    duration.value = exported?.duration ?? 0;
  }, [exported]);
  const pngBytes = usePngBytes(frames);

  // before paint, the content is already gone
  useLayoutEffect(() => {
    const dialog = ref.current!;
    if (open) {
      // export the selection when there is one
      setScope(selected.length > 0 ? "selected" : "all");
      setTab(animated ? "timing" : "image");
    }
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  }, [open]);

  // after the duration's effect, so it plays to the new end
  useEffect(() => {
    if (open) {
      clock.seek(0);
      clock.startPlayback();
    } else clock.pause();
  }, [open, format]);

  useEffect(() => {
    if (flash == null) return;
    const target = panelRef.current?.querySelector(`[data-flash="${flash.phase}"]`);
    if (target == null) return;
    target.scrollIntoView({ block: "nearest" });
    target.animate(FLASH, { duration: 1200, easing: "ease-in" });
  }, [flash]);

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

  function resetTab() {
    if (shown === "image") override({ ...NO_OVERRIDES, precision, title, fileName });
    else if (shown === "timing") {
      const { speed, maxPause, ghost, delay, hold, reset } = DEFAULTS;
      set({ speed, maxPause, ghost, delay, hold, reset });
    } else {
      const { method, timingTolerance, respectReducedMotion } = DEFAULTS;
      set({ method, timingTolerance, respectReducedMotion });
      override({ precision: NO_OVERRIDES.precision });
    }
  }

  function save() {
    const name = `${stem(fileName, titleStem)}.${format}`;
    if (exported) download(name, "image/svg+xml", exported.svg);
    else if (frames) {
      encodePng(frames).then((png) => download(name, "image/png", png));
    }
  }

  // one in the top bar on a phone, one in the panel's
  // bar elsewhere; style.css shows one
  const close = () => (
    <button class="close ghost" onClick={onClose} aria-label="Close">
      <Icon>
        <path d="M6 6l12 12M18 6 6 18" />
      </Icon>
    </button>
  );
  const codeToggle = (
    <button
      class="code-toggle"
      aria-pressed={view === "code"}
      title="Code"
      aria-label="Code"
      onClick={() => setView(view === "code" ? "preview" : "code")}
    >
      <Icon>
        <path d="m8 7-5 5 5 5M16 7l5 5-5 5" />
      </Icon>
    </button>
  );

  return (
    <dialog
      id="export-dialog"
      aria-label="Export"
      ref={ref}
      onClose={onClose}
      // the backdrop
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
    >
      {curves && (
        <div class="export-content">
          <div class="export-format">
            <FormatMenu value={format} onPick={(next) => set({ format: next })} />
            {close()}
            {svg && (
              <>
                <span aria-hidden="true">Animation</span>
                <Segmented
                  ariaLabel="Animation"
                  options={[
                    { value: "none" as const, label: "None" },
                    { value: "once" as const, label: "Once" },
                    { value: "loop" as const, label: "Loop" },
                  ]}
                  value={play}
                  onPick={(next) => {
                    if (!animated) setTab("timing");
                    set({ play: next });
                  }}
                />
              </>
            )}
          </div>
          <div class={`export-main ${view === "preview" || !exported ? page : ""}`}>
            {view === "preview" || !exported ? (
              <div class="export-preview">
                <Preview
                  width={out.width}
                  height={out.height}
                  raster={frames != null}
                  start={exported && codeToggle}
                  frame={
                    exported ? (
                      <SvgFrame
                        exported={exported}
                        dark={page === "dark"}
                        elapsed={clock.elapsed}
                      />
                    ) : (
                      frames && <CanvasFrame frames={frames} />
                    )
                  }
                >
                  <Segmented
                    ariaLabel="Preview page"
                    options={[
                      { value: "light" as const, label: "Light page", icon: SUN },
                      { value: "dark" as const, label: "Dark page", icon: MOON },
                    ]}
                    value={page}
                    onPick={(next, button) => {
                      if (next !== page) blotTransition(button, () => setPage(next));
                    }}
                  />
                  {close()}
                </Preview>
                {exported?.timeline && (
                  <ExportTimeline
                    clock={clock}
                    timeline={exported.timeline}
                    loop={loop}
                    onPhase={(phase) => {
                      setTab("timing");
                      setFlash({ phase });
                    }}
                  />
                )}
              </div>
            ) : (
              <div class="export-code">
                <div class="preview-bar">
                  {codeToggle}
                  <div class="end">
                    <CopyButton text={exported.svg} />
                    {close()}
                  </div>
                </div>
                <pre>
                  <code>{code}</code>
                </pre>
              </div>
            )}
          </div>
          <div class="export-settings">
            <div class="tabs" role="tablist" aria-label="Settings">
              {tabs.map((t) => (
                <button
                  key={t}
                  id={`export-tab-${t}`}
                  class="ghost"
                  role="tab"
                  aria-selected={t === shown}
                  aria-controls="export-tab-panel"
                  onClick={() => setTab(t)}
                >
                  {TABS[t]}
                </button>
              ))}
            </div>
            <div
              class="tab-panel"
              id="export-tab-panel"
              role="tabpanel"
              aria-labelledby={`export-tab-${shown}`}
              ref={panelRef}
            >
              {shown === "image" && (
                <>
                  {selected.length > 0 && (
                    <Segmented
                      label="Strokes"
                      options={[
                        { value: "all" as const, label: "All" },
                        { value: "selected" as const, label: `Selected (${selected.length})` },
                      ]}
                      value={scope}
                      onPick={setScope}
                    />
                  )}
                  <Size
                    width={out.width}
                    height={out.height}
                    auto={size == null}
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
                  <div class="colors">
                    <div class="colors-head">
                      <span>Colors</span>
                      {svg && (
                        <Switch
                          label="Light/Dark"
                          title="Viewers in dark mode see the dark colors"
                          on={darkMode}
                          onChange={(v) => override({ darkMode: v })}
                        />
                      )}
                    </div>
                    {dark && <span class="scheme">Light</span>}
                    <div class="swatches">
                      <SwatchMenu
                        label="Background"
                        value={background}
                        onPick={(v) => override({ background: v })}
                        onClear={() => override({ background: null })}
                      />
                      <span class="divider" />
                      <div class="strokes">
                        {drawnColors.map((c, i) => (
                          <SwatchMenu
                            key={c}
                            label={`Stroke color ${i + 1}`}
                            value={lightColor(c)}
                            onPick={(v) => override({ light: { ...light, [c]: v } })}
                          />
                        ))}
                      </div>
                    </div>
                    {dark && (
                      <>
                        <span class="scheme">Dark</span>
                        <div class="swatches">
                          <SwatchMenu
                            label="Background in dark mode"
                            value={dark.background}
                            onPick={(v) => override({ darkBackground: v })}
                            onClear={() => override({ darkBackground: null })}
                          />
                          <span class="divider" />
                          <div class="strokes">
                            {drawnColors.map((c, i) => (
                              <SwatchMenu
                                key={c}
                                label={`Stroke color ${i + 1} in dark mode`}
                                value={dark.colors[c]}
                                onPick={(v) =>
                                  override({ dark: { ...overrides.value.dark, [c]: v } })
                                }
                              />
                            ))}
                          </div>
                        </div>
                      </>
                    )}
                  </div>
                </>
              )}
              {shown === "timing" && (
                <>
                  <div data-flash="drawing">
                    <Segmented
                      label="Playback speed"
                      options={SPEEDS.map((v) => ({ value: v, label: `${v}x` }))}
                      value={speed}
                      onPick={(v) => set({ speed: v })}
                    />
                  </div>
                  <PhaseFields
                    delay={delay}
                    hold={hold}
                    reset={reset}
                    loop={loop}
                    onPhase={(phase, ms) => set({ [phase]: ms })}
                  />
                  <Slider
                    label="Max pause between strokes (s)"
                    min={0}
                    max={10}
                    step={0.1}
                    decimals={1}
                    value={maxPause / 1000}
                    onInput={(s) => set({ maxPause: Math.round(s * 1000) })}
                  />
                  <div class="with-hint">
                    <Slider
                      label="Ghost stroke opacity (%)"
                      min={0}
                      max={50}
                      step={1}
                      value={Math.round(ghost * 100)}
                      onInput={(v) => set({ ghost: v / 100 })}
                    />
                    <p class="hint">Shows a faint copy of the finished drawing.</p>
                  </div>
                </>
              )}
              {shown === "svg" && (
                <>
                  {animated && (
                    <Segmented
                      label="Animation method"
                      options={[
                        { value: "smil" as const, label: "SMIL" },
                        { value: "css" as const, label: "CSS" },
                      ]}
                      value={method}
                      onPick={(v) => set({ method: v })}
                      hint={METHOD_HINTS[method]}
                    />
                  )}
                  <Segmented
                    label="Path precision (decimals)"
                    // small outputs need more than 3
                    options={[
                      { value: "auto" as const, label: "Auto" },
                      ...Array.from(
                        { length: Math.max(3, finest, precision ?? 0) + 1 },
                        (_, d) => ({
                          value: d,
                          label: String(d),
                          disabled: d > finest,
                          title: d > finest ? "No stroke is that precise" : undefined,
                        }),
                      ),
                    ]}
                    value={precision ?? "auto"}
                    onPick={(v) => override({ precision: v === "auto" ? null : v })}
                  />
                  {animated && (
                    <>
                      <Segmented
                        label="Timing tolerance (ms)"
                        options={TIMING_TOLERANCES.map((v) => ({
                          value: v,
                          label: v === "constant" ? "∞" : String(v),
                        }))}
                        value={settings.value.timingTolerance}
                        onPick={(v) => set({ timingTolerance: v })}
                      />
                      <Switch
                        label="Respect reduced motion"
                        on={settings.value.respectReducedMotion}
                        onChange={(v) => set({ respectReducedMotion: v })}
                      />
                    </>
                  )}
                </>
              )}
              <button class="reset" onClick={resetTab}>
                {RESET_LABELS[shown]}
              </button>
            </div>
            <div class="download">
              <p class="sizes">
                {exported ? (
                  <>
                    {formatSize(bytes(exported.svg))} raw ·{" "}
                    {gzipped == null ? "…" : formatSize(gzipped)} gzipped
                  </>
                ) : (
                  frames && (pngBytes == null ? "…" : formatSize(pngBytes))
                )}
              </p>
              <div class="save">
                <label class="field">
                  <input
                    type="text"
                    value={fileName}
                    placeholder={titleStem}
                    aria-label="File name"
                    spellcheck={false}
                    onInput={(e) => override({ fileName: e.currentTarget.value })}
                  />
                  <span aria-hidden="true">.{format}</span>
                </label>
                <button class="primary" onClick={save}>
                  Download
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </dialog>
  );
}

// null while encoding
function usePngBytes(frames: Frames | null): number | null {
  const [size, setSize] = useState<number | null>(null);
  useEffect(() => {
    let current = true;
    setSize(null);
    if (frames == null) return;
    encodePng(frames).then((png) => {
      if (current) setSize(png.size);
    });
    return () => {
      current = false;
    };
  }, [frames]);
  return size;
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
