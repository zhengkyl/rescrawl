import { type RefObject } from "preact";
import { useLayoutEffect, useRef } from "preact/hooks";
import type { TrayTool } from "../brushes";
import { type Tool, useApp } from "../context";
import { keepTouches } from "./keepTouches";

// px before a press is a drag
const DRAG_PX = 8;
// in a row that scrolls, a finger this long on a tool
// picks it up
const HOLD_MS = 250;
// a swipe's speed is read over its last ms, and dies down
// over this many more
const SPEED_MS = 80;
const GLIDE_MS = 325;

const still = matchMedia("(prefers-reduced-motion: reduce)");

type Point = { x: number; y: number; t: number };
const pointOf = (e: PointerEvent): Point => ({ x: e.clientX, y: e.clientY, t: e.timeStamp });

// A press on a tool, till it's let go.
// `before`: what was held
// `swipes`: a finger's, on a row that scrolls
// `doing`: null until it moves or lasts
// `dx, dy`: from the tool's tip to it, once it's carried
// `zero`: its x with the row all the way left, on a swipe
// `trail`: of a swipe, its last SPEED_MS
export type Press = {
  id: number;
  tool: TrayTool;
  button: HTMLElement;
  before: Tool;
  swipes: boolean;
  from: Point;
  now: Point;
  doing: null | "carry" | "swipe" | "nothing";
  dx: number;
  dy: number;
  zero: number;
  trail: Point[];
};

// `onPick`: on the way down, or once it's not a swipe
// `onTap`: let go in place
// `onLift`: carried from here, to onDrop or onCancel
export type PressHandlers = {
  onPick: (tool: TrayTool) => void;
  onTap?: (tool: TrayTool, wasHeld: boolean) => void;
  onLift?: (press: Press) => void;
  onDrop?: () => void;
  onCancel?: () => void;
};

// Presses on the tray's tools.
// - A press picks a tool, and carries it once it moves.
// - In a row that scrolls, a finger's sideways swipe
//   scrolls it, a tap picks, and a hold or a pull up
//   carries.
// The browser doesn't scroll the row. iOS won't for an
// element with pointer-events: none (WebKit bug 183870),
// which the scroller has as it reaches over the drawing.
// And a browser that may scroll can take a finger at any
// time, so a tool would be dropped.
export function useToolPress(
  scrollerRef: RefObject<HTMLElement>,
  scrolls: boolean,
  { onPick, onTap, onLift, onDrop, onCancel }: PressHandlers,
) {
  const { tool: held } = useApp();
  const press = useRef<Press | null>(null);
  const hold = useRef(0);
  const glide = useRef(0);
  const stopGlide = () => cancelAnimationFrame(glide.current);

  useLayoutEffect(() => {
    const controller = new AbortController();
    keepTouches(scrollerRef.current!, { signal: controller.signal });
    return () => {
      controller.abort();
      clearTimeout(hold.current);
      stopGlide();
    };
  }, []);

  function end() {
    press.current = null;
    clearTimeout(hold.current);
  }
  function cancel() {
    const carried = press.current?.doing === "carry";
    end();
    if (carried) onCancel!();
  }
  function lift(p: Press) {
    clearTimeout(hold.current);
    const { left, top, width } = p.button.getBoundingClientRect();
    p.doing = "carry";
    p.dx = p.now.x - (left + width / 2);
    p.dy = p.now.y - top;
    if (p.swipes) onPick(p.tool);
    onLift!(p);
  }
  function swipe(p: Press) {
    // not by steps, as Safari rounds it
    scrollerRef.current!.scrollLeft = p.zero - p.now.x;
    p.trail = [...p.trail.filter((at) => p.now.t - at.t < SPEED_MS), p.now];
  }
  function letGlide({ trail }: Press, t: number) {
    const el = scrollerRef.current!;
    const last = trail[trail.length - 1];
    const ms = last.t - trail[0].t;
    // it stopped first
    if (still.matches || ms === 0 || t - last.t > SPEED_MS) return;
    const from = el.scrollLeft;
    const by = ((trail[0].x - last.x) / ms) * GLIDE_MS;
    const start = performance.now();
    const step = () => {
      const left = by * Math.exp((start - performance.now()) / GLIDE_MS);
      const at = from + by - left;
      el.scrollLeft = at;
      const inside = at > 0 && at < el.scrollWidth - el.clientWidth;
      if (inside && Math.abs(left) > 0.5) glide.current = requestAnimationFrame(step);
    };
    step();
  }

  const presses = (tool: TrayTool) => ({
    onPointerDown: (e: PointerEvent) => {
      if (e.button !== 0 || (press.current != null && !e.isPrimary)) return;
      // the end of the one before got lost
      cancel();
      stopGlide();
      const button = e.currentTarget as HTMLElement;
      button.setPointerCapture(e.pointerId);
      const from = pointOf(e);
      const swipes = scrolls && e.pointerType !== "mouse";
      const p: Press = {
        id: e.pointerId,
        tool,
        button,
        before: held,
        swipes,
        from,
        now: from,
        doing: null,
        dx: 0,
        dy: 0,
        zero: 0,
        trail: [],
      };
      press.current = p;
      if (!swipes) onPick(tool);
      else if (onLift != null) hold.current = window.setTimeout(() => lift(p), HOLD_MS);
    },
    onPointerMove: (e: PointerEvent) => {
      const p = press.current;
      if (p?.id !== e.pointerId) return;
      p.now = pointOf(e);
      if (p.doing === "swipe") swipe(p);
      if (p.doing != null) return;
      const dx = Math.abs(p.now.x - p.from.x);
      const dy = Math.abs(p.now.y - p.from.y);
      if (Math.hypot(dx, dy) < DRAG_PX) return;
      if (p.swipes && dx > dy) {
        clearTimeout(hold.current);
        p.doing = "swipe";
        p.zero = scrollerRef.current!.scrollLeft + p.now.x;
        p.trail = [p.now];
      } else if (onLift != null) lift(p);
      else p.doing = "nothing";
    },
    onPointerUp: (e: PointerEvent) => {
      const p = press.current;
      if (p?.id !== e.pointerId) return;
      end();
      if (p.doing === "carry") onDrop!();
      else if (p.doing === "swipe") letGlide(p, e.timeStamp);
      else if (p.doing == null) {
        if (p.swipes) onPick(tool);
        onTap?.(tool, p.before === tool.id);
      }
    },
    onPointerCancel: (e: PointerEvent) => {
      if (press.current?.id === e.pointerId) cancel();
    },
  });
  return { presses, stopGlide, isPressed: () => press.current != null };
}
