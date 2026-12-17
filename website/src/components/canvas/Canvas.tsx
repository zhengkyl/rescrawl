import { type ReadonlySignal, type Signal, useComputed, useSignal } from "@preact/signals";
import { useEffect, useMemo, useRef } from "preact/hooks";
import { type Brush, brushOf, screenSize, strokeSize } from "../../brushes";
import { useApp } from "../../context";
import { MAX_PAUSE, scrub } from "../../debug";
import { inkBounds } from "../../hitTest";
import { useDrawing } from "../../hooks/useDrawing";
import { TAP_MS, TAP_PX, useGestures } from "../../hooks/useGestures";
import { type Nib, speedKnobs } from "../../ink";
import type { XY } from "../../math";
import { prefs } from "../../prefs";
import { keepInput } from "../../recentInput";
import { layersOf, pauseOffsets, type Stroke } from "../../stroke";
import { useStrokes } from "../../strokeStore";
import { drawInk, drawInks, LiveInk } from "./drawInk";
import { ERASER_PX, EraserTrail, useErase } from "./erase";
import { Inspect } from "./Inspect";
import { Ring } from "./marks";
import { EditOverlay, useNodeEdit } from "./nodeEdit";
import { usePattern } from "./pattern";
import type { CanvasPress } from "./press";
import { HoverLine, Marquee, SelectionBox, useSelect } from "./select";
import "./canvas.css";

const INK_CHUNK = 128; // strokes per band
const ERASING_OPACITY = 0.3; // touched, not yet erased
const GHOST_OPACITY = 0.15; // scrubbed, under the part drawn so far
const DRAG_PX = 6; // screen px before a click is a drag

function sameStrokes(a: Stroke[], b: Stroke[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function InkBand({
  strokes,
  erasing,
  ghosted,
  px,
}: {
  strokes: Stroke[];
  erasing: Signal<ReadonlySet<Stroke>>;
  ghosted: Map<Stroke, number>;
  px: ReadonlySignal<number>;
}) {
  const faded = erasing.value;
  return (
    <g>
      {drawInks(strokes, px, (ink, s, j) => {
        const opacity = ghosted.get(s) ?? (faded.has(s) ? ERASING_OPACITY : 1);
        return opacity === 1 ? (
          ink
        ) : (
          <g key={j} opacity={opacity}>
            {ink}
          </g>
        );
      })}
    </g>
  );
}

// a new stroke re-renders one band
function InkLayer({ strokes, ...rest }: Parameters<typeof InkBand>[0]) {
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
  return (
    <>
      {bands.map((band, i) => (
        <InkBand key={i} strokes={band} {...rest} />
      ))}
    </>
  );
}

function ToolCursor({
  at,
  size,
  zoom,
}: {
  at: Signal<XY | null>;
  // of the brush held, none for the eraser
  size: number | undefined;
  zoom: ReadonlySignal<number>;
}) {
  const p = at.value;
  if (p == null) return null;
  const width = size == null ? ERASER_PX : screenSize(size, zoom.value);
  return <Ring cx={p.x} cy={p.y} r={width / 2} />;
}

function SizePreview({ id, zoom }: { id: Signal<number | null>; zoom: ReadonlySignal<number> }) {
  const brush = id.value == null ? undefined : brushOf(id.value);
  if (brush == null) return null;
  return <Ring cx="50%" cy="50%" r={screenSize(brush.size, zoom.value) / 2} />;
}

// The press going on.
// `moved`: past a tap's reach
// `far`: past a click's
// `closing`: it closed a menu, so a tap does nothing more
type Going = {
  tool: CanvasPress;
  down: PointerEvent;
  moved: boolean;
  far: boolean;
  closing: boolean;
};

export function Canvas() {
  const { view, sizePreview, tool, selection, nodeEdit, undo, redo, closingPress } = useApp();
  const store = useStrokes();
  const drawing = useDrawing(view.toContent);
  const eraser = useErase();
  const selecting = useSelect();
  const nodes = useNodeEdit();
  usePattern();
  // the pointer, svg px, for the tool's outline
  const pointer = useSignal<XY | null>(null);

  function draw(brush: Brush, e: PointerEvent, hidden: () => boolean): CanvasPress {
    const nib: Nib = {
      size: strokeSize(brush.size, view.zoom.peek()),
      color: brush.color,
      zoom: Math.round(view.zoom.peek() * 100) / 100, // round for easier serializing
      pointer: e.pointerType,
      knobs: brush.knobs,
      speed: speedKnobs.value,
    };
    drawing.start(e, nib, hidden);
    function end(e: PointerEvent) {
      const made = drawing.end(e);
      if (made == null) return;
      keepInput(made, nib, brush.preset);
      store.append(made.stroke);
    }
    return { move: drawing.move, end, lost: end, cancel: drawing.cancel };
  }

  const going = useRef<Going | null>(null);
  // a tap that closed a menu, or may yet be one
  const isClosing = ({ closing, moved, down }: Omit<Going, "tool">, now: number) =>
    closing && !moved && now - down.timeStamp < TAP_MS;

  function pressDown(e: PointerEvent) {
    const from = view.toContent(e.clientX, e.clientY);
    const closing = closingPress.current === e;
    const press = { down: e, moved: false, far: false, closing };
    const brush = brushOf(tool);
    let started: CanvasPress | null = null;
    if (tool === "eraser" || e.button === 5) started = eraser.start(e, from);
    else if (tool === "select") {
      started = nodes.start(e, from) ?? selecting.start(e, from, closing);
    } else if (brush != null) {
      // no dot flash
      started = draw(brush, e, () => isClosing(press, performance.now()));
    }
    going.current = started && Object.assign(press, { tool: started });
  }
  function pressMove(e: PointerEvent) {
    const press = going.current;
    if (press == null) return;
    const travel = Math.hypot(e.clientX - press.down.clientX, e.clientY - press.down.clientY);
    if (travel > TAP_PX) press.moved = true;
    if (travel > DRAG_PX) press.far = true;
    press.tool.move(e, view.toContent(e.clientX, e.clientY), press.far);
  }
  function pressUp(e: PointerEvent) {
    const press = going.current;
    if (press == null) return;
    going.current = null;
    const { end, lost, cancel } = press.tool;
    if (isClosing(press, e.timeStamp)) cancel();
    else if (e.type === "pointercancel") (lost ?? cancel)(e);
    else end(e);
  }
  function cancelPress() {
    going.current?.tool.cancel();
    going.current = null;
  }
  useGestures(view.svgRef, {
    pan: view.pan,
    zoomAt: view.zoomAt,
    press: { down: pressDown, move: pressMove, up: pressUp, cancel: cancelPress },
    pans: tool === "hand",
    onTap: (fingers) => {
      if (fingers === 2) undo();
      else if (fingers === 3) redo();
    },
  });

  // capture, so the Escape doesn't also deselect
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || going.current == null) return;
      cancelPress();
      e.stopImmediatePropagation();
    };
    window.addEventListener("keydown", onKey, { capture: true });
    return () => window.removeEventListener("keydown", onKey, { capture: true });
  }, []);

  const strokes = store.strokes.value;
  const selected = selection.value;
  // EditOverlay reads the picks
  const editing = useComputed(() => nodeEdit.value != null).value;
  const { moving } = selecting;
  const { draft } = nodes;
  const dragging = useComputed(() => moving.value != null).value;
  const reshaping = useComputed(() => draft.value != null).value;
  // debug mode's scrubber fades the selected strokes
  const scrubbing = useComputed(() => scrub.value != null).value;
  // a drag moves the selected strokes' ink, or the
  // reshaped one's, into a group over its layer
  const ghosted = useMemo(() => {
    const hidden = dragging || reshaping;
    const opacity = hidden ? 0 : GHOST_OPACITY;
    return new Map(scrubbing || hidden ? selected.map((s) => [s, opacity]) : []);
  }, [scrubbing, dragging, reshaping, selected]);
  const offsets = useMemo(() => pauseOffsets(selected, MAX_PAUSE), [selected]);
  const shift = useComputed(() => {
    const m = moving.value;
    return m == null ? undefined : `translate(${m.x} ${m.y})`;
  });
  const bounds = useMemo(() => (selected.length === 0 ? null : inkBounds(selected)), [selected]);
  const layers = useMemo(() => layersOf(strokes), [strokes]);
  // the stroke being drawn or reshaped, in its layer
  const liveIn = (behind: boolean) =>
    useComputed(() => {
      const s = drawing.live.value ?? draft.value;
      return !s?.behind === behind ? null : s;
    });
  const lives = [liveIn(true), liveIn(false)];

  // a finger doesn't hover
  function trackPointer(e: PointerEvent | null) {
    const at = e?.pointerType === "touch" ? null : e;
    pointer.value = at && view.fromHome(at.clientX, at.clientY);
    selecting.hover(tool === "select" && going.current == null ? at : null);
  }

  let cursor = "";
  if (tool === "select") cursor = dragging ? "select moving" : "select";
  else if (tool !== "hand" && prefs.value.cursor === "circle") cursor = "no-crosshair";

  return (
    <svg
      ref={view.svgRef}
      id="canvas-svg"
      class={cursor}
      onPointerDown={trackPointer}
      onPointerMove={trackPointer}
      onPointerLeave={() => trackPointer(null)}
      // stylus long press
      onContextMenu={(e) => e.preventDefault()}
      // a page selection would drag as an image
      onDragStart={(e) => e.preventDefault()}
    >
      <g transform={view.transform}>
        {layers.map((layer, i) => (
          <g key={i}>
            <InkLayer strokes={layer} erasing={eraser.erasing} ghosted={ghosted} px={view.inkPx} />
            <LiveInk live={lives[i]} px={view.inkPx} />
            {dragging && (
              <g transform={shift} opacity={scrubbing ? GHOST_OPACITY : undefined}>
                {layersOf(selected)[i].map((s) => drawInk(s, s.id, view.inkPx))}
              </g>
            )}
          </g>
        ))}
        <g transform={shift}>
          {editing ? (
            <EditOverlay stroke={selected[0]} draft={draft} zoom={view.zoom} />
          ) : (
            <>
              {bounds != null && <SelectionBox box={bounds} zoom={view.zoom} />}
              {selected.map((s, k) => (
                <Inspect
                  key={s.id}
                  stroke={s}
                  offset={offsets[k]}
                  scrubbing={scrubbing}
                  zoom={view.zoom}
                  px={view.inkPx}
                />
              ))}
            </>
          )}
        </g>
        {tool === "select" && (
          <HoverLine hot={selecting.hot} strokes={strokes} skip={editing ? selected[0] : null} />
        )}
        <Marquee box={selecting.marquee} />
      </g>
      {tool !== "select" && tool !== "hand" && prefs.value.cursor !== "crosshair" && (
        <ToolCursor at={pointer} size={brushOf(tool)?.size} zoom={view.zoom} />
      )}
      <EraserTrail trail={eraser.trail} />
      <SizePreview id={sizePreview} zoom={view.zoom} />
    </svg>
  );
}
