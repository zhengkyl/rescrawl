import { type Signal, useSignal } from "@preact/signals";
import { useEffect, useRef } from "preact/hooks";
import { useApp } from "../../context";
import { strokesTouched } from "../../hitTest";
import type { XY } from "../../math";
import type { Stroke } from "../../stroke";
import { useStrokes } from "../../strokeStore";
import type { CanvasPress } from "./press";

// the eraser's width in screen px, more for a finger
export const ERASER_PX = 12;
const ERASER_TOUCH_PX = 24;
// its trail: that wide at the pointer, thinning to nothing
// at the tail; a point lasts TRAIL_MS
const TRAIL_MS = 200;
const TRAIL_OPACITY = 0.15;

type TrailPoint = { x: number; y: number; t: number };

// `erasing`: the strokes touched, erased once it's let go
export function useErase() {
  const { view, select } = useApp();
  const store = useStrokes();
  const erasing = useSignal<ReadonlySet<Stroke>>(new Set());
  const trail = useSignal<TrailPoint[]>([]);
  const down = useRef(false);
  const frame = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (frame.current != null) cancelAnimationFrame(frame.current);
    },
    [],
  );

  function extendTrail(e: PointerEvent) {
    const at = view.fromHome(e.clientX, e.clientY);
    trail.value = [...trail.peek(), { ...at, t: performance.now() }];
    frame.current ??= requestAnimationFrame(fadeTrail);
  }
  function fadeTrail() {
    const now = performance.now();
    const ps = trail.peek();
    // the newest point stays while the eraser is down
    const held = down.current ? ps.length - 1 : -1;
    const kept = ps.filter((p, i) => now - p.t < TRAIL_MS || i === held);
    if (kept.length < ps.length) trail.value = kept;
    frame.current = kept.length > 0 ? requestAnimationFrame(fadeTrail) : null;
  }

  function start(e: PointerEvent, from: XY): CanvasPress {
    const width = e.pointerType === "touch" ? ERASER_TOUCH_PX : ERASER_PX;
    const reach = width / 2 / view.zoom.peek();
    let last = from;
    function move(e: PointerEvent, at: XY) {
      extendTrail(e);
      const touched = strokesTouched(store.strokes.peek(), last, at, reach);
      last = at;
      const marked = erasing.peek();
      if (touched.some((s) => !marked.has(s))) erasing.value = new Set([...marked, ...touched]);
    }
    function cancel() {
      down.current = false;
      if (erasing.peek().size > 0) erasing.value = new Set();
    }
    down.current = true;
    move(e, from);
    return {
      move,
      end() {
        const gone = erasing.peek();
        cancel();
        if (gone.size === 0) return;
        store.replace(store.strokes.peek().filter((s) => !gone.has(s)));
        select([]);
      },
      cancel,
    };
  }
  return { erasing, trail, start };
}

export function EraserTrail({ trail }: { trail: Signal<TrailPoint[]> }) {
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
