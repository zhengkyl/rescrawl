import type { RefObject } from "preact";
import { useEffect, useRef } from "preact/hooks";
import { IS_MAC, TYPING } from "../keys";
import { prefs } from "../prefs";
import { clamp } from "../math";

// wheel px to zoom by e, mouse notches hit the cap
const WHEEL_ZOOM_PX = 100;
const WHEEL_ZOOM_MAX = 0.2;

// drag px to zoom by e
const ZOOM_DRAG_PX = 150;
const zoomKey = (e: KeyboardEvent | PointerEvent) => (IS_MAC ? e.metaKey : e.ctrlKey);

// spread change to start zooming
// larger after panning
const ZOOM_SLOP = 1.15;
const PAN_ZOOM_SLOP = 1.5;
// tap: lifted within TAP_MS, moved under TAP_PX
export const TAP_MS = 250;
export const TAP_PX = 10;

// Safari pinch event, `scale` is since the start
type GestureEvent = UIEvent & { scale: number; clientX: number; clientY: number };

type Track = { x: number; y: number; x0: number; y0: number };
type Spread = { x: number; y: number; d: number };

// `press`: plain presses, one pointer at a time
// without it, or with `pans`, plain drags pan
type GestureOptions = {
  pan: (dx: number, dy: number) => void;
  zoomAt: (clientX: number, clientY: number, factor: number) => void;
  onTap?: (fingers: number) => void;
  pans?: boolean;
  press?: {
    down: (e: PointerEvent) => void;
    move: (e: PointerEvent) => void;
    up: (e: PointerEvent) => void;
    cancel: () => void;
  };
};

// sets data-hand for the cursor
export function useGestures(ref: RefObject<HTMLElement | SVGElement>, options: GestureOptions) {
  const latest = useRef(options);
  latest.current = options;
  // the cursor, again when `pans` changes
  const handRef = useRef<() => void>(() => {});

  useEffect(() => {
    const element = ref.current! as HTMLElement;
    const dragPans = () => latest.current.press == null || latest.current.pans === true;
    let spaceHeld = false;
    let zoomKeyHeld = false;
    let lastScale = 1;
    let pressId: number | null = null;
    let drag: (Track & { id: number; kind: "pan" | "zoom" }) | null = null;
    const touches = new Map<number, Track>();
    const palms = new Set<number>();
    // from second finger down until all are up
    // x, y, d: where it started
    let pinch: (Spread & { state: "unsure" | "panning" | "zooming" }) | null = null;
    let tap = { t0: 0, fingers: 0, moved: false };
    // focus last moved with Tab, until a press
    let tabbed = false;

    function handleWheel(e: WheelEvent) {
      e.preventDefault();
      const { pan, zoomAt } = latest.current;
      const unit =
        e.deltaMode === WheelEvent.DOM_DELTA_LINE
          ? 16
          : e.deltaMode === WheelEvent.DOM_DELTA_PAGE
            ? element.getBoundingClientRect().height
            : 1;
      // trackpad pinches arrive as Ctrl+wheel
      if (e.ctrlKey || prefs.peek().scroll === "mouse") {
        const k = clamp((-e.deltaY * unit) / WHEEL_ZOOM_PX, -WHEEL_ZOOM_MAX, WHEEL_ZOOM_MAX);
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
      if (touches.size + palms.size === 0)
        latest.current.zoomAt(g.clientX, g.clientY, g.scale / lastScale);
      lastScale = g.scale;
    }
    function measure(): Spread {
      const [a, b] = touches.values();
      return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) };
    }
    function followPinch(p: NonNullable<typeof pinch>, before: Spread, after: Spread) {
      const { pan, zoomAt } = latest.current;
      const was = p.state;
      const slop = was === "panning" ? PAN_ZOOM_SLOP : ZOOM_SLOP;
      if (p.d > 0 && Math.abs(Math.log(after.d / p.d)) > Math.log(slop)) p.state = "zooming";
      else if (was === "unsure" && Math.hypot(after.x - p.x, after.y - p.y) > TAP_PX) {
        p.state = "panning";
      }
      if (p.state === "unsure") return;
      // catch up on held back movement
      const from = was === "unsure" ? p : before;
      pan(after.x - from.x, after.y - from.y);
      if (p.state === "zooming" && before.d > 0) zoomAt(after.x, after.y, after.d / before.d);
    }
    function hand() {
      element.dataset.hand =
        drag?.kind === "pan"
          ? "grabbing"
          : drag?.kind === "zoom" || (spaceHeld && zoomKeyHeld)
            ? "zoom"
            : spaceHeld || dragPans()
              ? "grab"
              : "";
    }
    // Controls reached with Tab keep Space to press them.
    // :focus-visible can't tell: in Chrome a clicked button
    // matches it once any key is pressed
    function takesSpace(e: KeyboardEvent): boolean {
      const el = e.target as Element;
      if (el.closest?.(TYPING)) return false;
      if (pressId != null || drag != null) return true;
      if (!element.matches(":hover")) return false;
      return el === document.body || !tabbed;
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Tab") tabbed = true;
      zoomKeyHeld = zoomKey(e);
      hand();
      if (e.code !== "Space" || !takesSpace(e)) return;
      e.preventDefault();
      spaceHeld = true;
      hand();
    }
    function handleKeyUp(e: KeyboardEvent) {
      zoomKeyHeld = zoomKey(e);
      // macOS skips other keyups while Cmd is down
      if (IS_MAC && e.key === "Meta") spaceHeld = false;
      hand();
      if (e.code !== "Space" || !spaceHeld) return;
      e.preventDefault();
      spaceHeld = false;
      hand();
    }
    function handleBlur() {
      spaceHeld = false;
      zoomKeyHeld = false;
      hand();
    }
    // iOS ignores user-select: none for the text loupe
    // on a tap then a held press, WebKit bug 296492
    function handleTouchStart(e: TouchEvent) {
      // without presses a tap still clicks
      if (latest.current.press == null) return;
      e.preventDefault();
      // the prevented touch doesn't blur a focused input
      (document.activeElement as HTMLElement | null)?.blur();
    }
    // iOS swipes the page back even with touch-action: none
    function handleTouchMove(e: TouchEvent) {
      e.preventDefault();
    }
    // no autoscroll
    function handleMouseDown(e: MouseEvent) {
      if (e.button === 1) e.preventDefault();
    }
    function handlePointerDown(e: PointerEvent) {
      const { press } = latest.current;
      const track = { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY };
      if (e.pointerType === "touch") {
        if (pressId != null && !touches.has(pressId)) {
          palms.add(e.pointerId);
          return;
        }
        if (touches.size === 0) tap = { t0: e.timeStamp, fingers: 0, moved: false };
        touches.set(e.pointerId, track);
        tap.fingers = Math.max(tap.fingers, touches.size);
        element.setPointerCapture(e.pointerId);
        if (touches.size >= 2) {
          pinch = { state: pinch?.state ?? "unsure", ...measure() };
          if (pressId != null) press?.cancel();
          pressId = null;
          if (drag != null && touches.has(drag.id)) drag = null;
          hand();
          return;
        }
      }
      if (e.button === 1 || (e.button === 0 && (spaceHeld || dragPans()))) {
        element.setPointerCapture(e.pointerId);
        const zooms = e.button === 0 && spaceHeld && zoomKey(e);
        drag = { ...track, id: e.pointerId, kind: zooms ? "zoom" : "pan" };
        hand();
        return;
      }
      // stylus eraser is button 5
      if (e.button !== 0 && !(e.pointerType === "pen" && e.button === 5)) return;
      if (press == null || pressId != null || spaceHeld) return;
      element.setPointerCapture(e.pointerId);
      pressId = e.pointerId;
      press.down(e);
    }
    function handlePointerMove(e: PointerEvent) {
      const { pan, zoomAt, press } = latest.current;
      const touch = touches.get(e.pointerId);
      if (touch != null) {
        if (Math.hypot(e.clientX - touch.x0, e.clientY - touch.y0) > TAP_PX) tap.moved = true;
        const before = touches.size >= 2 ? measure() : null;
        touches.set(e.pointerId, { ...touch, x: e.clientX, y: e.clientY });
        if (pinch != null && before != null) followPinch(pinch, before, measure());
      }
      if (drag?.id === e.pointerId) {
        const dx = e.clientX - drag.x;
        const dy = e.clientY - drag.y;
        if (drag.kind === "pan") pan(dx, dy);
        else zoomAt(drag.x0, drag.y0, Math.exp((dx - dy) / ZOOM_DRAG_PX));
        drag.x = e.clientX;
        drag.y = e.clientY;
      }
      if (pressId === e.pointerId) press?.move(e);
    }
    function handlePointerUp(e: PointerEvent) {
      palms.delete(e.pointerId);
      if (touches.delete(e.pointerId)) {
        if (e.type === "pointercancel") tap.moved = true;
        if (touches.size >= 2) pinch = { state: pinch!.state, ...measure() };
        else if (touches.size === 0) {
          const still = !tap.moved && (pinch == null || pinch.state === "unsure");
          pinch = null;
          if (still && e.timeStamp - tap.t0 < TAP_MS) latest.current.onTap?.(tap.fingers);
        }
      }
      if (drag?.id === e.pointerId) drag = null;
      hand();
      if (pressId !== e.pointerId) return;
      pressId = null;
      latest.current.press?.up(e);
    }

    handRef.current = hand;
    hand();
    const controller = new AbortController();
    const { signal } = controller;
    element.addEventListener("wheel", handleWheel, { passive: false, signal });
    element.addEventListener("touchstart", handleTouchStart, { passive: false, signal });
    element.addEventListener("touchmove", handleTouchMove, { passive: false, signal });
    element.addEventListener("mousedown", handleMouseDown, { signal });
    element.addEventListener("pointerdown", handlePointerDown, { signal });
    element.addEventListener("pointermove", handlePointerMove, { signal });
    element.addEventListener("pointerup", handlePointerUp, { signal });
    element.addEventListener("pointercancel", handlePointerUp, { signal });
    element.addEventListener("gesturestart", handleGestureStart, { signal });
    element.addEventListener("gesturechange", handleGestureChange, { signal });
    window.addEventListener("keydown", handleKeyDown, { signal });
    window.addEventListener("pointerdown", () => (tabbed = false), { capture: true, signal });
    window.addEventListener("keyup", handleKeyUp, { signal });
    window.addEventListener("blur", handleBlur, { signal });
    return () => controller.abort();
  }, []);
  useEffect(() => handRef.current(), [options.pans]);
}
