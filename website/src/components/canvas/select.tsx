import { type ReadonlySignal, type Signal, useSignal } from "@preact/signals";
import { useEffect, useRef } from "preact/hooks";
import { writeCurve } from "rescrawl";
import { type Box, boxAround } from "../../box";
import { useApp } from "../../context";
import { ACCENT } from "../../debug";
import { moveStrokes } from "../../edit";
import { pickStroke, strokesInBox } from "../../hitTest";
import { lineOf } from "../../ink";
import type { XY } from "../../math";
import type { Stroke } from "../../stroke";
import { useStrokes } from "../../strokeStore";
import { Mark } from "./marks";
import { type CanvasPress, useDoubleTap } from "./press";

const PICK_PX = 8; // screen px from a stroke's edge
const BOX_PAD_PX = 1; // around the selected ink
const HOVER_PX = 2.5; // the hovered stroke's centerline

// `moving`: how far the selection is being dragged,
// drawing px
// `hot`: the id of the stroke under the pointer
export function useSelect() {
  const { view, selection, select, nodeEdit, editNodes } = useApp();
  const store = useStrokes();
  const marquee = useSignal<Box | null>(null);
  const moving = useSignal<XY | null>(null);
  const doubleTap = useDoubleTap();
  const pick = (at: XY) => pickStroke(store.strokes.peek(), at, PICK_PX / view.zoom.peek());

  const hot = useSignal<number | null>(null);
  const hotAt = useRef<PointerEvent | null>(null);
  const hotFrame = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (hotFrame.current != null) cancelAnimationFrame(hotFrame.current);
    },
    [],
  );
  // checks once a frame; null when nothing can be hovered
  function hover(e: PointerEvent | null) {
    hotAt.current = e;
    hotFrame.current ??= requestAnimationFrame(() => {
      hotFrame.current = null;
      const at = hotAt.current;
      hot.value = at && (pick(view.toContent(at.clientX, at.clientY))?.id ?? null);
    });
  }

  // `closing`: it closed a menu
  function start(e: PointerEvent, from: XY, closing: boolean): CanvasPress {
    const add = e.shiftKey;
    const hit = pick(from);
    const edited = nodeEdit.peek() != null ? selection.peek()[0] : null;
    // a press on a stroke selects it, so a drag moves it,
    // but on the one being edited picks nodes
    const takes = hit != null && hit !== edited && !add && !closing;
    if (takes && !selection.peek().includes(hit)) select([hit.id]);
    // in the selection box too
    const grabs = takes || (!add && (e.target as Element).classList.contains("selection-box"));
    hot.value = null;

    function cancel() {
      marquee.value = null;
      moving.value = null;
    }
    return {
      move(_, at, far) {
        if (!far) return;
        if (grabs) moving.value = { x: at.x - from.x, y: at.y - from.y };
        else marquee.value = boxAround([from, at]);
      },
      end(e) {
        const by = moving.peek();
        const box = marquee.peek();
        cancel();
        const strokes = store.strokes.peek();
        const selected = selection.peek();
        const edit = nodeEdit.peek();
        if (by != null) store.replace(moveStrokes(strokes, selected, by.x, by.y));
        else if (box != null && edit != null) {
          const hits = selected[0].nodes.flatMap((n, k) =>
            n.x >= box.x0 && n.x <= box.x1 && n.y >= box.y0 && n.y <= box.y1 ? [k] : [],
          );
          editNodes(add ? [...new Set([...edit.nodes, ...hits])] : hits);
        } else if (box != null) {
          const hits = strokesInBox(strokes, box);
          select([...(add ? selected : []), ...hits].map((s) => s.id));
        } else click(e, edit != null);
      },
      cancel,
    };

    function click(e: PointerEvent, editing: boolean) {
      const selected = selection.peek();
      if (hit == null) {
        // stops editing the nodes first
        if (editing) editNodes(null);
        else if (!add) select([]);
        return;
      }
      const alone = selected.length === 1 && selected[0] === hit;
      // unpicks the nodes
      if (editing && alone) editNodes([]);
      // a double click on the stroke edits its nodes
      else if (doubleTap(e, `${hit.id}`) && !add && alone) editNodes([]);
      else if (!add) select([hit.id]);
      else {
        const ids = new Set(selected.map((s) => s.id));
        if (!ids.delete(hit.id)) ids.add(hit.id);
        select(ids);
      }
    }
  }
  return { marquee, moving, hot, hover, start };
}

export function Marquee({ box }: { box: Signal<Box | null> }) {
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
export function SelectionBox({ box, zoom }: { box: Box; zoom: ReadonlySignal<number> }) {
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

// the hovered stroke's centerline, so it shows what a
// press selects
// `hot`: its id
// `skip`: the one being edited
export function HoverLine({
  hot,
  strokes,
  skip,
}: {
  hot: Signal<number | null>;
  strokes: Stroke[];
  skip: Stroke | null;
}) {
  const stroke = strokes.find((s) => s.id === hot.value);
  if (stroke == null || stroke === skip) return null;
  return <Mark d={writeCurve(lineOf(stroke))} color={ACCENT} width={HOVER_PX} />;
}
