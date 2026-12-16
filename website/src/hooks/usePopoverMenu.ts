import type { RefObject } from "preact";
import { useEffect } from "preact/hooks";
import { useOutsidePress } from "./useOutsidePress";

// px to the screen edges
const EDGE = 8;
// and to the button
const GAP = 6;

// places the menu by its button, and closes it sooner than
// light dismiss, which waits for pointerup
export function usePopoverMenu(popover: RefObject<HTMLElement>, button: RefObject<HTMLElement>) {
  useOutsidePress(
    [popover, button],
    () => popover.current?.matches(":popover-open") ?? false,
    () => popover.current?.hidePopover(),
  );
  useEffect(() => {
    const menu = popover.current;
    if (menu == null) return;
    const place = (e: Event) => {
      const b = button.current;
      if ((e as ToggleEvent).newState !== "open" || b == null) return;
      // the menu has a size once shown
      requestAnimationFrame(() => {
        // taller ones scroll
        menu.style.maxHeight = `${innerHeight - 2 * EDGE}px`;
        const r = b.getBoundingClientRect();
        const left = Math.min(r.left, innerWidth - menu.offsetWidth - EDGE);
        const above = r.top - GAP - menu.offsetHeight;
        const lowest = innerHeight - menu.offsetHeight - EDGE;
        // over the button when neither side has room
        const top = r.bottom + GAP <= lowest ? r.bottom + GAP : above >= EDGE ? above : lowest;
        menu.style.left = `${Math.max(EDGE, left)}px`;
        menu.style.top = `${Math.max(EDGE, top)}px`;
      });
    };
    menu.addEventListener("beforetoggle", place);
    return () => menu.removeEventListener("beforetoggle", place);
  }, []);
}
