import type { RefObject } from "preact";
import { useEffect } from "preact/hooks";
import { useApp } from "../context";

// px to the screen edges
const EDGE = 8;
// and to the button
const GAP = 6;

// light dismiss waits for pointerup
// close on pointerdown, before a stroke starts
export function usePopoverMenu(popover: RefObject<HTMLElement>, button: RefObject<HTMLElement>) {
  const { closingPress } = useApp();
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
    const dismiss = (e: PointerEvent) => {
      const target = e.target as Node;
      if (!menu.matches(":popover-open")) return;
      if (menu.contains(target) || button.current?.contains(target)) return;
      menu.hidePopover();
      closingPress.current = e;
    };
    menu.addEventListener("beforetoggle", place);
    document.addEventListener("pointerdown", dismiss, true);
    return () => {
      menu.removeEventListener("beforetoggle", place);
      document.removeEventListener("pointerdown", dismiss, true);
    };
  }, []);
}
