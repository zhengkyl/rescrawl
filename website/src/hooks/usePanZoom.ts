import type { ReadonlySignal } from "@preact/signals";
import type { RefObject } from "preact";
import { useEffect, useRef } from "preact/hooks";
import type { Prefs } from "../prefs";

// Wheel zoom: each WHEEL_ZOOM_PX of delta zooms by a factor of e, capped at WHEEL_ZOOM_MAX
// per event. Trackpad pinches send deltas of a few px and zoom smoothly. A mouse notch sends
// about 100 px in Chrome or 3 lines in Firefox and hits the cap, so a notch zooms by e^0.2,
// about 1.22, in both.
const WHEEL_ZOOM_PX = 100;
const WHEEL_ZOOM_MAX = 0.2;

// Space+drag pans. With the zoom key also held, the drag zooms about the press point by a
// factor of e per ZOOM_DRAG_PX dragged right or up, as in Photoshop and Krita. The zoom key
// is Cmd on Apple devices and Ctrl elsewhere.
const ZOOM_DRAG_PX = 150;
const IS_MAC = /Mac|iPhone|iPad|iPod/.test(navigator.userAgent);
const zoomKey = (e: KeyboardEvent | PointerEvent) => (IS_MAC ? e.metaKey : e.ctrlKey);

// a text field takes a space as a space
const TYPING =
  'input:not([type="range"], [type="checkbox"], [type="color"]), textarea, [contenteditable]';

// Safari's own pinch events; `scale` is since the gesture began
type GestureEvent = UIEvent & { scale: number; clientX: number; clientY: number };

// `pan`: move the view by screen px
// `zoomAt`: zoom the view by `factor` about a point in client coordinates
// `prefs`: `prefs.scroll` decides what a plain wheel event does
// `dragPans`: a plain mouse or pen drag pans; without it, a plain drag is left to the
// element, and middle-button and Space drags pan
type PanZoomOptions = {
  pan: (dx: number, dy: number) => void;
  zoomAt: (clientX: number, clientY: number, factor: number) => void;
  prefs: ReadonlySignal<Prefs>;
  dragPans: boolean;
};

// Mouse, pen, trackpad and keyboard panning and zooming for an element, shared by the
// canvas and the export preview so they behave the same:
// - the wheel pans with the trackpad setting and zooms with the mouse setting; Ctrl+wheel and
//   trackpad pinches zoom with either
// - Safari's pinch events zoom
// - middle-button and Space drags pan; Cmd or Ctrl with Space drags zoom
// Touches are left to the element's handlers, which pan and pinch them with the element's
// other touch gestures.
// Sets data-hand on the element to "grab", "grabbing" or "zoom" for the cursor.
// Returns whether Space is held for the element, so the element can skip starting a plain
// drag.
export function usePanZoom(ref: RefObject<HTMLElement | SVGElement>, options: PanZoomOptions) {
  // the latest callbacks, read by the listeners added once
  const latest = useRef(options);
  latest.current = options;
  const spaceRef = useRef(false);

  useEffect(() => {
    const element = ref.current!;
    const dragPans = latest.current.dragPans;
    // what the drag in progress does
    let drag: "pan" | "zoom" | null = null;
    let zoomKeyHeld = false;
    let anchorX = 0;
    let anchorY = 0;
    let lastX = 0;
    let lastY = 0;
    // fingers down: the element pinches those, so Safari's pinch events are skipped
    let touches = 0;
    let lastScale = 1;

    function handleWheel(e: WheelEvent) {
      e.preventDefault();
      const { pan, zoomAt, prefs } = latest.current;
      const unit =
        e.deltaMode === WheelEvent.DOM_DELTA_LINE
          ? 16
          : e.deltaMode === WheelEvent.DOM_DELTA_PAGE
            ? element.getBoundingClientRect().height
            : 1;
      // trackpad pinches arrive as Ctrl+wheel
      if (e.ctrlKey || prefs.peek().scroll === "mouse") {
        const k = Math.max(
          -WHEEL_ZOOM_MAX,
          Math.min(WHEEL_ZOOM_MAX, (-e.deltaY * unit) / WHEEL_ZOOM_PX),
        );
        zoomAt(e.clientX, e.clientY, Math.exp(k));
      } else {
        pan(-e.deltaX * unit, -e.deltaY * unit);
      }
    }
    function handleGestureStart(e: Event) {
      e.preventDefault();
      lastScale = 1;
    }
    function handleGestureChange(e: Event) {
      e.preventDefault();
      const g = e as GestureEvent;
      if (touches === 0) latest.current.zoomAt(g.clientX, g.clientY, g.scale / lastScale);
      lastScale = g.scale;
    }
    function countTouch(e: PointerEvent) {
      if (e.pointerType !== "touch") return;
      touches = Math.max(0, touches + (e.type === "pointerdown" ? 1 : -1));
    }
    function hand() {
      const space = spaceRef.current;
      element.dataset.hand =
        drag === "pan"
          ? "grabbing"
          : drag === "zoom" || (space && zoomKeyHeld)
            ? "zoom"
            : space || dragPans
              ? "grab"
              : "";
    }
    // Space belongs to the element under the pointer. A button focused by a click would take
    // Space as a press; one reached by keyboard keeps it.
    function takesSpace(e: KeyboardEvent): boolean {
      if (!element.matches(":hover")) return false;
      const el = e.target as Element;
      if (el.closest?.(TYPING)) return false;
      return el === document.body || !el.matches(":focus-visible");
    }
    function handleKeyDown(e: KeyboardEvent) {
      zoomKeyHeld = zoomKey(e);
      hand();
      if (e.code !== "Space" || !takesSpace(e)) return;
      e.preventDefault();
      spaceRef.current = true;
      hand();
    }
    function handleKeyUp(e: KeyboardEvent) {
      zoomKeyHeld = zoomKey(e);
      // macOS sends no keyup for other keys while Cmd is down, so a Space let go first is
      // never seen; Cmd's keyup clears it. Space held longer sets it again on key repeat.
      if (IS_MAC && e.key === "Meta") spaceRef.current = false;
      hand();
      if (e.code !== "Space" || !spaceRef.current) return;
      e.preventDefault();
      spaceRef.current = false;
      hand();
    }
    function handleBlur() {
      spaceRef.current = false;
      zoomKeyHeld = false;
      hand();
    }
    // A middle press starts the browser's autoscroll, badge and all, off mousedown; it pans here.
    function handleMouseDown(e: MouseEvent) {
      if (e.button === 1) e.preventDefault();
    }
    function handlePointerDown(e: PointerEvent) {
      countTouch(e);
      if (e.pointerType === "touch") return;
      const primary = e.button === 0 && (spaceRef.current || dragPans);
      if (e.button !== 1 && !primary) return;
      element.setPointerCapture(e.pointerId);
      drag = primary && spaceRef.current && zoomKey(e) ? "zoom" : "pan";
      hand();
      anchorX = lastX = e.clientX;
      anchorY = lastY = e.clientY;
    }
    // the drag keeps its kind until the pointer lifts, whatever keys change meanwhile
    function handlePointerMove(e: PointerEvent) {
      if (drag === null) return;
      if (drag === "pan") latest.current.pan(e.clientX - lastX, e.clientY - lastY);
      else {
        const dragged = e.clientX - lastX - (e.clientY - lastY);
        latest.current.zoomAt(anchorX, anchorY, Math.exp(dragged / ZOOM_DRAG_PX));
      }
      lastX = e.clientX;
      lastY = e.clientY;
    }
    function endDrag(e: PointerEvent) {
      countTouch(e);
      if (e.pointerType === "touch") return;
      drag = null;
      hand();
    }

    hand();
    element.addEventListener("wheel", handleWheel as EventListener, { passive: false });
    element.addEventListener("mousedown", handleMouseDown as EventListener);
    element.addEventListener("pointerdown", handlePointerDown as EventListener);
    element.addEventListener("pointermove", handlePointerMove as EventListener);
    element.addEventListener("pointerup", endDrag as EventListener);
    element.addEventListener("pointercancel", endDrag as EventListener);
    element.addEventListener("gesturestart", handleGestureStart);
    element.addEventListener("gesturechange", handleGestureChange);
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    window.addEventListener("blur", handleBlur);
    return () => {
      element.removeEventListener("wheel", handleWheel as EventListener);
      element.removeEventListener("mousedown", handleMouseDown as EventListener);
      element.removeEventListener("pointerdown", handlePointerDown as EventListener);
      element.removeEventListener("pointermove", handlePointerMove as EventListener);
      element.removeEventListener("pointerup", endDrag as EventListener);
      element.removeEventListener("pointercancel", endDrag as EventListener);
      element.removeEventListener("gesturestart", handleGestureStart);
      element.removeEventListener("gesturechange", handleGestureChange);
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
      window.removeEventListener("blur", handleBlur);
    };
  }, []);

  return { spaceHeld: () => spaceRef.current };
}
