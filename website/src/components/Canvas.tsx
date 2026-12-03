import type { ReadonlySignal, Signal } from "@preact/signals";
import { computed, useSignal, useSignalEffect } from "@preact/signals";
import { useEffect, useMemo, useRef } from "preact/hooks";
import { fitPath } from "rescrawl";
import { useApp } from "../context";
import type { Drawn, InkOptions } from "../ink";
import { StrokeInk } from "../ink";
import type { Brush, BrushSettings, Point, Stroke } from "../stroke";
import { eventTime, strokeEnd, strokeStart, timeNow } from "../stroke";
import { useStrokes } from "../strokeStore";
import { drawInk } from "./drawInk";

const INK_CHUNK = 128; // strokes per settled band
const PICK_PX = 8; // how close, in screen px, a click must come to a stroke's edge
const ERASE_PX = 10; // the eraser's radius in screen px
const ERASING_OPACITY = 0.3; // opacity of strokes an eraser drag has touched
const DRAG_PX = 6; // screen px a select press moves before it is a drag, not a click
// Two fingers always pan; zoom starts once their spread changes by ZOOM_SLOP,
// or PAN_ZOOM_SLOP once the midpoint has moved PAN_PX screen px.
const ZOOM_SLOP = 1.15;
const PAN_ZOOM_SLOP = 1.5;
const PAN_PX = 24;
// Two fingers tapped undo, three redo: all lifted within TAP_MS of the first
// landing, none moved TAP_PX. Panning waits for TAP_PX too, so a tap doesn't nudge.
const TAP_MS = 250;
const TAP_PX = 10;
const CURVE_COLOR = "#06b6d4";
const HANDLE_COLOR = "#ec4899";
const MARQUEE_COLOR = "#4f8ef7";
// The texture has TEXTURE_LAYERS layers, each TEXTURE_STEP times the spacing of the one
// before; the set spacing is the middle layer's. A layer fades in as its screen spacing grows
// from FADE_FROM_PX to FADE_TO_PX. The layers draw in translucent black, so where marks
// coincide the alphas add and coarser marks come out darker. Lines span the screen width, so
// they use a lower alpha than dots.
const TEXTURE_LAYERS = 3;
export const TEXTURE_STEP = 4;
const FADE_FROM_PX = 6;
export const FADE_TO_PX = 24;
const DOT_ALPHA = 0.14;
const LINE_ALPHA = 0.05;

// fade from 0 to 1, smoothstepped over the log of the spacing
function textureFade(px: number): number {
  const u = Math.log(px / FADE_FROM_PX) / Math.log(FADE_TO_PX / FADE_FROM_PX);
  const c = Math.max(0, Math.min(1, u));
  return c * c * (3 - 2 * c);
}

type InkCache = WeakMap<Stroke, Drawn>;
type Box = { x0: number; y0: number; x1: number; y1: number };

// `ends`: replay time each stroke finishes, null outside replay, where all are drawn;
// `settled` changes only when a stroke in the band crosses the playhead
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

// the settled count is the subscription; the playhead is only peeked
// `erasing`: strokes an eraser drag has touched, drawn faded until the drag ends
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

// replayed as drawn, fed forward with the playhead, started over when it goes back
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

// its own component, so the per-frame read skips <Canvas>
function LiveStroke({ ink }: { ink: Signal<Drawn | null> }) {
  if (ink.value === null) return null;
  return <g>{drawInk(ink.value, "live")}</g>;
}

// faint ring with a white halo, so it shows on dark ink and on white paper
function Ring({ cx, cy, r }: { cx: number | string; cy: number | string; r: number }) {
  return (
    <g opacity="0.35" fill="none">
      <circle cx={cx} cy={cy} r={r} stroke="#fff" stroke-width="2" />
      <circle cx={cx} cy={cy} r={r} stroke="#1a1a1a" stroke-width="1" />
    </g>
  );
}

// Ring at the pointer showing the brush's max width. It's positioned in screen px so it stays
// under the pointer when the canvas scrolls, and it lags the hardware cursor by a frame.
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

// ring at the pointer showing the eraser's reach, which is in screen px
function EraserCursor({ at }: { at: Signal<{ x: number; y: number } | null> }) {
  const p = at.value;
  if (p === null) return null;
  return <Ring cx={p.x} cy={p.y} r={ERASE_PX} />;
}

// ring at the canvas center showing the brush size being adjusted, scaled by the zoom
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

function distToPath(points: Point[], x: number, y: number): number {
  let best = Math.hypot(points[0].x - x, points[0].y - y);
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    const f = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / len2));
    best = Math.min(best, Math.hypot(a.x + f * dx - x, a.y + f * dy - y));
  }
  return best;
}

// the latest drawn wins, being on top
function pickStroke(strokes: Stroke[], x: number, y: number, reach: number): number | null {
  let best: number | null = null;
  let bestD = reach;
  strokes.forEach((s, i) => {
    const half = s.size / 2;
    const d = distToPath(s.points, x, y) - half;
    if (d <= bestD) {
      best = i;
      bestD = d;
    }
  });
  return best;
}

// Indices of the strokes within `reach` of the segment from a to b, measured to the stroke's
// edge. The segment is sampled every half reach, so a fast drag doesn't skip a thin stroke.
function strokesTouched(
  strokes: Stroke[],
  a: { x: number; y: number },
  b: { x: number; y: number },
  reach: number,
): Set<number> {
  const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / (reach / 2)));
  const hits = new Set<number>();
  strokes.forEach((s, i) => {
    for (let k = 0; k <= steps; k++) {
      const x = a.x + ((b.x - a.x) * k) / steps;
      const y = a.y + ((b.y - a.y) * k) / steps;
      if (distToPath(s.points, x, y) - s.size / 2 <= reach) {
        hits.add(i);
        return;
      }
    }
  });
  return hits;
}

// Liang-Barsky: some part of a to b lies in the box
function segmentInBox(a: Point, b: Point, box: Box): boolean {
  let t0 = 0;
  let t1 = 1;
  const clip = (p: number, q: number) => {
    if (p === 0) return q >= 0;
    const r = q / p;
    if (p < 0) {
      if (r > t1) return false;
      t0 = Math.max(t0, r);
    } else {
      if (r < t0) return false;
      t1 = Math.min(t1, r);
    }
    return true;
  };
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  return (
    clip(-dx, a.x - Math.min(box.x0, box.x1)) &&
    clip(dx, Math.max(box.x0, box.x1) - a.x) &&
    clip(-dy, a.y - Math.min(box.y0, box.y1)) &&
    clip(dy, Math.max(box.y0, box.y1) - a.y)
  );
}

// every stroke the box touches
function strokesInBox(strokes: Stroke[], box: Box): number[] {
  const hits: number[] = [];
  strokes.forEach((s, i) => {
    const ps = s.points;
    for (let j = 0; j < ps.length; j++) {
      if (segmentInBox(ps[j], ps[Math.min(j + 1, ps.length - 1)], box)) {
        hits.push(i);
        return;
      }
    }
  });
  return hits;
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

  const currentStrokeRef = useRef<Stroke | null>(null);
  const strokeInkRef = useRef<StrokeInk | null>(null);
  // the one pointer drawing; every other is ignored by the stroke
  const drawingIdRef = useRef<number | null>(null);
  const drawLoopRef = useRef<number | null>(null);
  const liveInk = useSignal<Drawn | null>(null);
  // where the select press went down, in content and screen px; shift adds to the selection
  const selectRef = useRef<{ x: number; y: number; sx: number; sy: number; add: boolean } | null>(
    null,
  );
  const marquee = useSignal<Box | null>(null);
  // last point of an erasing drag in content px. Touched strokes fade until release, which
  // removes them as one undo step. Escape cancels the drag.
  const eraseRef = useRef<{ last: { x: number; y: number } } | null>(null);
  const erasing = useSignal<Set<Stroke>>(new Set());
  // hover position of a mouse or stylus in screen px relative to the canvas; null for touch
  const hover = useSignal<{ x: number; y: number } | null>(null);
  // The drawing or selecting press: where and when it went down, whether it has moved, and
  // whether it closed something on the way. A tap that closed something does nothing else.
  const pressRef = useRef<{
    x: number;
    y: number;
    t0: number;
    moved: boolean;
    closing: boolean;
  } | null>(null);

  // fingers on the canvas; two or more pan and pinch until all are lifted
  const touchesRef = useRef(new Map<number, { x: number; y: number; x0: number; y0: number }>());
  const pinchingRef = useRef(false);
  // where the fingers were measured from, and what the gesture has done
  const gestureRef = useRef({
    x: 0,
    y: 0,
    d: 0,
    panning: false,
    panned: false,
    zooming: false,
  });
  // since the first finger landed: when, the most fingers down at once, and whether any moved
  const tapRef = useRef({ t0: 0, fingers: 0, moved: false });

  useEffect(
    () => () => {
      if (drawLoopRef.current !== null) cancelAnimationFrame(drawLoopRef.current);
    },
    [],
  );

  // Texture spacing is in drawing px so the grid pans and zooms with the ink, while dots and
  // lines stay 1 screen px. It's a CSS background, so panning updates background-position
  // without re-rendering.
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
          // a dot at the middle of each tile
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

  function handlePointerDown(e: PointerEvent) {
    // the drawer closed on this press, or a popover will on its release
    const closing =
      closingPress.current === e.pointerId || document.querySelector(":popover-open") !== null;
    closingPress.current = null;
    hover.value = e.pointerType === "touch" ? null : canvasPoint(e);
    if (e.pointerType === "touch") {
      const touches = touchesRef.current;
      // a palm while the pen draws
      const drawing = drawingIdRef.current;
      if (drawing !== null && !touches.has(drawing)) return;
      if (touches.size === 0) tapRef.current = { t0: e.timeStamp, fingers: 0, moved: false };
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY });
      tapRef.current.fingers = Math.max(tapRef.current.fingers, touches.size);
      view.svgRef.current!.setPointerCapture(e.pointerId);
      if (touches.size >= 2) {
        if (!pinchingRef.current) {
          gestureRef.current.zooming = false;
          gestureRef.current.panning = false;
          gestureRef.current.panned = false;
        }
        pinchingRef.current = true;
        restartGesture();
        // a second finger means the first was not drawing
        if (drawingIdRef.current !== null && touches.has(drawingIdRef.current)) dropStroke();
        return;
      }
      if (pinchingRef.current) return;
    }
    // A stylus eraser end reports button 5. It erases regardless of the tool in hand.
    const penEraser = e.pointerType === "pen" && e.button === 5;
    // Middle-button and Space drags pan, handled by usePanZoom.
    if (e.button !== 0 && !penEraser) return;
    if (drawingIdRef.current !== null || replaying || view.spaceHeld()) return;
    drawingIdRef.current = e.pointerId;
    view.svgRef.current!.setPointerCapture(e.pointerId);
    pressRef.current = { x: e.clientX, y: e.clientY, t0: e.timeStamp, moved: false, closing };
    if (tool === "eraser" || penEraser) {
      const pt = view.svgToContent(e.clientX, e.clientY);
      eraseRef.current = { last: pt };
      eraseAlong(pt);
      return;
    }
    if (tool === "select") {
      const { x, y } = view.svgToContent(e.clientX, e.clientY);
      selectRef.current = { x, y, sx: e.clientX, sy: e.clientY, add: e.shiftKey };
      return;
    }
    const pt = view.svgToContent(e.clientX, e.clientY);
    const now = eventTime(e);
    const stroke: Stroke = {
      points: [{ x: pt.x, y: pt.y, t: now, ...pressure(e) }],
      zoom: Math.round(view.zoom.peek() * 100) / 100, // round for easier serializing
      brush: tool,
      ...brushes[tool],
    };
    currentStrokeRef.current = stroke;
    strokeInkRef.current = new StrokeInk(stroke, inkOptions);
    drawFrame();
  }

  // marks the strokes the eraser passes on its way from the last point to `to`
  function eraseAlong(to: { x: number; y: number }) {
    const erase = eraseRef.current!;
    const all = store.strokes.peek();
    const hits = strokesTouched(all, erase.last, to, ERASE_PX / view.zoom.peek());
    erase.last = to;
    const marked = erasing.peek();
    const added = [...hits].map((i) => all[i]).filter((s) => !marked.has(s));
    if (added.length > 0) erasing.value = new Set([...marked, ...added]);
  }

  // `keep` removes the marked strokes as one undo step; false leaves the drawing as it was
  function finishErase(keep: boolean) {
    const marked = erasing.peek();
    eraseRef.current = null;
    drawingIdRef.current = null;
    pressRef.current = null;
    erasing.value = new Set();
    if (!keep || marked.size === 0) return;
    store.replace(store.strokes.peek().filter((s) => !marked.has(s)));
    setSelected([]);
  }

  // Escape cancels an erasing drag; the pointer's later events are ignored
  useEffect(() => {
    const cancel = (e: KeyboardEvent) => {
      if (e.key === "Escape" && eraseRef.current !== null) finishErase(false);
    };
    window.addEventListener("keydown", cancel);
    return () => window.removeEventListener("keydown", cancel);
  }, []);

  function drawFrame() {
    const ink = strokeInkRef.current;
    if (ink === null) {
      drawLoopRef.current = null;
      return;
    }
    // held back while it may yet be a closing tap, so the tap doesn't flash a dot
    const press = pressRef.current;
    const maybeTap =
      press !== null && press.closing && !press.moved && performance.now() - press.t0 < TAP_MS;
    liveInk.value = maybeTap ? null : ink.at(timeNow());
    drawLoopRef.current = requestAnimationFrame(drawFrame);
  }

  function handlePointerMove(e: PointerEvent) {
    if (e.pointerType !== "touch") hover.value = canvasPoint(e);
    const touches = touchesRef.current;
    const touch = touches.get(e.pointerId);
    if (touch !== undefined && Math.hypot(e.clientX - touch.x0, e.clientY - touch.y0) > TAP_PX) {
      tapRef.current.moved = true;
    }
    if (pinchingRef.current && touch !== undefined) {
      const before = pinch();
      touches.set(e.pointerId, { ...touch, x: e.clientX, y: e.clientY });
      const after = pinch();
      if (!before || !after) return;
      const g = gestureRef.current;
      const travel = Math.hypot(after.x - g.x, after.y - g.y);
      if (!g.panned && travel > PAN_PX) g.panned = true;
      const slop = g.panned ? PAN_ZOOM_SLOP : ZOOM_SLOP;
      if (!g.zooming && g.d > 0 && Math.abs(Math.log(after.d / g.d)) > Math.log(slop)) {
        g.zooming = true;
      }
      if (!g.panning && (g.zooming || travel > TAP_PX)) {
        g.panning = true;
        // catch up on the movement held back
        view.pan(after.x - g.x, after.y - g.y);
      } else if (g.panning) {
        view.pan(after.x - before.x, after.y - before.y);
      }
      if (g.zooming && before.d > 0) view.zoomAt(after.x, after.y, after.d / before.d);
      return;
    }
    if (touch !== undefined) touches.set(e.pointerId, { ...touch, x: e.clientX, y: e.clientY });
    if (e.pointerId !== drawingIdRef.current) return;
    const press = pressRef.current;
    if (press !== null && Math.hypot(e.clientX - press.x, e.clientY - press.y) > TAP_PX) {
      press.moved = true;
    }
    if (eraseRef.current !== null) {
      eraseAlong(view.svgToContent(e.clientX, e.clientY));
      return;
    }
    const sel = selectRef.current;
    if (sel !== null) {
      if (marquee.value === null && Math.hypot(e.clientX - sel.sx, e.clientY - sel.sy) <= DRAG_PX) {
        return;
      }
      const pt = view.svgToContent(e.clientX, e.clientY);
      marquee.value = { x0: sel.x, y0: sel.y, x1: pt.x, y1: pt.y };
      return;
    }
    const rec = currentStrokeRef.current;
    if (rec === null) return;
    const pt = view.svgToContent(e.clientX, e.clientY);
    rec.points.push({ x: pt.x, y: pt.y, t: eventTime(e), ...pressure(e) });
  }

  // midpoint and spread of the first two fingers
  function pinch(): { x: number; y: number; d: number } | null {
    const [a, b] = touchesRef.current.values();
    if (a === undefined || b === undefined) return null;
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) };
  }

  function restartGesture() {
    const p = pinch();
    if (p) Object.assign(gestureRef.current, p);
  }

  function handlePointerUp(e: PointerEvent) {
    const touches = touchesRef.current;
    if (!touches.delete(e.pointerId)) {
      if (e.pointerId === drawingIdRef.current) release(e);
      return;
    }
    if (e.type === "pointercancel") tapRef.current.moved = true;
    if (touches.size === 0) {
      pinchingRef.current = false;
      const tap = tapRef.current;
      const g = gestureRef.current;
      if (!tap.moved && !g.panning && e.timeStamp - tap.t0 < TAP_MS) {
        if (tap.fingers === 2) undo();
        else if (tap.fingers === 3) redo();
      }
    }
    // a finger lifted from three or more: the pair changed
    else if (touches.size >= 2) restartGesture();
    if (e.pointerId === drawingIdRef.current) release(e);
  }

  // the same tap as two- and three-finger taps: lifted soon, hardly moved
  function closingTap(e: PointerEvent): boolean {
    const press = pressRef.current;
    return press !== null && press.closing && !press.moved && e.timeStamp - press.t0 < TAP_MS;
  }

  function release(e: PointerEvent) {
    if (eraseRef.current !== null) finishErase(!closingTap(e) && e.type !== "pointercancel");
    else if (closingTap(e)) dropStroke();
    else if (selectRef.current === null) commitStroke(e);
    else if (e.type === "pointercancel") dropStroke();
    else finishSelect(e);
  }

  function finishSelect(e: PointerEvent) {
    const sel = selectRef.current!;
    const box = marquee.value;
    selectRef.current = null;
    marquee.value = null;
    drawingIdRef.current = null;
    pressRef.current = null;
    if (box !== null) {
      const hits = strokesInBox(strokes, box);
      setSelected(sel.add ? [...new Set([...selected, ...hits])].sort((a, b) => a - b) : hits);
      return;
    }
    const { x, y } = view.svgToContent(e.clientX, e.clientY);
    const hit = pickStroke(strokes, x, y, PICK_PX / view.zoom.peek());
    if (!sel.add) setSelected(hit === null ? [] : [hit]);
    else if (hit !== null) {
      setSelected(
        selected.includes(hit)
          ? selected.filter((i) => i !== hit)
          : [...selected, hit].sort((a, b) => a - b),
      );
    }
  }

  function stopDrawing() {
    if (drawLoopRef.current !== null) {
      cancelAnimationFrame(drawLoopRef.current);
      drawLoopRef.current = null;
    }
    drawingIdRef.current = null;
    pressRef.current = null;
  }

  function dropStroke() {
    if (eraseRef.current !== null) {
      finishErase(false);
      return;
    }
    if (selectRef.current !== null) {
      selectRef.current = null;
      marquee.value = null;
      drawingIdRef.current = null;
      pressRef.current = null;
      return;
    }
    stopDrawing();
    currentStrokeRef.current = null;
    strokeInkRef.current = null;
    liveInk.value = null;
  }

  function commitStroke(e: PointerEvent) {
    const rec = currentStrokeRef.current;
    stopDrawing();
    if (rec === null) return;
    // The pen held until release, so the end dwell is recorded.
    const now = eventTime(e);
    const last = rec.points[rec.points.length - 1];
    rec.points.push({ ...last, t: Math.max(now, last.t) });
    // reuse the finished ink for the committed stroke
    cache.set(rec, strokeInkRef.current!.whole());
    currentStrokeRef.current = null;
    strokeInkRef.current = null;
    liveInk.value = null;
    store.append(rec);
  }

  const strokes = store.strokes.value;
  const cache = useMemo<InkCache>(() => new WeakMap(), [inkOptions]);

  // fixed-size bands, so a replay frame re-renders at most one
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
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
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
