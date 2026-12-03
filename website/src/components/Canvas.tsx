import type { ReadonlySignal, Signal } from "@preact/signals";
import { computed, useSignal, useSignalEffect } from "@preact/signals";
import { useEffect, useMemo, useRef } from "preact/hooks";
import { fitPath } from "rescrawl";
import { useApp } from "../context";
import { type Box, pickStroke, strokesInBox, strokesTouched } from "../hitTest";
import type { Drawn, InkOptions } from "../ink";
import { StrokeInk } from "../ink";
import type { Brush, BrushSettings, Stroke } from "../stroke";
import { eventTime, strokeEnd, strokeStart, timeNow } from "../stroke";
import { useStrokes } from "../strokeStore";
import { TAP_MS, TAP_PX, useGestures } from "../hooks/useGestures";
import { drawInk } from "./drawInk";

const INK_CHUNK = 128; // strokes per settled band
const PICK_PX = 8; // screen px from a stroke's edge
const ERASE_PX = 10; // radius, screen px
const ERASING_OPACITY = 0.3; // touched, not yet erased
const DRAG_PX = 6; // screen px before a click is a drag
const CURVE_COLOR = "#06b6d4";
const HANDLE_COLOR = "#ec4899";
const MARQUEE_COLOR = "#4f8ef7";
// each layer's spacing is TEXTURE_STEP times the last
const TEXTURE_LAYERS = 3;
export const TEXTURE_STEP = 4;
const FADE_FROM_PX = 6;
export const FADE_TO_PX = 24;
const DOT_ALPHA = 0.14;
const LINE_ALPHA = 0.05;

function textureFade(px: number): number {
  const u = Math.log(px / FADE_FROM_PX) / Math.log(FADE_TO_PX / FADE_FROM_PX);
  const c = Math.max(0, Math.min(1, u));
  return c * c * (3 - 2 * c);
}

type InkCache = WeakMap<Stroke, Drawn>;

type Action = {
  x: number;
  y: number;
  t0: number;
  moved: boolean;
  closing: boolean; // "eaten" by closing something
} & (
  | { kind: "draw"; stroke: Stroke; ink: StrokeInk }
  | { kind: "erase"; last: { x: number; y: number } }
  | { kind: "select"; from: { x: number; y: number }; add: boolean }
);

// `ends`: null outside replay
type Band = { strokes: Stroke[]; ends: number[] | null; settled: ReadonlySignal<number> };

function countSettled(ends: number[], elapsed: Signal<number>): number {
  let n = 0;
  for (const end of ends) if (end <= elapsed.value) n++;
  return n;
}

function sameStrokes(a: Stroke[], b: Stroke[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

// re-renders on the settled count, not the playhead
function InkBand({
  strokes,
  ends,
  settled,
  elapsed,
  inkOptions,
  cache,
  erasing,
}: Band & {
  elapsed: Signal<number>;
  inkOptions: InkOptions;
  cache: InkCache;
  erasing: Signal<Set<Stroke>>;
}) {
  if (settled.value === 0) return null;
  const drawTime = elapsed.peek();
  const faded = erasing.value;
  return (
    <g>
      {strokes.map((s, j) => {
        if (ends !== null && ends[j] > drawTime) return null;
        let ink = cache.get(s);
        if (ink === undefined) {
          ink = new StrokeInk(s, inkOptions).whole();
          cache.set(s, ink);
        }
        return faded.has(s) ? (
          <g key={j} opacity={ERASING_OPACITY}>
            {drawInk(ink, j)}
          </g>
        ) : (
          drawInk(ink, j)
        );
      })}
    </g>
  );
}

function ActiveInk({
  strokes,
  offsets,
  elapsed,
  inkOptions,
}: {
  strokes: Stroke[];
  offsets: number[];
  elapsed: Signal<number>;
  inkOptions: InkOptions;
}) {
  const inks = useMemo(() => new WeakMap<Stroke, StrokeInk>(), [inkOptions]);
  return (
    <g>
      {strokes.map((s, i) => {
        const t = elapsed.value + offsets[i];
        if (t < strokeStart(s) || t >= strokeEnd(s)) {
          inks.delete(s);
          return null;
        }
        let ink = inks.get(s);
        if (ink === undefined || t < ink.t) {
          ink = new StrokeInk(s, inkOptions);
          inks.set(s, ink);
        }
        return drawInk(ink.at(t), i);
      })}
    </g>
  );
}

// separate, so each frame skips <Canvas>
function LiveStroke({ ink }: { ink: Signal<Drawn | null> }) {
  if (ink.value === null) return null;
  return <g>{drawInk(ink.value, "live")}</g>;
}

function Ring({ cx, cy, r }: { cx: number | string; cy: number | string; r: number }) {
  return (
    <g opacity="0.35" fill="none">
      <circle cx={cx} cy={cy} r={r} stroke="#fff" stroke-width="2" />
      <circle cx={cx} cy={cy} r={r} stroke="#1a1a1a" stroke-width="1" />
    </g>
  );
}

function BrushCursor({
  at,
  size,
  zoom,
}: {
  at: Signal<{ x: number; y: number } | null>;
  size: number;
  zoom: Signal<number>;
}) {
  const p = at.value;
  if (p === null) return null;
  return <Ring cx={p.x} cy={p.y} r={(size * zoom.value) / 2} />;
}

function EraserCursor({ at }: { at: Signal<{ x: number; y: number } | null> }) {
  const p = at.value;
  if (p === null) return null;
  return <Ring cx={p.x} cy={p.y} r={ERASE_PX} />;
}

function SizePreview({
  brush,
  brushes,
  zoom,
}: {
  brush: Signal<Brush | null>;
  brushes: Record<Brush, BrushSettings>;
  zoom: Signal<number>;
}) {
  if (brush.value === null) return null;
  return <Ring cx="50%" cy="50%" r={(brushes[brush.value].size * zoom.value) / 2} />;
}

// a mouse reports a fixed 0.5
function pressure(e: PointerEvent): { p?: number } {
  return e.pointerType === "pen" ? { p: e.pressure } : {};
}

function Marquee({ box }: { box: Signal<Box | null> }) {
  const b = box.value;
  if (b === null) return null;
  return (
    <rect
      x={Math.min(b.x0, b.x1)}
      y={Math.min(b.y0, b.y1)}
      width={Math.abs(b.x1 - b.x0)}
      height={Math.abs(b.y1 - b.y0)}
      fill={MARQUEE_COLOR}
      fill-opacity="0.1"
      stroke={MARQUEE_COLOR}
      stroke-width="1"
      vector-effect="non-scaling-stroke"
    />
  );
}

function Inspect({ stroke, inkOptions }: { stroke: Stroke; inkOptions: InkOptions }) {
  const ns = useMemo(() => {
    const ink = new StrokeInk(stroke, inkOptions);
    ink.whole();
    return ink.fit.nodes;
  }, [stroke, inkOptions]);
  const mark = (
    x: number,
    y: number,
    color: string,
    width: number,
    cap: "round" | "square" = "round",
  ) => (
    <path
      d={`M${x} ${y}h0`}
      stroke={color}
      stroke-width={width}
      stroke-linecap={cap}
      vector-effect="non-scaling-stroke"
    />
  );
  const line = (x1: number, y1: number, x2: number, y2: number) => (
    <path
      d={`M${x1} ${y1}L${x2} ${y2}`}
      stroke={HANDLE_COLOR}
      stroke-width="1"
      vector-effect="non-scaling-stroke"
    />
  );
  return (
    <g>
      <path
        d={fitPath(ns, 3)}
        fill="none"
        stroke={CURVE_COLOR}
        stroke-width="1.5"
        vector-effect="non-scaling-stroke"
      />
      {ns.slice(1).map((b, i) => {
        const a = ns[i];
        return (
          <g key={`h${i}`}>
            {line(a.x, a.y, a.c1x, a.c1y)}
            {line(b.x, b.y, a.c2x, a.c2y)}
            {mark(a.c1x, a.c1y, HANDLE_COLOR, 4.5)}
            {mark(a.c2x, a.c2y, HANDLE_COLOR, 4.5)}
          </g>
        );
      })}
      {ns.map((n, i) => (
        <g key={`n${i}`}>
          {mark(n.x, n.y, CURVE_COLOR, n.corner ? 8 : 5, n.corner ? "square" : "round")}
        </g>
      ))}
    </g>
  );
}

export function Canvas() {
  const {
    view,
    clock,
    timing,
    inkOptions,
    brushes,
    sizePreview,
    prefs,
    tool,
    selected,
    setSelected,
    undo,
    redo,
    closingPress,
  } = useApp();
  const replaying = tool === "replay";
  const store = useStrokes();

  const action = useRef<Action | null>(null);
  const drawLoopRef = useRef<number | null>(null);
  const liveInk = useSignal<Drawn | null>(null);
  const marquee = useSignal<Box | null>(null);
  const erasing = useSignal<Set<Stroke>>(new Set());
  const hover = useSignal<{ x: number; y: number } | null>(null);
  useEffect(
    () => () => {
      if (drawLoopRef.current !== null) cancelAnimationFrame(drawLoopRef.current);
    },
    [],
  );

  // CSS background, so panning doesn't re-render
  useSignalEffect(() => {
    const style = view.svgRef.current!.style;
    const { texture, spacing } = prefs.value;
    const zoom = view.zoom.value;
    const x = view.panX.value;
    const y = view.panY.value;
    const images: string[] = [];
    const sizes: string[] = [];
    const positions: string[] = [];
    if (texture !== "none") {
      for (let i = 0; i < TEXTURE_LAYERS; i++) {
        const s = spacing * TEXTURE_STEP ** (i - 1) * zoom;
        const fade = textureFade(s);
        if (fade === 0) continue;
        if (texture === "dots") {
          const ink = `rgba(0, 0, 0, ${DOT_ALPHA * fade})`;
          images.push(`radial-gradient(circle, ${ink} 1px, transparent 1.5px)`);
          sizes.push(`${s}px ${s}px`);
          positions.push(`${x - s / 2}px ${y - s / 2}px`);
        } else {
          const ink = `rgba(0, 0, 0, ${LINE_ALPHA * fade})`;
          images.push(`linear-gradient(${ink} 1px, transparent 1px)`);
          sizes.push(`100% ${s}px`);
          positions.push(`0 ${y}px`);
        }
      }
    }
    style.backgroundImage = images.join(", ");
    style.backgroundSize = sizes.join(", ");
    style.backgroundPosition = positions.join(", ");
  });

  function canvasPoint(e: PointerEvent): { x: number; y: number } {
    const rect = view.svgRef.current!.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  function pressDown(e: PointerEvent) {
    if (replaying) return;
    const closing = closingPress.current === e;
    const pt = view.svgToContent(e.clientX, e.clientY);
    const press = {
      x: e.clientX,
      y: e.clientY,
      t0: e.timeStamp,
      moved: false,
      closing,
    };
    if (tool === "eraser" || e.button === 5) {
      const erase = { ...press, kind: "erase" as const, last: pt };
      action.current = erase;
      eraseAlong(erase, pt);
      return;
    }
    if (tool === "select") {
      action.current = { ...press, kind: "select", from: pt, add: e.shiftKey };
      return;
    }
    const stroke: Stroke = {
      points: [{ x: pt.x, y: pt.y, t: eventTime(e), ...pressure(e) }],
      zoom: Math.round(view.zoom.peek() * 100) / 100, // round for easier serializing
      brush: tool,
      ...brushes[tool],
    };
    action.current = { ...press, kind: "draw", stroke, ink: new StrokeInk(stroke, inkOptions) };
    drawFrame();
  }

  function eraseAlong(erase: { last: { x: number; y: number } }, to: { x: number; y: number }) {
    const all = store.strokes.peek();
    const hits = strokesTouched(all, erase.last, to, ERASE_PX / view.zoom.peek());
    erase.last = to;
    const marked = erasing.peek();
    const added = [...hits].map((i) => all[i]).filter((s) => !marked.has(s));
    if (added.length > 0) erasing.value = new Set([...marked, ...added]);
  }

  function endAction() {
    if (drawLoopRef.current !== null) cancelAnimationFrame(drawLoopRef.current);
    drawLoopRef.current = null;
    action.current = null;
    liveInk.value = null;
    marquee.value = null;
    if (erasing.peek().size > 0) erasing.value = new Set();
  }

  useGestures(view.svgRef, {
    pan: view.pan,
    zoomAt: view.zoomAt,
    prefs,
    press: { down: pressDown, move: pressMove, up: pressUp, cancel: endAction },
    onTap: (fingers) => {
      if (fingers === 2) undo();
      else if (fingers === 3) redo();
    },
  });

  useEffect(() => {
    const cancel = (e: KeyboardEvent) => {
      if (e.key === "Escape" && action.current?.kind === "erase") endAction();
    };
    window.addEventListener("keydown", cancel);
    return () => window.removeEventListener("keydown", cancel);
  }, []);

  function drawFrame() {
    const a = action.current;
    if (a?.kind !== "draw") return;
    // no dot flash on a closing tap
    const maybeTap = a.closing && !a.moved && performance.now() - a.t0 < TAP_MS;
    liveInk.value = maybeTap ? null : a.ink.at(timeNow());
    drawLoopRef.current = requestAnimationFrame(drawFrame);
  }

  function pressMove(e: PointerEvent) {
    const a = action.current;
    if (a === null) return;
    const travel = Math.hypot(e.clientX - a.x, e.clientY - a.y);
    if (travel > TAP_PX) a.moved = true;
    const pt = view.svgToContent(e.clientX, e.clientY);
    if (a.kind === "erase") eraseAlong(a, pt);
    else if (a.kind === "draw") {
      a.stroke.points.push({ x: pt.x, y: pt.y, t: eventTime(e), ...pressure(e) });
    } else if (marquee.value !== null || travel > DRAG_PX) {
      marquee.value = { x0: a.from.x, y0: a.from.y, x1: pt.x, y1: pt.y };
    }
  }

  function pressUp(e: PointerEvent) {
    const a = action.current;
    if (a === null) return;
    const box = marquee.peek();
    const marked = erasing.peek();
    endAction();
    if (a.closing && !a.moved && e.timeStamp - a.t0 < TAP_MS) return;
    if (a.kind === "draw") {
      // end dwell
      const { points } = a.stroke;
      const last = points[points.length - 1];
      points.push({ ...last, t: Math.max(eventTime(e), last.t) });
      cache.set(a.stroke, a.ink.whole());
      store.append(a.stroke);
      return;
    }
    if (e.type === "pointercancel") return;
    if (a.kind === "erase") {
      if (marked.size === 0) return;
      store.replace(store.strokes.peek().filter((s) => !marked.has(s)));
      setSelected([]);
      return;
    }
    if (box !== null) {
      const hits = strokesInBox(strokes, box);
      setSelected(a.add ? [...new Set([...selected, ...hits])].sort((a, b) => a - b) : hits);
      return;
    }
    const { x, y } = view.svgToContent(e.clientX, e.clientY);
    const hit = pickStroke(strokes, x, y, PICK_PX / view.zoom.peek());
    if (!a.add) setSelected(hit === null ? [] : [hit]);
    else if (hit !== null) {
      setSelected(
        selected.includes(hit)
          ? selected.filter((i) => i !== hit)
          : [...selected, hit].sort((a, b) => a - b),
      );
    }
  }

  const strokes = store.strokes.value;
  const cache = useMemo<InkCache>(() => new WeakMap(), [inkOptions]);

  // a replay frame re-renders at most one band
  const allEnds = replaying ? timing.value.ends : null;
  const bandsRef = useRef<{ ends: number[] | null; bands: Band[] }>({ ends: null, bands: [] });
  const bands = useMemo(() => {
    const prev = bandsRef.current.ends === allEnds ? bandsRef.current.bands : [];
    const next: Band[] = [];
    for (let i = 0; i < strokes.length; i += INK_CHUNK) {
      const chunk = strokes.slice(i, i + INK_CHUNK);
      const old = prev[next.length];
      if (old && sameStrokes(old.strokes, chunk)) {
        next.push(old);
        continue;
      }
      const ends = allEnds && allEnds.slice(i, i + INK_CHUNK);
      next.push({
        strokes: chunk,
        ends,
        settled: computed(() => (ends === null ? chunk.length : countSettled(ends, clock.elapsed))),
      });
    }
    bandsRef.current = { ends: allEnds, bands: next };
    return next;
  }, [strokes, allEnds]);

  return (
    <svg
      ref={view.svgRef}
      id="canvas-svg"
      class={
        tool === "select" || tool === "replay"
          ? tool
          : prefs.value.cursor === "circle"
            ? "no-crosshair"
            : ""
      }
      onPointerDown={(e) => (hover.value = e.pointerType === "touch" ? null : canvasPoint(e))}
      onPointerMove={(e) => {
        if (e.pointerType !== "touch") hover.value = canvasPoint(e);
      }}
      onPointerLeave={() => (hover.value = null)}
      // stylus long press
      onContextMenu={(e) => e.preventDefault()}
    >
      <g transform={view.transform}>
        {bands.map((band, i) => (
          <InkBand
            key={i}
            strokes={band.strokes}
            ends={band.ends}
            settled={band.settled}
            elapsed={clock.elapsed}
            inkOptions={inkOptions}
            cache={cache}
            erasing={erasing}
          />
        ))}
        {replaying && (
          <ActiveInk
            strokes={strokes}
            offsets={timing.value.offsets}
            elapsed={clock.elapsed}
            inkOptions={inkOptions}
          />
        )}
        <LiveStroke ink={liveInk} />
        {tool === "select" &&
          selected
            .filter((i) => i < strokes.length)
            .map((i) => <Inspect key={i} stroke={strokes[i]} inkOptions={inkOptions} />)}
        <Marquee box={marquee} />
      </g>
      {(tool === "pen" || tool === "brush") && prefs.value.cursor !== "crosshair" && (
        <BrushCursor at={hover} size={brushes[tool].size} zoom={view.zoom} />
      )}
      {tool === "eraser" && prefs.value.cursor !== "crosshair" && <EraserCursor at={hover} />}
      <SizePreview brush={sizePreview} brushes={brushes} zoom={view.zoom} />
    </svg>
  );
}
