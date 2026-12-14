import type { Signal } from "@preact/signals";
import { useComputed, useSignal, useSignalEffect } from "@preact/signals";
import { useEffect, useMemo, useRef } from "preact/hooks";
import {
  type Curve,
  type LiveCurve,
  makeFitCurve,
  type Outline,
  startCurve,
  writeCurve,
} from "rescrawl";
import type { Box } from "../bounds";
import { useApp } from "../context";
import { ACCENT, ACCENT_LINE, debugShows, LAYERS, SAME_COLOR, SAME_PX, scrub } from "../debug";
import {
  bend,
  fromCubics,
  moveHandle,
  moveNodes,
  moveStrokes,
  nearestU,
  setCorner,
  split,
  type XY,
} from "../edit";
import { inkBounds, pickStroke, strokesInBox, strokesTouched } from "../hitTest";
import { TAP_MS, TAP_PX, useGestures } from "../hooks/useGestures";
import {
  curveKnobs,
  editedCurve,
  fitStroke,
  nodesOf,
  outlineKnobs,
  outlinerFor,
  strokeCurve,
  writeInk,
  writeStroke,
} from "../ink";
import { type Layer, prefs } from "../prefs";
import type { Brush, EditNode, Stroke } from "../stroke";
import { eventTime, strokeEnd, strokeStart, timeNow } from "../stroke";
import { useStrokes } from "../strokeStore";
import { brushes, screenSize, strokeSize } from "./Brushes";
import { drawInk } from "./drawInk";
import { clamp } from "../math";

const INK_CHUNK = 128; // strokes per band
const PICK_PX = 8; // screen px from a stroke's edge
// the eraser's width in screen px, more for a finger
const ERASER_PX = 12;
const ERASER_TOUCH_PX = 24;
// the eraser's trail: its width at the pointer,
// thinning to nothing at the tail; a point lasts TRAIL_MS
const TRAIL_MS = 200;
const TRAIL_OPACITY = 0.15;
const ERASING_OPACITY = 0.3; // touched, not yet erased
const GHOST_OPACITY = 0.15; // scrubbed, under the part drawn so far
const DRAG_PX = 6; // screen px before a click is a drag
const BOX_PAD_PX = 1; // around the selected ink
const HIT_PX = 10; // screen px from a node or handle
const SEGMENT_PX = 12; // screen px wide, to pick a segment
const DOUBLE_MS = 400; // between the taps of a double tap
const RING_PX = 7; // the hover ring around a node or handle
const TIP_PX = 4; // a handle tip's center to its points
// centerlines, screen px: a selected stroke's, a hovered
// stroke's, and the segments being edited
const CENTERLINE_PX = 1.5;
const HOVER_PX = 2.5;
const SEGMENT_LINE_PX = 1;
const EDITED_COLOR = "#7c3aed";
const HOLE_COLOR = "#fff";
// each layer's spacing is TEXTURE_STEP times the last
const TEXTURE_LAYERS = 3;
export const TEXTURE_STEP = 4;
const FADE_FROM_PX = 6;
export const FADE_TO_PX = 24;
const DOT_ALPHA = 0.14;
const LINE_ALPHA = 0.05;

function textureFade(px: number): number {
  const u = Math.log(px / FADE_FROM_PX) / Math.log(FADE_TO_PX / FADE_FROM_PX);
  const c = clamp(u, 0, 1);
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
      // with the knobs as the press found them
      live: LiveCurve<{ curve: Curve; outline?: Outline }>;
    }
  | { kind: "erase"; last: XY; reach: number }
  | {
      kind: "select";
      from: XY;
      add: boolean;
      // the stroke pressed
      hit: number | null;
      // on a stroke or in the selection box, so a drag
      // moves the selection
      grab: boolean;
    }
  | EditAction
);

// a node, handle or segment of the stroke being edited
type Part = { kind: "node" | "in" | "out" | "segment"; k: number };

type EditAction = {
  kind: "edit";
  from: XY;
  part: Part;
  // where on a segment it was pressed
  u: number;
  // as the press found them
  nodes: EditNode[];
  fit: Curve;
  // the nodes a drag moves, and the picks after a click
  moves: number[];
  click: number[];
  add: boolean;
  // went further than DRAG_PX, so it isn't a click
  far: boolean;
};

// a curve being reshaped, and its ink
type Draft = { nodes: EditNode[]; ink: string };

// a target's data-part is "kind k"
function partOf(el: Element): Part | null {
  const part = el.getAttribute("data-part");
  if (part == null) return null;
  const [kind, k] = part.split(" ");
  return { kind: kind as Part["kind"], k: Number(k) };
}

type Handle = { k: number; side: "in" | "out" };

const tipOf = (ns: EditNode[], { k, side }: Handle): XY =>
  side === "in" ? { x: ns[k].ix, y: ns[k].iy } : { x: ns[k].ox, y: ns[k].oy };

// onto the nearest of the directions 45° apart
function snap(dx: number, dy: number): XY {
  const a = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
  const along = dx * Math.cos(a) + dy * Math.sin(a);
  return { x: Math.cos(a) * along, y: Math.sin(a) * along };
}

// Shift keeps a node's move or a handle's direction to
// 45° steps, Alt frees a handle from the other one
function dragged(a: EditAction, to: XY, e: PointerEvent): EditNode[] {
  let dx = to.x - a.from.x;
  let dy = to.y - a.from.y;
  const { kind, k } = a.part;
  if (kind === "segment") return bend(a.nodes, k, a.u, dx, dy);
  if (kind === "node") {
    if (e.shiftKey) ({ x: dx, y: dy } = snap(dx, dy));
    return moveNodes(a.nodes, a.moves, dx, dy);
  }
  const n = a.nodes[k];
  const tip = tipOf(a.nodes, { k, side: kind });
  let h = { x: tip.x - n.x + dx, y: tip.y - n.y + dy };
  if (e.shiftKey) h = snap(h.x, h.y);
  return moveHandle(a.nodes, k, kind, { x: n.x + h.x, y: n.y + h.y }, e.altKey);
}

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
  if (live.value == null) return null;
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

function ToolCursor({
  at,
  tool,
  zoom,
}: {
  at: Signal<{ x: number; y: number } | null>;
  tool: Brush | "eraser";
  zoom: Signal<number>;
}) {
  const p = at.value;
  if (p == null) return null;
  const size = tool === "eraser" ? ERASER_PX : screenSize(tool, zoom.value);
  return <Ring cx={p.x} cy={p.y} r={size / 2} />;
}

type TrailPoint = { x: number; y: number; t: number };

function EraserTrail({ trail }: { trail: Signal<TrailPoint[]> }) {
  const ps = trail.value;
  return (
    <g opacity={TRAIL_OPACITY} stroke="#8a8580" stroke-linecap="round">
      {ps.map((p, i) => {
        const a = ps[Math.max(0, i - 1)];
        const width = (ERASER_PX * (i + 1)) / ps.length;
        return <line key={i} x1={a.x} y1={a.y} x2={p.x} y2={p.y} stroke-width={width} />;
      })}
    </g>
  );
}

function SizePreview({ tool, zoom }: { tool: Signal<Brush | null>; zoom: Signal<number> }) {
  const t = tool.value;
  if (t == null) return null;
  return <Ring cx="50%" cy="50%" r={screenSize(t, zoom.value) / 2} />;
}

// a mouse reports a fixed 0.5
function pressure(e: PointerEvent): { p?: number } {
  return e.pointerType === "pen" ? { p: e.pressure } : {};
}

function Marquee({ box }: { box: Signal<Box | null> }) {
  const b = box.value;
  if (b == null) return null;
  return (
    <rect
      x={b.x0}
      y={b.y0}
      width={b.x1 - b.x0}
      height={b.y1 - b.y0}
      fill={ACCENT}
      fill-opacity="0.1"
      stroke={ACCENT}
      stroke-width="1"
      vector-effect="non-scaling-stroke"
    />
  );
}

// it takes presses, so a drag inside moves the
// selection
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
      stroke={ACCENT}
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
  color,
  width,
  cap,
}: {
  d: string;
  color: string;
  width: number;
  cap?: "round" | "square";
}) {
  return (
    <path
      d={d}
      fill="none"
      stroke={color}
      stroke-width={width}
      stroke-linecap={cap}
      vector-effect="non-scaling-stroke"
    />
  );
}

// a centerline, width in screen px
function Line({ d, color, width }: { d: string; color: string; width: number }) {
  return (
    <path
      d={d}
      fill="none"
      stroke={color}
      stroke-width={width}
      stroke-linecap="round"
      stroke-linejoin="round"
      vector-effect="non-scaling-stroke"
    />
  );
}

type Bezier = { x: number; y: number; c1x: number; c1y: number; c2x: number; c2y: number };

// a segment from a to b, shaped by a's handles:
// each end and its handle's tip
function armsOf(a: Bezier, b: Bezier): [XY, XY][] {
  return [
    [a, { x: a.c1x, y: a.c1y }],
    [b, { x: a.c2x, y: a.c2y }],
  ];
}

// lines from the nodes to the tips, in the layer's tint,
// and the tips as filled diamonds, so they don't read
// as nodes
function Handles({ arms, layer, zoom }: { arms: [XY, XY][]; layer: Layer; zoom: Signal<number> }) {
  const { color, line = color } = LAYERS[layer];
  const r = TIP_PX / zoom.value;
  return (
    <>
      <Mark
        d={arms.map(([n, tip]) => `M${n.x} ${n.y}L${tip.x} ${tip.y}`).join("")}
        color={line}
        width={1}
      />
      <path
        d={arms.map(([, t]) => `M${t.x} ${t.y - r}l${r} ${r}l${-r} ${r}l${-r} ${-r}z`).join("")}
        fill={color}
      />
    </>
  );
}

// with both shown, a point and a sample within SAME_PX
// of each other draw as one dot, so those that moved
// stand out
function PointsAndSamples({
  points,
  samples,
  zoom,
}: {
  points: XY[] | null;
  samples: XY[] | null;
  zoom: Signal<number>;
}) {
  const z = zoom.value;
  const [movedPoints, movedSamples, same] = useMemo(() => {
    if (points == null || samples == null) return [points ?? [], samples ?? [], []];
    const reach = SAME_PX / z;
    const cell = (p: XY) => `${Math.floor(p.x / reach)} ${Math.floor(p.y / reach)}`;
    const grid = new Map<string, number[]>();
    samples.forEach((q, i) => {
      const key = cell(q);
      const list = grid.get(key);
      if (list == null) grid.set(key, [i]);
      else list.push(i);
    });
    const kept = new Set<number>();
    const moved: XY[] = [];
    const same: XY[] = [];
    for (const p of points) {
      const cx = Math.floor(p.x / reach);
      const cy = Math.floor(p.y / reach);
      let found = false;
      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          for (const i of grid.get(`${cx + dx} ${cy + dy}`) ?? []) {
            const q = samples[i];
            if (Math.hypot(q.x - p.x, q.y - p.y) > reach) continue;
            kept.add(i);
            found = true;
          }
        }
      }
      (found ? same : moved).push(p);
    }
    return [moved, samples.filter((_, i) => !kept.has(i)), same];
  }, [points, samples, z]);
  return (
    <>
      <Mark d={dots(same)} color={SAME_COLOR} width={5} cap="round" />
      <Mark d={dots(movedSamples)} color={LAYERS.samples.color} width={6} cap="round" />
      <Mark d={dots(movedPoints)} color={LAYERS.points.color} width={4} cap="round" />
    </>
  );
}

type Corner = { x: number; y: number; corner: boolean };

// hollow, or filled when `picked`
// corners are square
function NodeDots({ nodes, picked = false }: { nodes: Corner[]; picked?: boolean }) {
  const smooth = dots(nodes.filter((n) => !n.corner));
  const corners = dots(nodes.filter((n) => n.corner));
  const { color } = LAYERS.nodes;
  return (
    <>
      <Mark d={smooth} color={color} width={9} cap="round" />
      <Mark d={corners} color={color} width={9} cap="square" />
      {!picked && <Mark d={smooth} color={HOLE_COLOR} width={5} cap="round" />}
      {!picked && <Mark d={corners} color={HOLE_COLOR} width={5} cap="square" />}
    </>
  );
}

// debug mode's mark on the nodes edited by hand
function EditedDots({ nodes }: { nodes: EditNode[] }) {
  return (
    <Mark d={dots(nodes.filter((n) => n.edited))} color={EDITED_COLOR} width={3} cap="round" />
  );
}

// the layers debug mode draws under the curve's
function DebugLayers({
  stroke,
  curve,
  zoom,
}: {
  stroke: Stroke;
  curve: Curve;
  zoom: Signal<number>;
}) {
  const { debug, layers } = prefs.value;
  const shown = (layer: Layer) => debug && layers.includes(layer);
  // none for the pen
  const shapes =
    shown("outlineNodes") || shown("outlineHandles")
      ? (outlinerFor(stroke, outlineKnobs.value)?.(curve).shapes.map((shape) => shape.nodes) ?? [])
      : [];
  return (
    <>
      {shown("outlineHandles") && (
        <Handles
          arms={shapes.flatMap((cs) =>
            // a handle on its node: a straight segment
            cs.flatMap((a, i) =>
              a.c1x !== a.x || a.c1y !== a.y ? armsOf(a, cs[(i + 1) % cs.length]) : [],
            ),
          )}
          layer="outlineHandles"
          zoom={zoom}
        />
      )}
      {shown("outlineNodes") && (
        <Mark d={dots(shapes.flat())} color={LAYERS.outlineNodes.color} width={5} cap="round" />
      )}
      {(shown("points") || shown("samples")) && (
        <PointsAndSamples
          points={shown("points") ? stroke.points : null}
          samples={shown("samples") ? curve.samples : null}
          zoom={zoom}
        />
      )}
    </>
  );
}

// the curve over a selected stroke
// debug mode draws the layers picked in the panel,
// as they were at the scrubbed time
// `start`: when the first selected stroke began
function Inspect({
  stroke,
  curve: final,
  d,
  start,
  zoom,
}: {
  stroke: Stroke;
  curve: Curve;
  d: string;
  start: number;
  zoom: Signal<number>;
}) {
  const { debug, layers } = prefs.value;
  const at = scrub.value == null ? null : start + scrub.value;
  let drawn = stroke;
  let curve = final;
  let ink = d;
  if (at != null && at < strokeEnd(stroke)) {
    // the points so far, fitted with the pen still down
    drawn = { ...stroke, points: stroke.points.filter((p) => p.t <= at) };
    if (drawn.points.length === 0) return null;
    curve = fitStroke(drawn, curveKnobs.value, at);
    ink = writeStroke(drawn, curve, outlineKnobs.value);
  }
  const shown = (layer: Layer) => debug && layers.includes(layer);
  const ns = curve.nodes;
  return (
    <g>
      {/* over the stroke's faded ink */}
      {at != null && drawInk(stroke, ink, "ink")}
      <Line d={writeCurve(curve)} color={ACCENT} width={CENTERLINE_PX} />
      <DebugLayers stroke={drawn} curve={curve} zoom={zoom} />
      {shown("handles") && (
        <Handles
          arms={ns.slice(0, -1).flatMap((a, i) => armsOf(a, ns[i + 1]))}
          layer="handles"
          zoom={zoom}
        />
      )}
      {shown("nodes") && (
        <>
          <NodeDots nodes={ns.slice(0, curve.settled)} />
          {/* not settled, so they can still move */}
          <g opacity="0.4">
            <NodeDots nodes={ns.slice(curve.settled)} />
          </g>
        </>
      )}
      {/* the scrubbed fit has other nodes */}
      {shown("nodes") && stroke.nodes != null && curve === final && (
        <EditedDots nodes={stroke.nodes} />
      )}
    </g>
  );
}

function segmentPath(ns: EditNode[], k: number): string {
  const a = ns[k];
  const b = ns[k + 1];
  return `M${a.x} ${a.y}C${a.ox} ${a.oy} ${b.ix} ${b.iy} ${b.x} ${b.y}`;
}

// the stylesheet shows it while the target before it
// is hovered
function HoverRing({ x, y, r }: { x: number; y: number; r: number }) {
  return (
    <circle
      class="hover"
      cx={x}
      cy={y}
      r={r}
      fill="none"
      stroke="transparent"
      stroke-width={1.5}
      vector-effect="non-scaling-stroke"
    />
  );
}

// where presses land: the segments, the handles shown,
// and the nodes over them, each with a ring or line
// after it that shows while it's hovered
function CurveTargets({ ns, handles, zoom }: { ns: EditNode[]; handles: Handle[]; zoom: number }) {
  const hit = HIT_PX / zoom;
  const ring = RING_PX / zoom;
  return (
    <>
      {ns
        .slice(0, -1)
        .flatMap((_, k) => [
          <path
            key={`s${k}`}
            class="edit-segment"
            data-part={`segment ${k}`}
            d={segmentPath(ns, k)}
            fill="none"
            stroke="transparent"
            stroke-width={SEGMENT_PX}
            vector-effect="non-scaling-stroke"
            pointer-events="stroke"
          />,
          <path
            key={`s${k}h`}
            class="hover"
            d={segmentPath(ns, k)}
            fill="none"
            stroke="transparent"
            stroke-width={HOVER_PX}
            vector-effect="non-scaling-stroke"
          />,
        ])}
      {handles.flatMap((h) => {
        const p = tipOf(ns, h);
        const key = `${h.side} ${h.k}`;
        return [
          <circle
            key={key}
            class="edit-point"
            data-part={key}
            cx={p.x}
            cy={p.y}
            r={hit}
            fill="transparent"
            pointer-events="all"
          />,
          <HoverRing key={`${key}h`} x={p.x} y={p.y} r={ring} />,
        ];
      })}
      {/* over the handles, for one on its node */}
      {ns.flatMap((n, k) => [
        <circle
          key={`n${k}`}
          class="edit-point"
          data-part={`node ${k}`}
          cx={n.x}
          cy={n.y}
          r={hit}
          fill="transparent"
          pointer-events="all"
        />,
        <HoverRing key={`n${k}h`} x={n.x} y={n.y} r={ring} />,
      ])}
    </>
  );
}

// the hovered stroke's centerline, so it shows what a
// press selects
function HoverLine({
  hot,
  strokes,
  skip,
  curveOf,
}: {
  hot: Signal<number | null>;
  strokes: Stroke[];
  skip: number | null;
  curveOf: (s: Stroke) => Curve;
}) {
  const i = hot.value;
  if (i == null || i === skip || i >= strokes.length) return null;
  return <Line d={writeCurve(curveOf(strokes[i]))} color={ACCENT} width={HOVER_PX} />;
}

// the reshaped stroke's ink, under the debug layers
function DraftInk({ stroke, draft }: { stroke: Stroke; draft: Signal<Draft | null> }) {
  const d = draft.value;
  return d == null ? null : <g>{drawInk(stroke, d.ink, "draft")}</g>;
}

// the stroke being node edited: the debug layers, its
// curve and nodes, the picked nodes' handles and their
// neighbors' facing ones, or the picked segment's, and
// their targets
// It reads the picks, so picking skips <Canvas>
function EditOverlay({
  stroke,
  curve,
  draft,
  zoom,
}: {
  stroke: Stroke;
  curve: Curve;
  draft: Signal<Draft | null>;
  zoom: Signal<number>;
}) {
  const { nodeEdit } = useApp();
  const options = curveKnobs.value;
  const own = useMemo(() => nodesOf(stroke, options), [stroke, options]);
  const edit = nodeEdit.value;
  const d = draft.value;
  if (edit == null) return null;
  const ns = d?.nodes ?? own;
  const last = ns.length - 1;
  const picks = edit.nodes.filter((k) => k <= last);
  const seg = edit.segment != null && edit.segment.k < last ? edit.segment.k : null;
  const shown = new Map<string, Handle>();
  const show = (k: number, side: "in" | "out") => {
    if (side === "in" ? k > 0 && k <= last : k >= 0 && k < last) {
      shown.set(`${side}${k}`, { k, side });
    }
  };
  for (const k of picks) {
    show(k - 1, "out");
    show(k, "in");
    show(k, "out");
    show(k + 1, "in");
  }
  if (seg != null) {
    show(seg, "out");
    show(seg + 1, "in");
  }
  const handles = [...shown.values()];
  const picked = new Set(picks);
  // the stylesheet's hover color
  return (
    <g style={{ color: ACCENT }}>
      <DebugLayers stroke={stroke} curve={curve} zoom={zoom} />
      <Line
        d={ns
          .slice(0, -1)
          .map((_, k) => segmentPath(ns, k))
          .join("")}
        color={ACCENT_LINE}
        width={SEGMENT_LINE_PX}
      />
      {seg != null && <Line d={segmentPath(ns, seg)} color={ACCENT} width={HOVER_PX} />}
      <Handles arms={handles.map((h) => [ns[h.k], tipOf(ns, h)])} layer="handles" zoom={zoom} />
      <NodeDots nodes={ns.filter((_, k) => !picked.has(k))} />
      <NodeDots nodes={picks.map((k) => ns[k])} picked />
      {prefs.value.debug && <EditedDots nodes={ns} />}
      <CurveTargets ns={ns} handles={handles} zoom={zoom.value} />
    </g>
  );
}

export function Canvas() {
  const {
    view,
    sizePreview,
    tool,
    selected,
    setSelected,
    nodeEdit,
    editNodes,
    editCurve,
    undo,
    redo,
    closingPress,
  } = useApp();
  const store = useStrokes();

  const action = useRef<Action | null>(null);
  const drawLoopRef = useRef<number | null>(null);
  const live = useSignal<Live | null>(null);
  const marquee = useSignal<Box | null>(null);
  const erasing = useSignal<Set<Stroke>>(new Set());
  const hover = useSignal<{ x: number; y: number } | null>(null);
  const trail = useSignal<TrailPoint[]>([]);
  const trailFrame = useRef<number | null>(null);
  // how far the selection is being dragged, content px
  const moving = useSignal<{ x: number; y: number } | null>(null);
  const draft = useSignal<Draft | null>(null);
  const lastTap = useRef<{ t: number; key: string } | null>(null);
  // the stroke under the pointer, checked once a frame
  const hot = useSignal<number | null>(null);
  const hotAt = useRef<{ x: number; y: number } | null>(null);
  const hotFrame = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (drawLoopRef.current != null) cancelAnimationFrame(drawLoopRef.current);
      if (hotFrame.current != null) cancelAnimationFrame(hotFrame.current);
      if (trailFrame.current != null) cancelAnimationFrame(trailFrame.current);
    },
    [],
  );

  // with the select tool, not pressed, and not a finger
  function trackHot(e: PointerEvent | null) {
    const on = e != null && tool === "select" && e.pointerType !== "touch";
    hotAt.current = on && action.current == null ? { x: e.clientX, y: e.clientY } : null;
    if (hotFrame.current != null) return;
    hotFrame.current = requestAnimationFrame(() => {
      hotFrame.current = null;
      const at = hotAt.current;
      let next: number | null = null;
      if (at != null) {
        const p = view.svgToContent(at.x, at.y);
        next = pickStroke(store.strokes.peek(), p.x, p.y, PICK_PX / view.zoom.peek());
      }
      if (next !== hot.peek()) hot.value = next;
    });
  }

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
      const width = e.pointerType === "touch" ? ERASER_TOUCH_PX : ERASER_PX;
      const reach = width / 2 / view.zoom.peek();
      const erase = { ...press, kind: "erase" as const, last: pt, reach };
      action.current = erase;
      eraseAlong(erase, e);
      return;
    }
    if (tool === "select") {
      const el = e.target as Element;
      const part = partOf(el);
      const edit = nodeEdit.peek();
      if (part != null && edit != null) {
        const s = strokes[selected[0]];
        const fit = fitStroke(s, curveKnobs.value);
        const nodes = s.nodes ?? fromCubics(fit.nodes);
        const u = part.kind === "segment" ? nearestU(nodes, part.k, pt) : 0;
        let moves = edit.nodes;
        let click = moves;
        if (part.kind === "node") {
          // a press picks the node, Shift adds it, and a
          // click without Shift leaves it the one picked
          // Shift-clicking a picked one unpicks it
          const { k } = part;
          const has = moves.includes(k);
          if (!has) moves = e.shiftKey ? [...moves, k] : [k];
          click = !e.shiftKey ? [k] : has ? moves.filter((j) => j !== k) : moves;
          editNodes(moves);
        }
        action.current = {
          ...press,
          kind: "edit",
          from: pt,
          part,
          u,
          nodes,
          fit,
          moves,
          click,
          add: e.shiftKey,
          far: false,
        };
        return;
      }
      // a press on a stroke selects it, so a drag moves
      // it, but on the one being edited picks nodes
      const hit = pickStroke(strokes, pt.x, pt.y, PICK_PX / view.zoom.peek());
      let grab = false;
      if (hit != null && !e.shiftKey && !closing && !(edit != null && hit === selected[0])) {
        if (!selected.includes(hit)) setSelected([hit]);
        grab = true;
      } else {
        grab = !e.shiftKey && el.classList.contains("selection-box");
      }
      hot.value = null;
      action.current = { ...press, kind: "select", from: pt, add: e.shiftKey, hit, grab };
      return;
    }
    // the hand's drags pan before they get here
    if (tool === "hand") return;
    const stroke: Stroke = {
      points: [{ x: pt.x, y: pt.y, t: eventTime(e), ...pressure(e) }],
      zoom: Math.round(view.zoom.peek() * 100) / 100, // round for easier serializing
      brush: tool,
      ...brushes.value[tool],
      size: strokeSize(tool, view.zoom.peek()),
      pointer: e.pointerType,
      dpr: window.devicePixelRatio,
    };
    action.current = {
      ...press,
      kind: "draw",
      stroke,
      live: startCurve(
        makeFitCurve({ ...curveKnobs.value, zoom: stroke.zoom }),
        outlinerFor(stroke, outlineKnobs.value),
      ),
    };
    drawFrame();
  }

  function eraseAlong(erase: { last: XY; reach: number }, e: PointerEvent) {
    const to = view.svgToContent(e.clientX, e.clientY);
    extendTrail(e);
    const all = store.strokes.peek();
    const hits = strokesTouched(all, erase.last, to, erase.reach);
    erase.last = to;
    const marked = erasing.peek();
    const added = [...hits].map((i) => all[i]).filter((s) => !marked.has(s));
    if (added.length > 0) erasing.value = new Set([...marked, ...added]);
  }

  // the newest point stays while the eraser is down
  function extendTrail(e: PointerEvent) {
    trail.value = [...trail.peek(), { ...canvasPoint(e), t: performance.now() }];
    if (trailFrame.current == null) trailFrame.current = requestAnimationFrame(fadeTrail);
  }
  function fadeTrail() {
    const now = performance.now();
    const ps = trail.peek();
    const held = action.current?.kind === "erase";
    const kept = ps.filter((p, i) => now - p.t < TRAIL_MS || (held && i === ps.length - 1));
    if (kept.length < ps.length) trail.value = kept;
    trailFrame.current = kept.length > 0 ? requestAnimationFrame(fadeTrail) : null;
  }

  function endAction() {
    if (drawLoopRef.current != null) cancelAnimationFrame(drawLoopRef.current);
    drawLoopRef.current = null;
    action.current = null;
    live.value = null;
    marquee.value = null;
    moving.value = null;
    draft.value = null;
    if (erasing.peek().size > 0) erasing.value = new Set();
  }

  useGestures(view.svgRef, {
    pan: view.pan,
    zoomAt: view.zoomAt,
    press: { down: pressDown, move: pressMove, up: pressUp, cancel: endAction },
    pans: tool === "hand",
    onTap: (fingers) => {
      if (fingers === 2) undo();
      else if (fingers === 3) redo();
    },
  });

  // capture, so the Escape doesn't also deselect
  useEffect(() => {
    const cancel = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (action.current?.kind === "erase" || moving.peek() != null || draft.peek() != null) {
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
      live.value = { stroke: a.stroke, d: writeInk(a.live.draw(a.stroke.points, timeNow())) };
    }
    drawLoopRef.current = requestAnimationFrame(drawFrame);
  }

  function pressMove(e: PointerEvent) {
    const a = action.current;
    if (a == null) return;
    const travel = Math.hypot(e.clientX - a.x, e.clientY - a.y);
    if (travel > TAP_PX) a.moved = true;
    const pt = view.svgToContent(e.clientX, e.clientY);
    if (a.kind === "erase") eraseAlong(a, e);
    else if (a.kind === "draw") {
      a.stroke.points.push({ x: pt.x, y: pt.y, t: eventTime(e), ...pressure(e) });
    } else if (a.kind === "edit") {
      // any move reshapes, so small ones can be made
      if (travel > DRAG_PX) a.far = true;
      const nodes = dragged(a, pt, e);
      const curve = editedCurve(a.fit, nodes);
      draft.value = { nodes, ink: writeStroke(strokes[selected[0]], curve, outlineKnobs.value) };
    } else if (a.grab) {
      if (moving.value != null || travel > DRAG_PX) {
        moving.value = { x: pt.x - a.from.x, y: pt.y - a.from.y };
      }
    } else if (marquee.value != null || travel > DRAG_PX) {
      marquee.value = {
        x0: Math.min(a.from.x, pt.x),
        y0: Math.min(a.from.y, pt.y),
        x1: Math.max(a.from.x, pt.x),
        y1: Math.max(a.from.y, pt.y),
      };
    }
  }

  function pressUp(e: PointerEvent) {
    const a = action.current;
    if (a == null) return;
    const box = marquee.peek();
    const marked = erasing.peek();
    const offset = moving.peek();
    const reshaped = draft.peek();
    endAction();
    if (a.closing && !a.moved && e.timeStamp - a.t0 < TAP_MS) return;
    if (a.kind === "draw") {
      // end dwell
      const { stroke } = a;
      const last = stroke.points[stroke.points.length - 1];
      stroke.points.push({ ...last, t: Math.max(eventTime(e), last.t) });
      const ink = a.live.end(stroke.points);
      curves.set(stroke, ink.curve);
      paths.set(stroke, writeInk(ink));
      store.append(stroke);
      return;
    }
    if (e.type === "pointercancel") return;
    if (a.kind === "edit") {
      const { kind, k } = a.part;
      // a quick press that stays near is a click, though
      // it reshaped a little
      const click = !a.far && e.timeStamp - a.t0 < TAP_MS;
      if (reshaped != null && !click) {
        editCurve(() => reshaped.nodes);
        return;
      }
      // a double click switches a node's corner and
      // smooth, or adds a node on the curve
      const again = doubleTap(e, `${kind} ${k}`);
      if (kind === "node") {
        if (!again) editNodes(a.click);
        else if (k > 0 && k < a.nodes.length - 1) {
          editCurve((ns) => setCorner(ns, k, !ns[k].corner));
        }
      } else if (kind === "segment") {
        if (again) {
          editCurve((ns) => split(ns, k, a.u));
          editNodes([k + 1]);
        } else if (a.add) {
          // Shift picks its ends
          editNodes([...new Set([...a.moves, k, k + 1])]);
        } else nodeEdit.value = { nodes: [], segment: { k, u: a.u } };
      }
      return;
    }
    if (a.kind === "erase") {
      if (marked.size === 0) return;
      store.replace(store.strokes.peek().filter((s) => !marked.has(s)));
      setSelected([]);
      return;
    }
    if (offset != null) {
      store.replace(moveStrokes(strokes, selected, offset.x, offset.y));
      return;
    }
    const edit = nodeEdit.peek();
    if (box != null && edit != null) {
      const { x0, y0, x1, y1 } = box;
      const ns = nodesOf(strokes[selected[0]], curveKnobs.value);
      const hits = ns.flatMap((n, k) =>
        n.x >= x0 && n.x <= x1 && n.y >= y0 && n.y <= y1 ? [k] : [],
      );
      editNodes(a.add ? [...new Set([...edit.nodes, ...hits])] : hits);
      return;
    }
    if (box != null) {
      const hits = strokesInBox(strokes, box);
      setSelected(a.add ? [...new Set([...selected, ...hits])].sort((a, b) => a - b) : hits);
      return;
    }
    const { hit } = a;
    // a click on the stroke unpicks its nodes, on empty
    // space stops editing them
    if (edit != null && (hit == null || hit === selected[0])) {
      editNodes(hit == null ? null : []);
      return;
    }
    // a double click on the stroke edits its nodes
    const again = hit != null && doubleTap(e, `stroke ${hit}`);
    if (again && !a.add && selected.length === 1 && selected[0] === hit) {
      editNodes([]);
      return;
    }
    if (!a.add) setSelected(hit == null ? [] : [hit]);
    else if (hit != null) {
      setSelected(
        selected.includes(hit)
          ? selected.filter((i) => i !== hit)
          : [...selected, hit].sort((a, b) => a - b),
      );
    }
  }

  // a second tap on the same thing, soon after
  function doubleTap(e: PointerEvent, key: string): boolean {
    const last = lastTap.current;
    const again = last != null && last.key === key && e.timeStamp - last.t < DOUBLE_MS;
    lastTap.current = again ? null : { t: e.timeStamp, key };
    return again;
  }

  const strokes = store.strokes.value;
  // EditOverlay reads the picks
  const editing = useComputed(() => nodeEdit.value != null).value && selected.length === 1;
  // debug mode's Original view draws the selected
  // strokes as the library fit them
  const original = prefs.value.debug && !editing && debugShows.value === "original";
  const shown = useMemo(() => {
    if (!original) return strokes;
    return strokes.map((s, i) => {
      if (!selected.includes(i) || s.nodes == null) return s;
      const { nodes: _nodes, ...fit } = s;
      return fit;
    });
  }, [original, selected, strokes]);
  // debug mode's scrubber fades the selected strokes
  const scrubbing = useComputed(() => scrub.value != null).value;
  const dragging = useComputed(() => moving.value != null).value;
  const reshaping = useComputed(() => draft.value != null).value;
  // a drag moves the selected strokes' ink, or the
  // reshaped one's, into the group over the bands
  const ghosted = useMemo(() => {
    const hidden = dragging || reshaping;
    const opacity = hidden ? 0 : GHOST_OPACITY;
    return new Map(scrubbing || hidden ? selected.map((i) => [shown[i], opacity]) : []);
  }, [scrubbing, dragging, reshaping, selected, shown]);
  const shift = useComputed(() => {
    const m = moving.value;
    return m == null ? undefined : `translate(${m.x} ${m.y})`;
  });
  const start = Math.min(...selected.map((i) => strokeStart(strokes[i])));
  const bounds = useMemo(
    () => (selected.length === 0 ? null : inkBounds(selected.map((i) => shown[i]))),
    [selected, shown],
  );
  // an outline knob keeps the curves
  const curveOptions = curveKnobs.value;
  const outlineOptions = outlineKnobs.value;
  const curves = useMemo(() => new WeakMap<Stroke, Curve>(), [curveOptions]);
  const paths = useMemo(() => new WeakMap<Stroke, string>(), [curveOptions, outlineOptions]);
  function curveOf(s: Stroke): Curve {
    let curve = curves.get(s);
    if (curve == null) {
      curve = strokeCurve(s, curveOptions);
      curves.set(s, curve);
    }
    return curve;
  }
  function pathOf(s: Stroke): string {
    let d = paths.get(s);
    if (d == null) {
      d = writeStroke(s, curveOf(s), outlineOptions);
      paths.set(s, d);
    }
    return d;
  }

  // a new stroke re-renders one band
  const bandsRef = useRef<Stroke[][]>([]);
  const bands = useMemo(() => {
    const next: Stroke[][] = [];
    for (let i = 0; i < shown.length; i += INK_CHUNK) {
      const chunk = shown.slice(i, i + INK_CHUNK);
      const old = bandsRef.current[next.length];
      next.push(old && sameStrokes(old, chunk) ? old : chunk);
    }
    bandsRef.current = next;
    return next;
  }, [shown]);

  let cursor = "";
  if (tool === "select") cursor = dragging ? "select moving" : "select";
  else if (tool !== "hand" && prefs.value.cursor === "circle") cursor = "no-crosshair";

  return (
    <svg
      ref={view.svgRef}
      id="canvas-svg"
      class={cursor}
      onPointerDown={(e) => (hover.value = e.pointerType !== "touch" ? canvasPoint(e) : null)}
      onPointerMove={(e) => {
        trackHot(e);
        if (e.pointerType !== "touch") hover.value = canvasPoint(e);
      }}
      onPointerLeave={() => {
        hover.value = null;
        trackHot(null);
      }}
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
          {editing ? (
            <>
              <DraftInk stroke={strokes[selected[0]]} draft={draft} />
              <EditOverlay
                stroke={strokes[selected[0]]}
                curve={curveOf(strokes[selected[0]])}
                draft={draft}
                zoom={view.zoom}
              />
            </>
          ) : (
            <>
              {bounds != null && <SelectionBox box={bounds} zoom={view.zoom} />}
              {dragging && (
                <g opacity={scrubbing ? GHOST_OPACITY : undefined}>
                  {selected.map((i) => drawInk(shown[i], pathOf(shown[i]), i))}
                </g>
              )}
              {selected.map((i) => (
                <Inspect
                  key={i}
                  stroke={shown[i]}
                  curve={curveOf(shown[i])}
                  d={pathOf(shown[i])}
                  start={start}
                  zoom={view.zoom}
                />
              ))}
            </>
          )}
        </g>
        {tool === "select" && (
          <HoverLine
            hot={hot}
            strokes={shown}
            skip={editing ? selected[0] : null}
            curveOf={curveOf}
          />
        )}
        <Marquee box={marquee} />
      </g>
      {tool !== "select" && tool !== "hand" && prefs.value.cursor !== "crosshair" && (
        <ToolCursor at={hover} tool={tool} zoom={view.zoom} />
      )}
      <EraserTrail trail={trail} />
      <SizePreview tool={sizePreview} zoom={view.zoom} />
    </svg>
  );
}
