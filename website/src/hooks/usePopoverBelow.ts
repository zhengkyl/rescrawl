import type { RefObject } from "preact";
import { useEffect } from "preact/hooks";

// A popover opens in the top layer, outside the page layout, so this places it 6 px under
// its button each time it opens.
export function usePopoverBelow(popover: RefObject<HTMLElement>, button: RefObject<HTMLElement>) {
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
    menu.addEventListener("beforetoggle", place);
    return () => menu.removeEventListener("beforetoggle", place);
  }, []);
}
