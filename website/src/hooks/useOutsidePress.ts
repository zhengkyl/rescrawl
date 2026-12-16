import type { RefObject } from "preact";
import { useEffect, useRef } from "preact/hooks";
import { useApp } from "../context";

// Closes a menu or panel on a press outside, on the way
// down, before a stroke starts. `isOpen` false leaves the
// press alone
export function useOutsidePress(
  inside: RefObject<HTMLElement>[],
  isOpen: () => boolean,
  close: () => void,
) {
  const { closingPress } = useApp();
  // registered once, calling this render's
  const latest = useRef({ isOpen, close });
  latest.current = { isOpen, close };
  useEffect(() => {
    const press = (e: PointerEvent) => {
      const target = e.target as Node;
      if (!latest.current.isOpen() || inside.some((r) => r.current?.contains(target))) return;
      latest.current.close();
      closingPress.current = e;
    };
    document.addEventListener("pointerdown", press, true);
    return () => document.removeEventListener("pointerdown", press, true);
  }, []);
}
