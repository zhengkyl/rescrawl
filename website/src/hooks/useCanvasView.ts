import { useSignalEffect } from "@preact/signals";
import { useEffect, useRef, useState } from "preact/hooks";
import { grow } from "../box";
import { inkBounds } from "../hitTest";
import { clamp } from "../math";
import type { Stroke } from "../stroke";
import { useStrokes } from "../strokeStore";
import { usePanZoom, type View } from "./usePanZoom";

const MIN_ZOOM = 0.05;
const MAX_ZOOM = 10;
const FIT_PAD = 40; // drawing px around fitted ink
const ANIMATE_MS = 300;
const VIEW_KEY = "rescrawl-view-1";

const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

// none when missing or broken
function savedView(): View | undefined {
  try {
    const v = JSON.parse(localStorage.getItem(VIEW_KEY)!);
    const ok = [v?.panX, v?.panY, v?.zoom].every(Number.isFinite);
    if (ok && v.zoom > 0) {
      return { panX: v.panX, panY: v.panY, zoom: clamp(v.zoom, MIN_ZOOM, MAX_ZOOM) };
    }
  } catch {}
  return undefined;
}

// the canvas's pan and zoom: saved, and animated when it
// jumps
export function useCanvasView() {
  const { strokes } = useStrokes();
  // a reload keeps the view
  const [saved] = useState(savedView);
  const view = usePanZoom({ min: MIN_ZOOM, max: MAX_ZOOM, start: saved });
  const { svgRef, panX, panY, zoom, setView } = view;
  useSignalEffect(() => {
    const v = { panX: panX.value, panY: panY.value, zoom: zoom.value };
    try {
      localStorage.setItem(VIEW_KEY, JSON.stringify(v));
    } catch {}
  });

  const frame = useRef(0);
  const stopAnimation = () => cancelAnimationFrame(frame.current);

  // geometric zoom, so the center never overshoots
  function animateTo(to: View) {
    stopAnimation();
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setView(to);
      return;
    }
    const { x: mx, y: my } = view.middle();
    const z0 = zoom.value;
    const c0x = (mx - panX.value) / z0;
    const c0y = (my - panY.value) / z0;
    const c1x = (mx - to.panX) / to.zoom;
    const c1y = (my - to.panY) / to.zoom;
    const start = performance.now();
    const step = (now: number) => {
      const t = clamp((now - start) / ANIMATE_MS, 0, 1);
      const e = easeInOutCubic(t);
      const z = z0 * (to.zoom / z0) ** e;
      const cx = c0x + (c1x - c0x) * e;
      const cy = c0y + (c1y - c0y) * e;
      setView({ panX: mx - cx * z, panY: my - cy * z, zoom: z });
      if (t < 1) frame.current = requestAnimationFrame(step);
    };
    frame.current = requestAnimationFrame(step);
  }

  function fitView(list: Stroke[]): View {
    if (list.length > 0) return view.fitted(grow(inkBounds(list), FIT_PAD));
    const { x, y } = view.middle();
    return { panX: x, panY: y, zoom: 1 };
  }
  const fitStrokes = (list: Stroke[]) => animateTo(fitView(list));

  useEffect(() => {
    // the first visit fits the drawing
    if (saved == null) setView(fitView(strokes.value));
    const svg = svgRef.current!;
    svg.addEventListener("pointerdown", stopAnimation);
    return () => {
      stopAnimation();
      svg.removeEventListener("pointerdown", stopAnimation);
    };
  }, []);

  return {
    ...view,
    fitStrokes,
    fitToView: () => fitStrokes(strokes.value),
    zoomTo: (z: number) => animateTo(view.zoomedAt(view.middle(), z)),
    pan(dx: number, dy: number) {
      stopAnimation();
      view.pan(dx, dy);
    },
    zoomAt(clientX: number, clientY: number, factor: number) {
      stopAnimation();
      view.zoomAt(clientX, clientY, factor);
    },
  };
}
