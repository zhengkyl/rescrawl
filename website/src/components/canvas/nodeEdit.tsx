import { type ReadonlySignal, type Signal, useSignal } from "@preact/signals";
import { nearestU } from "../../bezier";
import { useApp } from "../../context";
import { ACCENT, ACCENT_LINE } from "../../debug";
import { bend, moveHandle, moveNodes, segmentOf, setCorner, split } from "../../edit";
import { TAP_MS } from "../../hooks/useGestures";
import type { XY } from "../../math";
import type { Stroke, StrokeNode } from "../../stroke";
import { DebugLayers } from "./Inspect";
import { Handles, Mark, NodeDots } from "./marks";
import { type CanvasPress, useDoubleTap } from "./press";

const HIT_PX = 10; // screen px from a node or handle
const SEGMENT_PX = 12; // screen px wide, to pick a segment
const RING_PX = 7; // the hover ring around a node or handle
// screen px wide, the segments and one hovered or picked
const LINE_PX = 1;
const HOVER_PX = 2.5;

// a node, handle or segment of the stroke being edited
type Part = { kind: "node" | "in" | "out" | "segment"; k: number };

// a target's data-part is "kind k"
function partOf(el: Element): Part | null {
  const part = el.getAttribute("data-part");
  if (part == null) return null;
  const [kind, k] = part.split(" ");
  return { kind: kind as Part["kind"], k: Number(k) };
}

type Handle = { k: number; side: "in" | "out" };

const tipOf = (ns: StrokeNode[], { k, side }: Handle): XY =>
  side === "in" ? { x: ns[k].ix, y: ns[k].iy } : { x: ns[k].ox, y: ns[k].oy };

// onto the nearest of the directions 45° apart
function snap({ x, y }: XY): XY {
  const a = Math.round(Math.atan2(y, x) / (Math.PI / 4)) * (Math.PI / 4);
  const along = x * Math.cos(a) + y * Math.sin(a);
  return { x: Math.cos(a) * along, y: Math.sin(a) * along };
}

// Presses on the nodes, handles and curve of the stroke
// being edited.
// `draft`: the stroke as it's being reshaped
export function useNodeEdit() {
  const { selection, nodeEdit, editNodes, editStroke } = useApp();
  const draft = useSignal<Stroke | null>(null);
  const doubleTap = useDoubleTap();

  // none when the press is on something else
  function start(e: PointerEvent, from: XY): CanvasPress | null {
    const part = partOf(e.target as Element);
    const edit = nodeEdit.peek();
    if (part == null || edit == null) return null;
    const [stroke] = selection.peek();
    const { nodes } = stroke;
    const { kind, k } = part;
    const u = kind === "segment" ? nearestU(segmentOf(nodes, k), from) : 0;
    // the nodes a drag moves, and the picks after a click
    let moves = edit.nodes;
    let click = moves;
    if (kind === "node") {
      // a press picks the node, Shift adds it, and a
      // click without Shift leaves it the one picked
      // Shift-clicking a picked one unpicks it
      const has = moves.includes(k);
      if (!has) moves = e.shiftKey ? [...moves, k] : [k];
      click = !e.shiftKey ? [k] : has ? moves.filter((j) => j !== k) : moves;
      editNodes(moves);
    }

    // Shift keeps a node's move or a handle's direction to
    // 45° steps, Alt frees a handle from the other one
    function reshaped(to: XY, { shiftKey, altKey }: PointerEvent): StrokeNode[] {
      const by = { x: to.x - from.x, y: to.y - from.y };
      if (kind === "segment") return bend(nodes, k, u, by.x, by.y);
      if (kind === "node") {
        const { x, y } = shiftKey ? snap(by) : by;
        return moveNodes(nodes, moves, x, y);
      }
      const n = nodes[k];
      const tip = tipOf(nodes, { k, side: kind });
      let h = { x: tip.x - n.x + by.x, y: tip.y - n.y + by.y };
      if (shiftKey) h = snap(h);
      return moveHandle(nodes, k, kind, { x: n.x + h.x, y: n.y + h.y }, altKey);
    }

    let dragged = false;
    const cancel = () => (draft.value = null);
    return {
      // any move reshapes, so small ones can be made
      move(e, to, far) {
        dragged = far;
        draft.value = { ...stroke, nodes: reshaped(to, e) };
      },
      end(up) {
        const made = draft.peek();
        cancel();
        // a quick press that stays near is a click, though
        // it reshaped a little
        const clicked = !dragged && up.timeStamp - e.timeStamp < TAP_MS;
        if (made != null && !clicked) {
          editStroke((s) => ({ ...s, nodes: made.nodes }));
          return;
        }
        // a double click switches a node's corner and
        // smooth, or adds a node on the curve
        const again = doubleTap(up, `${kind} ${k}`);
        if (kind === "node") {
          if (!again) editNodes(click);
          else if (k > 0 && k < nodes.length - 1) {
            editStroke((s) => ({ ...s, nodes: setCorner(s.nodes, k, !s.nodes[k].corner) }));
          }
        } else if (kind === "segment") {
          if (again) {
            editStroke((s) => split(s, k, u));
            editNodes([k + 1]);
          } else if (e.shiftKey) {
            // Shift picks its ends
            editNodes([...new Set([...moves, k, k + 1])]);
          } else nodeEdit.value = { nodes: [], segment: { k, u } };
        }
      },
      cancel,
    };
  }
  return { draft, start };
}

function segmentPath(ns: StrokeNode[], k: number): string {
  const [a, b, c, d] = segmentOf(ns, k);
  return `M${a.x} ${a.y}C${b.x} ${b.y} ${c.x} ${c.y} ${d.x} ${d.y}`;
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
function CurveTargets({
  ns,
  handles,
  zoom,
}: {
  ns: StrokeNode[];
  handles: Handle[];
  zoom: number;
}) {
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

// the stroke being node edited: the debug layers, its
// curve and nodes, the picked nodes' handles and their
// neighbors' facing ones, or the picked segment's, and
// their targets
// `draft`: the stroke as it's being reshaped
// It reads the picks, so picking skips <Canvas>
export function EditOverlay({
  stroke,
  draft,
  zoom,
}: {
  stroke: Stroke;
  draft: Signal<Stroke | null>;
  zoom: ReadonlySignal<number>;
}) {
  const { nodeEdit } = useApp();
  const edit = nodeEdit.value;
  if (edit == null) return null;
  const ns = (draft.value ?? stroke).nodes;
  const last = ns.length - 1;
  const picks = edit.nodes;
  const seg = edit.segment?.k;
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
      <DebugLayers stroke={stroke} zoom={zoom} />
      <Mark
        d={ns
          .slice(0, -1)
          .map((_, k) => segmentPath(ns, k))
          .join("")}
        color={ACCENT_LINE}
        width={LINE_PX}
      />
      {seg != null && <Mark d={segmentPath(ns, seg)} color={ACCENT} width={HOVER_PX} />}
      <Handles arms={handles.map((h) => [ns[h.k], tipOf(ns, h)])} layer="handles" zoom={zoom} />
      <NodeDots nodes={ns.filter((_, k) => !picked.has(k))} />
      <NodeDots nodes={picks.map((k) => ns[k])} picked />
      <CurveTargets ns={ns} handles={handles} zoom={zoom.value} />
    </g>
  );
}
