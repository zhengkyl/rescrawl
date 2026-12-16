import { signal } from "@preact/signals";
import type { ComponentChildren, JSX, RefObject } from "preact";
import { useLayoutEffect, useRef } from "preact/hooks";
import { brushOf, tray, type TrayTool } from "../brushes";
import { useApp } from "../context";
import { useNarrow } from "../hooks/useNarrow";
import { type PressHandlers, useToolPress } from "../hooks/useToolPress";
import { clamp } from "../math";
import { InkDot, ToolArt } from "./ToolArt";
import "./toolRack.css";

// px between tools, down to the least that a finger can
// tell apart, then they scroll
const PITCH = 52;
const MIN_PITCH = 44;
// px from the tools to the tray's ends, for its buttons,
// and in brush settings for the trash and the plus
const SIDE = 52;
// px from a wide screen's tray to the screen's edges
const EDGE = 8;
// px over which they fade out at an end with more
const FADE = 16;
// px, for a wheel that counts lines
const WHEEL_LINE = 16;

const page = document.documentElement;
const pageWidth = signal(page.clientWidth);
addEventListener("resize", () => (pageWidth.value = page.clientWidth));

const still = matchMedia("(prefers-reduced-motion: reduce)");

// px, the same in the tray and in brush settings, so the
// tools rise from their places
let scrolled: number | null = null;

// `width`: of the rack, less than its tools' when it
// scrolls
export function useRack() {
  const count = tray.value.tools.length;
  const room = pageWidth.value - 2 * SIDE - (useNarrow() ? 0 : 2 * EDGE);
  const pitch = clamp(room / count, MIN_PITCH, PITCH);
  const width = Math.min(pitch * count, room);
  return { pitch, width, scrolls: pitch * count > room + 0.5 };
}

// The tray's tools, each a button, in a row that scrolls
// sideways when they don't fit.
// `order`: where they stand
// `shown`: no while brush settings has them instead
// `button`: what differs between the tray and brush
// settings
// `before, after`: at its ends
export function ToolRack({
  order,
  shown,
  scrollerRef,
  button,
  before,
  after,
  ...handlers
}: {
  order: TrayTool[];
  shown: boolean;
  scrollerRef: RefObject<HTMLDivElement>;
  button: (tool: TrayTool, i: number) => JSX.HTMLAttributes<HTMLButtonElement>;
  before?: ComponentChildren;
  after?: ComponentChildren;
} & PressHandlers) {
  const { tool } = useApp();
  const { tools } = tray.value;
  const { pitch, width, scrolls } = useRack();

  function fade() {
    const el = scrollerRef.current!;
    const more = el.scrollWidth - el.clientWidth - el.scrollLeft;
    el.style.setProperty("--fade-left", `${clamp(el.scrollLeft, 0, FADE)}px`);
    el.style.setProperty("--fade-right", `${clamp(more, 0, FADE)}px`);
  }
  const { presses, stopGlide, isPressed } = useToolPress(scrollerRef, scrolls, {
    ...handlers,
    onTap: (tool, wasHeld) => {
      showHeld(behavior);
      handlers.onTap?.(tool, wasHeld);
    },
  });
  const heldAt = tools.findIndex((t) => t.id === tool);
  function showHeld(behavior: ScrollBehavior) {
    if (heldAt < 0) return;
    stopGlide();
    const el = scrollerRef.current!;
    const from = (heldAt + 1) * pitch + FADE - width;
    el.scrollTo({ left: clamp(el.scrollLeft, from, heldAt * pitch - FADE), behavior });
  }
  // once it has a size: a dialog opens after its content
  // is in
  const placed = useRef(false);
  useLayoutEffect(() => {
    const el = scrollerRef.current!;
    const observer = new ResizeObserver(() => {
      if (!placed.current && el.clientWidth > 0) {
        placed.current = true;
        if (scrolled == null) showHeld("instant");
        else el.scrollLeft = scrolled;
      }
      fade();
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    if (shown && placed.current && scrolled != null) scrollerRef.current!.scrollLeft = scrolled;
  }, [shown]);
  const behavior = still.matches ? "instant" : "smooth";
  useLayoutEffect(() => {
    if (!placed.current) return;
    // not from under a finger
    if (!isPressed()) showHeld(behavior);
    fade();
  }, [heldAt, tools.length, pitch, width]);

  useLayoutEffect(() => {
    if (!scrolls) return;
    const el = scrollerRef.current!;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      e.preventDefault();
      el.scrollLeft += e.deltaY * (e.deltaMode === WheelEvent.DOM_DELTA_LINE ? WHEEL_LINE : 1);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [scrolls]);

  return (
    <div class={`rack${scrolls ? " scrolls" : ""}`} style={{ "--pitch": `${pitch}px`, width }}>
      {before}
      <div
        class="scroller"
        ref={scrollerRef}
        onScroll={(e) => {
          if (shown) scrolled = e.currentTarget.scrollLeft;
          fade();
        }}
      >
        <div class="strip" style={{ width: pitch * tools.length }}>
          {tools.map((t, i) => {
            const brush = brushOf(t.id);
            const on = t.id === tool;
            const { class: more, ...props } = button(t, i);
            return (
              <button
                key={t.id}
                class={`tool${on ? " on" : ""}${t.id === "eraser" ? " eraser" : ""}${more ? ` ${more}` : ""}`}
                style={{ "--at": order.indexOf(t) }}
                aria-pressed={on}
                {...presses(t)}
                {...props}
              >
                {on && brush != null && (
                  <span class="dot-clip">
                    <InkDot brush={brush} />
                  </span>
                )}
                <ToolArt tool={t} />
              </button>
            );
          })}
        </div>
      </div>
      {after}
    </div>
  );
}
