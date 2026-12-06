import type { Signal } from "@preact/signals";
import { useComputed, useSignal, useSignalEffect } from "@preact/signals";
import { useEffect, useMemo, useRef } from "preact/hooks";
import { type Curve, writeCurve } from "rescrawl";
import { useApp } from "../context";
import { LAYERS, scrub } from "../debug";
import { type Box, inkBounds, pickStroke, strokesInBox, strokesTouched } from "../hitTest";
import {
  buildStrokeOutline,
  type CurveKnobs,
  curveKnobs,
  fitStroke,
  type OutlineKnobs,
  outlineKnobs,
  writeStroke,
} from "../ink";
import { type Layer, prefs } from "../prefs";
import type { Brush, Stroke } from "../stroke";
import { eventTime, strokeEnd, strokeStart, timeNow } from "../stroke";
import { useStrokes } from "../strokeStore";
import { TAP_MS, TAP_PX, useGestures } from "../hooks/useGestures";
import { brushes, eraser } from "./Brushes";
import { drawInk } from "./drawInk";

const INK_CHUNK = 128; // strokes per band
const PICK_PX = 8; // screen px from a stroke's edge
const ERASING_OPACITY = 0.3; // touched, not yet erased
const GHOST_OPACITY = 0.15; // scrubbed, under the part drawn so far
const DRAG_PX = 6; // screen px before a click is a drag
const BOX_PAD_PX = 6; // around the selected ink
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

type Action = {
  x: number;
  y: number;
  t0: number;
  moved: boolean;
  closing: boolean; // "eaten" by closing something
} & (
  | {
      kind: "draw";
      stroke: Stroke;
      // as the press found them
      curveOptions: CurveKnobs;
      outlineOptions: OutlineKnobs;
      // the last frame's, to skip work
      curve?: Curve;
    }
  | { kind: "erase"; last: { x: number; y: number } }
  | {
      kind: "select";
      from: { x: number; y: number };
      add: boolean;
      // in the selection box, so a drag moves the selection
      grab: boolean;
    }
);

function sameStrokes(a: Stroke[], b: Stroke[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function InkBand({
  strokes,
  pathOf,
  erasing,
  ghosted,
}: {
  strokes: Stroke[];
  pathOf: (s: Stroke) => string;
  erasing: Signal<Set<Stroke>>;
  ghosted: Map<Stroke, number>;
}) {
  const faded = erasing.value;
  return (
    <g>
      {strokes.map((s, j) => {
        const d = pathOf(s);
        const opacity = faded.has(s) ? ERASING_OPACITY : (ghosted.get(s) ?? 1);
        return opacity === 1 ? (
          drawInk(s, d, j)
        ) : (
          <g key={j} opacity={opacity}>
            {drawInk(s, d, j)}
          </g>
        );
      })}
    </g>
  );
}

type Live = { stroke: Stroke; d: string };

// separate, so each frame skips <Canvas>
function LiveStroke({ live }: { live: Signal<Live | null> }) {
  if (live.value === null) return null;
  return <g>{drawInk(live.value.stroke, live.value.d, "live")}</g>;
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
  return <Ring cx={p.x} cy={p.y} r={eraser.value.size / 2} />;
}

function SizePreview({
  tool,
  zoom,
}: {
  tool: Signal<Brush | "eraser" | null>;
  zoom: Signal<number>;
}) {
  const t = tool.value;
  if (t === null) return null;
  const px = t === "eraser" ? eraser.value.size : brushes.value[t].size * zoom.value;
  return <Ring cx="50%" cy="50%" r={px / 2} />;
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

// it takes presses, for its move cursor and so a drag
// inside moves the selection
function SelectionBox({ box, zoom }: { box: Box; zoom: Signal<number> }) {
  const pad = BOX_PAD_PX / zoom.value;
  return (
    <rect
      class="selection-box"
      x={box.x0 - pad}
      y={box.y0 - pad}
      width={box.x1 - box.x0 + 2 * pad}
      height={box.y1 - box.y0 + 2 * pad}
      fill="none"
      pointer-events="all"
      stroke={MARQUEE_COLOR}
      stroke-width="1"
      vector-effect="non-scaling-stroke"
    />
  );
}

// a subpath for each point, its cap draws the dot
function dots(points: { x: number; y: number }[]): string {
  return points.map((p) => `M${p.x} ${p.y}h0`).join("");
}

// width in screen px
function Mark({
  d,
  layer,
  width,
  cap,
}: {
  d: string;
  layer: Layer;
  width: number;
  cap?: "round" | "square";
}) {
  return (
    <path
      d={d}
      fill="none"
      stroke={LAYERS[layer].color}
      stroke-width={width}
      stroke-linecap={cap}
      vector-effect="non-scaling-stroke"
    />
  );
}

type Bezier = { x: number; y: number; c1x: number; c1y: number; c2x: number; c2y: number };

// each segment goes from a to b, shaped by a's handles
function Handles({ segments, layer }: { segments: [Bezier, Bezier][]; layer: Layer }) {
  return (
    <>
      <Mark
        d={segments
          .map(([a, b]) => `M${a.x} ${a.y}L${a.c1x} ${a.c1y}M${b.x} ${b.y}L${a.c2x} ${a.c2y}`)
          .join("")}
        layer={layer}
        width={1}
      />
      <Mark
        d={dots(
          segments.flatMap(([a]) => [
            { x: a.c1x, y: a.c1y },
            { x: a.c2x, y: a.c2y },
          ]),
        )}
        layer={layer}
        width={4.5}
        cap="round"
      />
    </>
  );
}

function NodeDots({ nodes }: { nodes: Curve["nodes"] }) {
  return (
    <>
      <Mark d={dots(nodes.filter((n) => !n.corner))} layer="nodes" width={5} cap="round" />
      <Mark d={dots(nodes.filter((n) => n.corner))} layer="nodes" width={8} cap="square" />
    </>
  );
}

// the fitted curve and its nodes over a selected stroke
// debug mode draws the layers picked in the panel,
// as they were at the scrubbed time
// `start`: when the first selected stroke began
function Inspect({ stroke, d, start }: { stroke: Stroke; d: string; start: number }) {
  const options = curveKnobs.value;
  const final = useMemo(() => fitStroke(stroke, options), [stroke, options]);
  const { debug, layers } = prefs.value;
  const at = debug && scrub.value !== null ? start + scrub.value : null;
  let drawn = stroke;
  let curve = final;
  let ink = d;
  if (at !== null && at < strokeEnd(stroke)) {
    // the points so far, fitted with the pen still down
    drawn = { ...stroke, points: stroke.points.filter((p) => p.t <= at) };
    if (drawn.points.length === 0) return null;
    curve = fitStroke(drawn, options, undefined, at);
    ink = writeStroke(drawn, curve, outlineKnobs.value);
  }
  const shown = (layer: Layer) =>
    debug ? layers.includes(layer) : layer === "curve" || layer === "nodes";
  const ns = curve.nodes;
  // none for the pen
  const shapes =
    shown("outlineNodes") || shown("outlineHandles")
      ? buildStrokeOutline(drawn, curve, outlineKnobs.value).shapes.map((shape) => shape.nodes)
      : [];
  return (
    <g>
      {/* over the stroke's faded ink */}
      {at !== null && drawInk(stroke, ink, "ink")}
      {/* a pen's ink is the curve */}
      {shown("outline") && stroke.brush === "brush" && <Mark d={ink} layer="outline" width={1} />}
      {shown("curve") && <Mark d={writeCurve(curve)} layer="curve" width={1.5} />}
      {shown("outlineHandles") && (
        <Handles
          segments={shapes.flatMap((cs) =>
            cs
              .map((a, i): [Bezier, Bezier] => [a, cs[(i + 1) % cs.length]])
              // a handle on its node: a straight segment
              .filter(([a]) => a.c1x !== a.x || a.c1y !== a.y),
          )}
          layer="outlineHandles"
        />
      )}
      {shown("outlineNodes") && (
        <Mark d={dots(shapes.flat())} layer="outlineNodes" width={5} cap="round" />
      )}
      {shown("handles") && (
        <Handles segments={ns.slice(0, -1).map((a, i) => [a, ns[i + 1]])} layer="handles" />
      )}
      {/* wider, so a point on a sample shows a ring */}
      {shown("samples") && <Mark d={dots(curve.samples)} layer="samples" width={5} cap="round" />}
      {shown("points") && <Mark d={dots(drawn.points)} layer="points" width={3} cap="round" />}
      {shown("nodes") && (
        <>
          <NodeDots nodes={ns.slice(0, curve.settled)} />
          {/* not settled, so they can still move */}
          <g opacity="0.4">
            <NodeDots nodes={ns.slice(curve.settled)} />
          </g>
        </>
      )}
    </g>
  );
}

export function Canvas() {
  const { view, sizePreview, tool, selected, setSelected, undo, redo, closingPress } = useApp();
  const store = useStrokes();

  const action = useRef<Action | null>(null);
  const drawLoopRef = useRef<number | null>(null);
  const live = useSignal<Live | null>(null);
  const marquee = useSignal<Box | null>(null);
  const erasing = useSignal<Set<Stroke>>(new Set());
  const hover = useSignal<{ x: number; y: number } | null>(null);
  // how far the selection is being dragged, content px
  const moving = useSignal<{ x: number; y: number } | null>(null);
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

  // the eraser's ring shows with any cursor setting
  // and under a finger, since nothing else shows its reach
  function ringed(e: PointerEvent): boolean {
    return e.pointerType !== "touch" || tool === "eraser";
  }

  function canvasPoint(e: PointerEvent): { x: number; y: number } {
    const rect = view.svgRef.current!.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  function pressDown(e: PointerEvent) {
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
      const grab = !e.shiftKey && (e.target as Element).classList.contains("selection-box");
      action.current = { ...press, kind: "select", from: pt, add: e.shiftKey, grab };
      return;
    }
    const stroke: Stroke = {
      points: [{ x: pt.x, y: pt.y, t: eventTime(e), ...pressure(e) }],
      zoom: Math.round(view.zoom.peek() * 100) / 100, // round for easier serializing
      brush: tool,
      ...brushes.value[tool],
      pointer: e.pointerType,
      dpr: window.devicePixelRatio,
    };
    action.current = {
      ...press,
      kind: "draw",
      stroke,
      curveOptions: curveKnobs.value,
      outlineOptions: outlineKnobs.value,
    };
    drawFrame();
  }

  function eraseAlong(erase: { last: { x: number; y: number } }, to: { x: number; y: number }) {
    const all = store.strokes.peek();
    const reach = eraser.peek().size / 2 / view.zoom.peek();
    const hits = strokesTouched(all, erase.last, to, reach);
    erase.last = to;
    const marked = erasing.peek();
    const added = [...hits].map((i) => all[i]).filter((s) => !marked.has(s));
    if (added.length > 0) erasing.value = new Set([...marked, ...added]);
  }

  function endAction() {
    if (drawLoopRef.current !== null) cancelAnimationFrame(drawLoopRef.current);
    drawLoopRef.current = null;
    action.current = null;
    live.value = null;
    marquee.value = null;
    moving.value = null;
    if (erasing.peek().size > 0) erasing.value = new Set();
  }

  useGestures(view.svgRef, {
    pan: view.pan,
    zoomAt: view.zoomAt,
    press: { down: pressDown, move: pressMove, up: pressUp, cancel: endAction },
    onTap: (fingers) => {
      if (fingers === 2) undo();
      else if (fingers === 3) redo();
    },
  });

  // capture, so the Escape doesn't also deselect
  useEffect(() => {
    const cancel = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (action.current?.kind === "erase" || moving.peek() !== null) {
        endAction();
        e.stopImmediatePropagation();
      }
    };
    window.addEventListener("keydown", cancel, { capture: true });
    return () => window.removeEventListener("keydown", cancel, { capture: true });
  }, []);

  function drawFrame() {
    const a = action.current;
    if (a?.kind !== "draw") return;
    // no dot flash on a closing tap
    const maybeTap = a.closing && !a.moved && performance.now() - a.t0 < TAP_MS;
    if (maybeTap) {
      live.value = null;
    } else {
      a.curve = fitStroke(a.stroke, a.curveOptions, a.curve, timeNow());
      live.value = { stroke: a.stroke, d: writeStroke(a.stroke, a.curve, a.outlineOptions) };
    }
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
    } else if (a.grab) {
      if (moving.value !== null || travel > DRAG_PX) {
        moving.value = { x: pt.x - a.from.x, y: pt.y - a.from.y };
      }
    } else if (marquee.value !== null || travel > DRAG_PX) {
      marquee.value = { x0: a.from.x, y0: a.from.y, x1: pt.x, y1: pt.y };
    }
  }

  function pressUp(e: PointerEvent) {
    const a = action.current;
    if (a === null) return;
    const box = marquee.peek();
    const marked = erasing.peek();
    const offset = moving.peek();
    endAction();
    if (a.closing && !a.moved && e.timeStamp - a.t0 < TAP_MS) return;
    if (a.kind === "draw") {
      // end dwell
      const { stroke } = a;
      const last = stroke.points[stroke.points.length - 1];
      stroke.points.push({ ...last, t: Math.max(eventTime(e), last.t) });
      const curve = fitStroke(stroke, a.curveOptions, a.curve);
      curves.set(stroke, curve);
      paths.set(stroke, writeStroke(stroke, curve, a.outlineOptions));
      store.append(stroke);
      return;
    }
    if (e.type === "pointercancel") return;
    if (a.kind === "erase") {
      if (marked.size === 0) return;
      store.replace(store.strokes.peek().filter((s) => !marked.has(s)));
      setSelected([]);
      return;
    }
    if (offset !== null) {
      const { x: dx, y: dy } = offset;
      const moved = new Set(selected);
      store.replace(
        strokes.map((s, i) =>
          moved.has(i)
            ? { ...s, points: s.points.map((p) => ({ ...p, x: p.x + dx, y: p.y + dy })) }
            : s,
        ),
      );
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
  // debug mode's scrubber fades the selected strokes
  const scrubbing = useComputed(() => prefs.value.debug && scrub.value !== null).value;
  const dragging = useComputed(() => moving.value !== null).value;
  // a drag moves the selected strokes' ink
  // into the group over the bands
  const ghosted = useMemo(() => {
    const opacity = dragging ? 0 : GHOST_OPACITY;
    return new Map(scrubbing || dragging ? selected.map((i) => [strokes[i], opacity]) : []);
  }, [scrubbing, dragging, selected, strokes]);
  const shift = useComputed(() => {
    const m = moving.value;
    return m === null ? undefined : `translate(${m.x} ${m.y})`;
  });
  const start = Math.min(...selected.map((i) => strokeStart(strokes[i])));
  const bounds = useMemo(
    () => (selected.length === 0 ? null : inkBounds(selected.map((i) => strokes[i]))),
    [selected, strokes],
  );
  // an outline knob keeps the curves
  const curveOptions = curveKnobs.value;
  const outlineOptions = outlineKnobs.value;
  const curves = useMemo(() => new WeakMap<Stroke, Curve>(), [curveOptions]);
  const paths = useMemo(() => new WeakMap<Stroke, string>(), [curveOptions, outlineOptions]);
  function pathOf(s: Stroke): string {
    let d = paths.get(s);
    if (d !== undefined) return d;
    let curve = curves.get(s);
    if (curve === undefined) {
      curve = fitStroke(s, curveOptions);
      curves.set(s, curve);
    }
    d = writeStroke(s, curve, outlineOptions);
    paths.set(s, d);
    return d;
  }

  // a new stroke re-renders one band
  const bandsRef = useRef<Stroke[][]>([]);
  const bands = useMemo(() => {
    const next: Stroke[][] = [];
    for (let i = 0; i < strokes.length; i += INK_CHUNK) {
      const chunk = strokes.slice(i, i + INK_CHUNK);
      const old = bandsRef.current[next.length];
      next.push(old && sameStrokes(old, chunk) ? old : chunk);
    }
    bandsRef.current = next;
    return next;
  }, [strokes]);

  let cursor = "";
  // the drag captures the pointer, so it's off the box
  if (tool === "select") cursor = dragging ? "select moving" : "select";
  else if (prefs.value.cursor === "circle") cursor = "no-crosshair";

  return (
    <svg
      ref={view.svgRef}
      id="canvas-svg"
      class={cursor}
      onPointerDown={(e) => (hover.value = ringed(e) ? canvasPoint(e) : null)}
      onPointerMove={(e) => {
        if (ringed(e)) hover.value = canvasPoint(e);
      }}
      onPointerLeave={() => (hover.value = null)}
      // stylus long press
      onContextMenu={(e) => e.preventDefault()}
      // a page selection would drag as an image
      onDragStart={(e) => e.preventDefault()}
      // iOS ignores user-select: none for the text loupe
      // on a tap then a held press, WebKit bug 296492
      onTouchStart={(e) => {
        e.preventDefault();
        // the prevented touch doesn't blur a focused input
        (document.activeElement as HTMLElement | null)?.blur();
      }}
    >
      <g transform={view.transform}>
        {bands.map((band, i) => (
          <InkBand key={i} strokes={band} pathOf={pathOf} erasing={erasing} ghosted={ghosted} />
        ))}
        <LiveStroke live={live} />
        <g transform={shift}>
          {bounds !== null && <SelectionBox box={bounds} zoom={view.zoom} />}
          {dragging && (
            <g opacity={scrubbing ? GHOST_OPACITY : undefined}>
              {selected.map((i) => drawInk(strokes[i], pathOf(strokes[i]), i))}
            </g>
          )}
          {selected.map((i) => (
            <Inspect key={i} stroke={strokes[i]} d={pathOf(strokes[i])} start={start} />
          ))}
        </g>
        <Marquee box={marquee} />
      </g>
      {(tool === "pen" || tool === "brush") && prefs.value.cursor !== "crosshair" && (
        <BrushCursor at={hover} size={brushes.value[tool].size} zoom={view.zoom} />
      )}
      {tool === "eraser" && <EraserCursor at={hover} />}
      <SizePreview tool={sizePreview} zoom={view.zoom} />
    </svg>
  );
}
