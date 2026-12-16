import { useRef } from "preact/hooks";
import type { XY } from "../../math";

const DOUBLE_MS = 400; // between the taps of a double tap

// What a tool does with a press on the canvas, from where
// it took it.
// `move`: `at` in the drawing, `far` once it's a drag
// `end`: let go
// `lost`: the browser took the pointer, else it cancels
// `cancel`: as though it never was
export type CanvasPress = {
  move: (e: PointerEvent, at: XY, far: boolean) => void;
  end: (e: PointerEvent) => void;
  lost?: (e: PointerEvent) => void;
  cancel: () => void;
};

// returns whether a tap is the second on the same thing,
// soon after
export function useDoubleTap() {
  const last = useRef<{ t: number; key: string } | null>(null);
  return (e: PointerEvent, key: string): boolean => {
    const was = last.current;
    const again = was != null && was.key === key && e.timeStamp - was.t < DOUBLE_MS;
    last.current = again ? null : { t: e.timeStamp, key };
    return again;
  };
}
