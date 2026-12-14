import { useSignal } from "@preact/signals";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import { blotTransition } from "../blot";
import { useApp } from "../context";
import {
  DEFAULT_TITLE,
  type ExportOverrides,
  NO_OVERRIDES,
  overrides,
  stem,
} from "../exportOverrides";
import { type DarkColors, type ExportOptions, exportSvg, inkBounds } from "../exportSvg";
import { usePlayhead } from "../hooks/usePlayhead";
import { download } from "../download";
import { curveKnobs, outlineKnobs, strokeCurve } from "../ink";
import { savedSignal } from "../storage";
import { useStrokes } from "../strokeStore";
import { Segmented, Slider, Switch } from "./Controls";
import { CopyButton, Row, Size } from "./ExportControls";
import { Preview, highlight } from "./ExportPreview";
import { Icon } from "./Icon";
import { SwatchMenu } from "./Swatches";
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
  shadow: 0,
  timingTolerance: 25,
  method: "smil",
  respectReducedMotion: true,
};
const settings = savedSignal("rescrawl-export-2", DEFAULTS);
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
  const set = (patch: Partial<Settings>) => (settings.value = { ...settings.value, ...patch });
  const { play, delay, speed, hold, reset, shadow, method } = settings.value;
  const { size, margin, precision, background, darkMode, light, title, svgName } = overrides.value;
  const titleStem = stem(title, DEFAULT_TITLE);
  const override = (patch: Partial<ExportOverrides>) => {
    overrides.value = { ...overrides.value, ...patch };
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

  const strokes = useMemo(
    () => (scope === "selected" && selected.length > 0 ? selected.map((i) => all[i]) : all),
    [all, scope, selected],
  );
  const drawnColors = useMemo(() => [...new Set(strokes.map((s) => s.color))], [strokes]);
  const lightColor = (drawn: string) => light[drawn] ?? drawn;
  const dark = useMemo<DarkColors | null>(() => {
    if (!darkMode) return null;
    const { dark, darkBackground = background } = overrides.value;
    return {
      background: darkBackground,
      colors: Object.fromEntries(drawnColors.map((c) => [c, dark[c] ?? lightColor(c)])),
    };
  }, [overrides.value, drawnColors]);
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
    if (curves == null) return null;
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
  const finest = exported?.finest ?? 0;
  const code = useMemo(() => (exported ? highlight(exported.svg) : null), [exported]);
  const gzipped = useGzipBytes(exported?.svg ?? "");

  const duration = useSignal(0);
  const clock = usePlayhead(duration, play === "loop");
  useEffect(() => {
    duration.value = exported?.duration ?? 0;
  }, [exported]);

  // before paint, the content is already gone
  useLayoutEffect(() => {
    const dialog = ref.current!;
    // export the selection when there is one
    if (open) setScope(selected.length > 0 ? "selected" : "all");
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  }, [open]);

  useEffect(() => {
    if (open) {
      clock.seek(0);
      clock.startPlayback();
    } else clock.pause();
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
            <Icon>
              <path d="M6 6l12 12M18 6 6 18" />
            </Icon>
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
                      { value: "light" as const, label: "Light page", icon: SUN },
                      { value: "dark" as const, label: "Dark page", icon: MOON },
                    ]}
                    value={scheme}
                    onPick={(next, button) => {
                      if (next !== scheme) blotTransition(button, () => setScheme(next));
                    }}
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
            {selected.length > 0 && (
              <section>
                <Segmented
                  label="Strokes"
                  options={[
                    { value: "all" as const, label: "All" },
                    { value: "selected" as const, label: `Selected (${selected.length})` },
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
                <button class="reset" onClick={() => (overrides.value = NO_OVERRIDES)}>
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
                    <Slider
                      label="Shadow (%)"
                      min={0}
                      max={50}
                      step={1}
                      value={Math.round(shadow * 100)}
                      onInput={(v) => set({ shadow: v / 100 })}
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
                <button class="reset" onClick={() => (settings.value = DEFAULTS)}>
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
                    value={settings.value.timingTolerance}
                    onPick={(v) => set({ timingTolerance: v })}
                  />
                  <TimeSlider
                    label="Max pause between strokes"
                    ms={settings.value.maxPause}
                    onInput={(v) => set({ maxPause: v })}
                  />
                  <Switch
                    label="Respect reduced motion"
                    on={settings.value.respectReducedMotion}
                    onChange={(v) => set({ respectReducedMotion: v })}
                  />
                </Row>
              )}
            </section>
            <div class="download">
              <p class="sizes">
                {formatSize(bytes(exported.svg))} raw ·{" "}
                {gzipped == null ? "…" : formatSize(gzipped)} gzipped
              </p>
              <div class="save">
                <label class="field">
                  <input
                    type="text"
                    value={svgName}
                    placeholder={titleStem}
                    aria-label="File name"
                    spellcheck={false}
                    onInput={(e) => override({ svgName: e.currentTarget.value })}
                  />
                  <span aria-hidden="true">.svg</span>
                </label>
                <button
                  class="primary"
                  onClick={() =>
                    download(`${stem(svgName, titleStem)}.svg`, "image/svg+xml", exported.svg)
                  }
                >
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
