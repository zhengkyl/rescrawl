import { type Signal, useSignal } from "@preact/signals";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import { blotTransition } from "../blot";
import { useApp } from "../context";
import { download } from "../download";
import { type Encoded, encodeGif, encodeMp4 } from "../encode";
import { encodePng, exportFrames, type Frames } from "../exportFrames";
import {
  DEFAULT_TITLE,
  type ExportOverrides,
  NO_OVERRIDES,
  overrides,
  stem,
} from "../exportOverrides";
import type { DarkColors, ExportOptions, Timeline } from "../exportPlan";
import { exportSvg } from "../exportSvg";
import { inkBounds } from "../hitTest";
import { useNarrow } from "../hooks/useNarrow";
import { usePlayhead } from "../hooks/usePlayhead";
import { savedSignal } from "../storage";
import type { Stroke } from "../stroke";
import { useStrokes } from "../strokeStore";
import { Segmented, Slider, Switch } from "./Controls";
import { Dialog } from "./Drawer";
import { CopyButton, type Format, FormatMenu, Size } from "./ExportControls";
import { CanvasFrame, highlight, Preview, SvgFrame, VideoFrame } from "./ExportPreview";
import { ExportTimeline, PhaseFields, type PhaseName } from "./ExportTimeline";
import { Icon } from "./Icon";
import { SwatchMenu } from "./Swatches";
import "./exportDialog.css";

// animation only, but for the format
// `loop`: for "draw", a boil always does
type Settings = Omit<
  ExportOptions,
  "play" | "width" | "height" | "margin" | "background" | "colors" | "dark" | "precision"
> & {
  format: Format;
  animation: "none" | "draw" | "boil";
  loop: boolean;
  gifFps: number;
  mp4Fps: number;
};
const DEFAULTS: Settings = {
  format: "svg",
  gifFps: 25,
  mp4Fps: 30,
  animation: "draw",
  loop: true,
  maxPause: 2000,
  speed: 1,
  delay: 1000,
  hold: 5000,
  reset: 1500,
  resetAs: "rewind",
  ghost: 0,
  boilAmount: 0.5,
  boilSpeed: 8,
  boilLength: 4000,
  timingTolerance: 25,
  method: "smil",
  respectReducedMotion: true,
};
const settings = savedSignal("rescrawl-export-7", DEFAULTS);
const SPEEDS = [1, 2, 4, 8];
// GIF delays come in 10 ms steps
const FRAME_RATES = { gif: [10, 20, 25, 50], mp4: [24, 30, 60] };
const BOIL_SPEEDS = [4, 6, 8, 12];
const TIMING_TOLERANCES = [0, 25, 50, 100, "constant"] as const;
const METHOD_HINTS = {
  smil: "Maximum compatibility with legacy browsers and other SVG renderers.",
  css: "Requires a modern browser (>=2024).",
};

type Tab = "image" | "timing" | "boil" | "svg";
const TABS: Record<Tab, string> = { image: "Image", timing: "Timing", boil: "Boil", svg: "SVG" };
// an animation's own settings
const ANIMATION_TABS = { none: "image", draw: "timing", boil: "boil" } as const;
const RESET_LABELS: Record<Tab, string> = {
  image: "Reset image settings",
  timing: "Reset timing settings",
  boil: "Reset boil settings",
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
  const selection = useApp().selection.value;
  const store = useStrokes();
  const all = store.strokes.value;
  const narrow = useNarrow();
  const panelRef = useRef<HTMLDivElement>(null);
  const set = (patch: Partial<Settings>) => (settings.value = { ...settings.value, ...patch });
  const { format, speed, delay, hold, reset, maxPause, ghost, method } = settings.value;
  const svg = format === "svg";
  // the formats that always play
  const moving = format === "gif" || format === "mp4";
  const picked = settings.value.animation;
  const animation = svg ? picked : moving ? (picked === "none" ? "draw" : picked) : "none";
  const animated = animation !== "none";
  const draws = animation === "draw";
  const boils = animation === "boil";
  const loop = boils || settings.value.loop;
  const play = !draws ? animation : loop ? "loop" : "once";
  const frameRate = format === "gif" ? settings.value.gifFps : settings.value.mp4Fps;
  // one frame for each drawing
  const fps = boils ? settings.value.boilSpeed : frameRate;
  const { size, margin, precision, background, darkMode, light, title, fileName } = overrides.value;
  // MP4 frames are opaque, white when unset
  const fill = format === "mp4" ? (background ?? "#ffffff") : background;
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
    ...(draws ? ["timing" as const] : []),
    ...(boils ? ["boil" as const] : []),
    ...(svg ? ["svg" as const] : []),
  ];
  const shown = tabs.includes(tab) ? tab : "image";

  const strokes = useMemo(
    () => (scope === "selected" && selection.length > 0 ? selection : all),
    [all, scope, selection],
  );
  const drawnColors = useMemo(() => [...new Set(strokes.map((s) => s.color))], [strokes]);
  const lightColor = (drawn: string) => light[drawn] ?? drawn;
  // a raster file holds one scheme
  const dark = useMemo<DarkColors | null>(() => {
    if (!svg || !darkMode) return null;
    const { dark, darkBackground = background } = overrides.value;
    return {
      background: darkBackground,
      colors: Object.fromEntries(drawnColors.map((c) => [c, dark[c] ?? lightColor(c)])),
    };
  }, [overrides.value, drawnColors, svg]);
  const ink = useMemo(
    () => (open && strokes.length > 0 ? inkBounds(strokes) : null),
    [open, strokes],
  );
  const out = size ?? {
    width: Math.max(1, Math.ceil(ink == null ? 0 : ink.x1 - ink.x0)),
    height: Math.max(1, Math.ceil(ink == null ? 0 : ink.y1 - ink.y0)),
  };
  const exported = useMemo(() => {
    if (ink == null || !svg) return null;
    const { width, height } = out;
    return exportSvg(strokes, {
      ...settings.value,
      play,
      width,
      height,
      margin,
      background,
      colors: light,
      dark,
      precision,
    });
  }, [ink, settings.value, overrides.value, dark, out.width, out.height]);
  const frames = useMemo(() => {
    if (ink == null || svg) return null;
    // H.264 takes even sizes
    const even = (n: number) => (format === "mp4" ? n + (n % 2) : n);
    return exportFrames(strokes, {
      ...settings.value,
      play,
      // a GIF repeats by itself
      boilLength: format === "mp4" ? settings.value.boilLength : 0,
      width: even(out.width),
      height: even(out.height),
      margin,
      background: fill,
      colors: light,
    });
  }, [ink, settings.value, margin, fill, light, out.width, out.height]);
  const playback = exported ?? frames;
  const finest = exported?.finest ?? 0;
  const code = useMemo(() => (exported ? highlight(exported.svg) : null), [exported]);
  const gzipped = useGzipBytes(exported?.svg ?? "");

  const duration = useSignal(0);
  const clock = usePlayhead(duration, loop);
  const before = useRef<{ timeline: Timeline | null; strokes: Stroke[] }>({
    timeline: null,
    strokes,
  });
  // before paint, so new frames don't show at the old time
  useLayoutEffect(() => {
    const timeline = playback?.timeline ?? null;
    const was = before.current;
    before.current = { timeline, strokes };
    duration.value = playback?.duration ?? 0;
    if (duration.value === 0) clock.seek(0);
    // a boil has no timeline, and nothing to seek
    else if (timeline == null) {
      if (!clock.isPlaying) clock.startPlayback();
    }
    // a new timeline or other strokes start over
    else if (was.timeline == null || was.strokes !== strokes) {
      clock.seek(0);
      clock.startPlayback();
    } else {
      const ms = clock.elapsed.peek();
      const next = Math.min(remap(was.timeline, timeline, ms), duration.value);
      if (next !== ms) {
        clock.seek(next);
        // playing from the end of a once preview starts over
        if (clock.isPlaying && (loop || next < duration.value)) clock.startPlayback();
      }
    }
  }, [playback]);
  const pngBytes = usePngBytes(format === "png" ? frames : null);
  const { encoded, error, progress } = useEncoded(moving ? frames : null, format, fps, loop);

  // before paint
  useLayoutEffect(() => {
    if (!open) return;
    // export the selection when there is one
    setScope(selection.length > 0 ? "selected" : "all");
    setTab(ANIMATION_TABS[animation]);
  }, [open]);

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
      const { loop, speed, maxPause, ghost, gifFps, mp4Fps } = DEFAULTS;
      const { delay, hold, reset, resetAs } = DEFAULTS;
      set({ loop, speed, maxPause, ghost, gifFps, mp4Fps, delay, hold, reset, resetAs });
    } else if (shown === "boil") {
      const { boilAmount, boilSpeed, boilLength } = DEFAULTS;
      set({ boilAmount, boilSpeed, boilLength });
    } else {
      const { method, timingTolerance, respectReducedMotion } = DEFAULTS;
      set({ method, timingTolerance, respectReducedMotion });
      override({ precision: NO_OVERRIDES.precision });
    }
  }

  function save() {
    const name = `${stem(fileName, titleStem)}.${format}`;
    if (exported) download(name, "image/svg+xml", exported.svg);
    else if (encoded) download(name, encoded.file.type, encoded.file);
    else if (format === "png" && frames) {
      encodePng(frames).then((png) => download(name, "image/png", png));
    }
  }

  // a GIF or MP4 once encoded, drawn live before
  function frame() {
    if (exported) {
      return <SvgFrame exported={exported} dark={page === "dark"} elapsed={clock.elapsed} />;
    }
    if (encoded?.frames) return <CanvasFrame frames={encoded.frames} elapsed={clock.elapsed} />;
    if (encoded) return <VideoFrame file={encoded.file} clock={clock} loop={loop} />;
    return frames && <CanvasFrame frames={frames} elapsed={clock.elapsed} />;
  }

  // a drawer has its handle
  const close = !narrow && (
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

  // on a phone they scroll with the settings
  const choices = (
    <div class="export-format">
      <FormatMenu value={format} onPick={(next) => set({ format: next })} />
      {(svg || moving) && (
        <>
          <span aria-hidden="true">Animation</span>
          <Segmented
            ariaLabel="Animation"
            options={[
              ...(svg ? [{ value: "none" as const, label: "None" }] : []),
              { value: "draw" as const, label: "Draw" },
              { value: "boil" as const, label: "Boil" },
            ]}
            value={animation}
            onPick={(next) => {
              set({ animation: next });
              setTab(ANIMATION_TABS[next]);
            }}
          />
        </>
      )}
    </div>
  );

  return (
    <Dialog id="export-dialog" title="Export" open={open} onClose={onClose}>
      {ink && (
        <div class="export-content" style={{ "--tall": out.height / out.width }}>
          {!narrow && choices}
          <div class={`export-main ${view === "preview" || !exported ? page : ""}`}>
            {view === "preview" || !exported ? (
              <div class="export-preview">
                <Preview
                  width={frames?.width ?? out.width}
                  height={frames?.height ?? out.height}
                  raster={!svg}
                  start={
                    exported
                      ? codeToggle
                      : moving && (
                          <span class="file-state">{encoded ? "Final file" : "Live preview"}</span>
                        )
                  }
                  frame={frame()}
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
                  {close}
                </Preview>
                {playback?.timeline && (
                  <ExportTimeline
                    clock={clock}
                    timeline={playback.timeline}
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
                    {close}
                  </div>
                </div>
                <pre>
                  <code>{code}</code>
                </pre>
              </div>
            )}
          </div>
          <div class="export-settings">
            {narrow && choices}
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
                  {selection.length > 0 && (
                    <Segmented
                      label="Strokes"
                      options={[
                        { value: "all" as const, label: "All" },
                        { value: "selected" as const, label: `Selected (${selection.length})` },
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
                        value={fill}
                        onPick={(v) => override({ background: v })}
                        onClear={
                          format === "mp4" ? undefined : () => override({ background: null })
                        }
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
                  <Segmented
                    label="Play"
                    options={[
                      { value: "once", label: "Once" },
                      { value: "loop", label: "Loop" },
                    ]}
                    value={loop ? "loop" : "once"}
                    onPick={(v) => set({ loop: v === "loop" })}
                  />
                  <div data-flash="drawing">
                    <Segmented
                      label="Playback speed"
                      options={SPEEDS.map((v) => ({ value: v, label: `${v}x` }))}
                      value={speed}
                      onPick={(v) => set({ speed: v })}
                    />
                  </div>
                  {moving && (
                    <Segmented
                      label="Frame rate (fps)"
                      options={FRAME_RATES[format].map((v) => ({ value: v, label: String(v) }))}
                      value={frameRate}
                      onPick={(v) => set(format === "gif" ? { gifFps: v } : { mp4Fps: v })}
                    />
                  )}
                  <PhaseFields
                    delay={delay}
                    hold={hold}
                    reset={reset}
                    loop={loop}
                    onPhase={(phase, ms) => set({ [phase]: ms })}
                  />
                  {loop && (
                    <Segmented
                      label="Reset animation"
                      options={[
                        { value: "rewind" as const, label: "Rewind" },
                        { value: "erase" as const, label: "Erase" },
                      ]}
                      value={settings.value.resetAs}
                      onPick={(v) => set({ resetAs: v })}
                    />
                  )}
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
                    <p class="hint">
                      {format === "gif" && fill == null
                        ? "Does not work with transparent GIFs. Set a background color in Image."
                        : "Shows a faint copy of the finished drawing."}
                    </p>
                  </div>
                </>
              )}
              {shown === "boil" && (
                <>
                  <Slider
                    label="Amount (%)"
                    min={0}
                    max={200}
                    step={1}
                    value={Math.round(settings.value.boilAmount * 100)}
                    onInput={(v) => set({ boilAmount: v / 100 })}
                  />
                  <Segmented
                    label="Drawings per second"
                    options={BOIL_SPEEDS.map((v) => ({ value: v, label: String(v) }))}
                    value={settings.value.boilSpeed}
                    onPick={(v) => set({ boilSpeed: v })}
                  />
                  {format === "mp4" && (
                    <Slider
                      label="Length (s)"
                      min={1}
                      max={15}
                      step={1}
                      value={settings.value.boilLength / 1000}
                      onInput={(s) => set({ boilLength: s * 1000 })}
                    />
                  )}
                </>
              )}
              {shown === "svg" && (
                <>
                  {draws && (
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
                  {draws && (
                    <Segmented
                      label="Timing tolerance (ms)"
                      options={TIMING_TOLERANCES.map((v) => ({
                        value: v,
                        label: v === "constant" ? "∞" : String(v),
                      }))}
                      value={settings.value.timingTolerance}
                      onPick={(v) => set({ timingTolerance: v })}
                    />
                  )}
                  {animated && (
                    <Switch
                      label="Respect reduced motion"
                      on={settings.value.respectReducedMotion}
                      onChange={(v) => set({ respectReducedMotion: v })}
                    />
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
                ) : moving ? (
                  encoded ? (
                    formatSize(encoded.file.size)
                  ) : (
                    (error ?? <Encoding progress={progress} />)
                  )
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
                <button class="primary" onClick={save} disabled={moving && encoded == null}>
                  Download
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </Dialog>
  );
}

// a GIF or MP4 of `frames`, encoded again a moment
// after they change
// `progress`: the fraction done while encoding
function useEncoded(frames: Frames | null, format: Format, fps: number, loop: boolean) {
  const progress = useSignal(0);
  const [encoded, setEncoded] = useState<Encoded | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setEncoded(null);
    setError(null);
    progress.value = 0;
    if (frames == null) return;
    const encode = format === "gif" ? encodeGif : encodeMp4;
    const controller = new AbortController();
    const { signal } = controller;
    // sliders send changes in a stream
    const timer = setTimeout(() => {
      encode({ frames, fps, loop, signal, onProgress: (done) => (progress.value = done) }).then(
        (result) => {
          if (!signal.aborted) setEncoded(result);
        },
        (e) => {
          if (!signal.aborted) setError(e instanceof Error ? e.message : String(e));
        },
      );
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [frames, format, fps, loop]);
  return { encoded, error, progress };
}

const PHASES = ["delay", "drawing", "hold", "reset"] as const;

// `ms` on a changed timeline: the same offset into its
// phase, or the phase's start if that phase changed
// length; past the end is in the last phase
function remap(was: Timeline, now: Timeline, ms: number): number {
  let from = 0;
  let to = 0;
  for (const [i, p] of PHASES.entries()) {
    const last = PHASES.slice(i + 1).every((q) => was[q] === 0);
    if (ms < from + was[p] || last) return now[p] === was[p] ? to + ms - from : to;
    from += was[p];
    to += now[p];
  }
  return 0;
}

// reads `progress` here, so the dialog doesn't
// render for each frame
function Encoding({ progress }: { progress: Signal<number> }) {
  return (
    <span class="encoding">
      Encoding {Math.round(progress.value * 100)}%
      <progress value={progress.value} aria-label="Encoding" />
    </span>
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
const formatSize = (n: number) =>
  n < 1024
    ? `${n} B`
    : n < 1024 ** 2
      ? `${(n / 1024).toFixed(1)} KB`
      : `${(n / 1024 ** 2).toFixed(1)} MB`;

async function gzipBytes(text: string): Promise<number> {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"));
  return (await new Response(stream).arrayBuffer()).byteLength;
}
