import { useSignal } from "@preact/signals";
import { useEffect, useRef } from "preact/hooks";
import type { Point } from "rescrawl";
import { type Nib, startStroke } from "../ink";
import type { XY } from "../edit";
import { eventTime, type Stroke, timeNow } from "../stroke";

// Draws the stroke a press makes. `live` is the stroke so
// far, redone each frame, as a pen at rest draws too.
// `toContent`: from the window to the drawing
export function useDrawing(toContent: (clientX: number, clientY: number) => XY) {
  const live = useSignal<Stroke | null>(null);
  const press = useRef<{
    points: Point[];
    ink: ReturnType<typeof startStroke>;
    hidden: () => boolean;
  } | null>(null);
  const frame = useRef(0);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  function pointOf(e: PointerEvent): Point {
    const { x, y } = toContent(e.clientX, e.clientY);
    // a mouse reports a fixed 0.5
    const p = e.pointerType === "pen" ? { p: e.pressure } : {};
    return { x, y, t: eventTime(e), ...p };
  }
  function drawFrame() {
    const { points, ink, hidden } = press.current!;
    live.value = hidden() ? null : ink.draw(points, timeNow()).stroke;
    frame.current = requestAnimationFrame(drawFrame);
  }
  function cancel() {
    cancelAnimationFrame(frame.current);
    press.current = null;
    live.value = null;
  }
  return {
    live,
    // `hidden`: while it may turn out not to be a stroke
    start(e: PointerEvent, nib: Nib, hidden = () => false) {
      press.current = { points: [pointOf(e)], ink: startStroke(nib), hidden };
      drawFrame();
    },
    move: (e: PointerEvent) => press.current?.points.push(pointOf(e)),
    // the finished stroke, and what it was made from
    end(e: PointerEvent) {
      if (press.current == null) return null;
      const { points, ink } = press.current;
      cancel();
      // end dwell
      const last = points[points.length - 1];
      points.push({ ...last, t: Math.max(eventTime(e), last.t) });
      return { ...ink.end(points), points };
    },
    cancel,
  };
}
