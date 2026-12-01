import type { RefObject } from "preact";
import { useEffect } from "preact/hooks";

// A popover opens in the top layer, outside the page layout, so this places it 6 px under
// its button each time it opens.
// Light dismiss closes a popover on pointerup, so a stroke started outside the menu left it
// open until the stroke ended. This closes it on pointerdown. Presses on the button are
// skipped because the button toggles the menu itself.
export function usePopoverMenu(popover: RefObject<HTMLElement>, button: RefObject<HTMLElement>) {
  useEffect(() => {
    const menu = popover.current;
    if (menu === null) return;
    const place = (e: Event) => {
      const b = button.current;
      if ((e as ToggleEvent).newState !== "open" || b === null) return;
      const r = b.getBoundingClientRect();
      menu.style.left = `${r.left}px`;
      menu.style.top = `${r.bottom + 6}px`;
    };
    const dismiss = (e: PointerEvent) => {
      const target = e.target as Node;
      if (!menu.matches(":popover-open")) return;
      if (menu.contains(target) || button.current?.contains(target)) return;
      menu.hidePopover();
    };
    menu.addEventListener("beforetoggle", place);
    document.addEventListener("pointerdown", dismiss, true);
    return () => {
      menu.removeEventListener("beforetoggle", place);
      document.removeEventListener("pointerdown", dismiss, true);
    };
  }, []);
}
