import { batch, useComputed, useSignal, useSignalEffect } from "@preact/signals";
import { useEffect, useRef, useState } from "preact/hooks";
import { useStrokes } from "../strokeStore";
import { inkBounds } from "../hitTest";
import type { Stroke } from "../stroke";
import { clamp } from "../math";

const MIN_ZOOM = 0.05;
const MAX_ZOOM = 10;
const FIT_PAD = 40; // padding around fitted content
const ANIMATE_MS = 300;
const VIEW_KEY = "rescrawl-view-1";

const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

type View = { panX: number; panY: number; zoom: number };

const clampZoom = (z: number) => clamp(z, MIN_ZOOM, MAX_ZOOM);

// null when missing or broken
function savedView(): View | null {
  try {
    const v = JSON.parse(localStorage.getItem(VIEW_KEY)!);
    const ok = [v?.panX, v?.panY, v?.zoom].every(Number.isFinite);
    if (ok && v.zoom > 0) return { panX: v.panX, panY: v.panY, zoom: clampZoom(v.zoom) };
  } catch {}
  return null;
}

export function useCanvasView() {
  const { strokes } = useStrokes();
  const svgRef = useRef<SVGSVGElement>(null);

  // a reload keeps the view
  const [saved] = useState(savedView);
  const panX = useSignal(saved?.panX ?? 0);
  const panY = useSignal(saved?.panY ?? 0);
  const zoom = useSignal(saved?.zoom ?? 1);
  useSignalEffect(() => {
    const v = { panX: panX.value, panY: panY.value, zoom: zoom.value };
    try {
      localStorage.setItem(VIEW_KEY, JSON.stringify(v));
    } catch {}
  });
  const transform = useComputed(
    () => `translate(${panX.value},${panY.value}) scale(${zoom.value})`,
  );

  const animRef = useRef<number | null>(null);

  function stopAnimation() {
    if (animRef.current == null) return;
    cancelAnimationFrame(animRef.current);
    animRef.current = null;
  }

  function applyView(v: View) {
    stopAnimation();
    setView(v);
  }

  function setView(v: View) {
    batch(() => {
      panX.value = v.panX;
      panY.value = v.panY;
      zoom.value = v.zoom;
    });
  }

  function pan(dx: number, dy: number) {
    applyView({ panX: panX.value + dx, panY: panY.value + dy, zoom: zoom.value });
  }

  const viewportRect = () => svgRef.current!.getBoundingClientRect();

  function zoomAt(clientX: number, clientY: number, factor: number) {
    const rect = viewportRect();
    const mx = clientX - rect.left;
    const my = clientY - rect.top;
    const z = zoom.value;
    const newZoom = clampZoom(z * factor);
    const cx = (mx - panX.value) / z;
    const cy = (my - panY.value) / z;
    applyView({ panX: mx - cx * newZoom, panY: my - cy * newZoom, zoom: newZoom });
  }

  // geometric zoom, so the center never overshoots
  function animateTo(to: View) {
    const rect = viewportRect();
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      applyView(to);
      return;
    }
    const mx = rect.width / 2;
    const my = rect.height / 2;
    const z0 = zoom.value;
    const c0x = (mx - panX.value) / z0;
    const c0y = (my - panY.value) / z0;
    const c1x = (mx - to.panX) / to.zoom;
    const c1y = (my - to.panY) / to.zoom;
    applyView({ panX: panX.value, panY: panY.value, zoom: z0 });
    const start = performance.now();
    const frame = (now: number) => {
      const t = Math.min(1, (now - start) / ANIMATE_MS);
      const e = easeInOutCubic(t);
      const z = z0 * (to.zoom / z0) ** e;
      const cx = c0x + (c1x - c0x) * e;
      const cy = c0y + (c1y - c0y) * e;
      setView({ panX: mx - cx * z, panY: my - cy * z, zoom: z });
      animRef.current = t < 1 ? requestAnimationFrame(frame) : null;
    };
    animRef.current = requestAnimationFrame(frame);
  }

  function zoomTo(z: number) {
    const rect = viewportRect();
    const mx = rect.width / 2;
    const my = rect.height / 2;
    const next = clampZoom(z);
    const cx = (mx - panX.value) / zoom.value;
    const cy = (my - panY.value) / zoom.value;
    animateTo({ panX: mx - cx * next, panY: my - cy * next, zoom: next });
  }

  function svgToContent(clientX: number, clientY: number): { x: number; y: number } {
    const rect = viewportRect();
    return {
      x: (clientX - rect.left - panX.value) / zoom.value,
      y: (clientY - rect.top - panY.value) / zoom.value,
    };
  }

  function fitView(list: Stroke[]): View | null {
    const rect = viewportRect();
    if (rect.width === 0 || rect.height === 0) return null;

    if (list.length === 0) return { panX: rect.width / 2, panY: rect.height / 2, zoom: 1 };
    const b = inkBounds(list);
    const w = b.x1 - b.x0 + 2 * FIT_PAD;
    const h = b.y1 - b.y0 + 2 * FIT_PAD;
    const z = clampZoom(Math.min(rect.width / w, rect.height / h));
    const cx = (b.x0 + b.x1) / 2;
    const cy = (b.y0 + b.y1) / 2;
    return { panX: rect.width / 2 - cx * z, panY: rect.height / 2 - cy * z, zoom: z };
  }

  function fitStrokes(list: Stroke[]) {
    const v = fitView(list);
    if (v != null) animateTo(v);
  }

  function fitToView() {
    fitStrokes(strokes.value);
  }

  useEffect(() => {
    // the first visit fits the drawing
    if (saved == null) {
      const first = fitView(strokes.value);
      if (first != null) applyView(first);
    }
    const svg = svgRef.current!;
    svg.addEventListener("pointerdown", stopAnimation);
    return () => {
      stopAnimation();
      svg.removeEventListener("pointerdown", stopAnimation);
    };
  }, []);

  return {
    svgRef,
    transform,
    fitToView,
    fitStrokes,
    svgToContent,
    panX,
    panY,
    zoom,
    zoomTo,
    zoomAt,
    pan,
  };
}
