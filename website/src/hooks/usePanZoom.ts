import { batch, useComputed, useSignal } from "@preact/signals";
import { useRef } from "preact/hooks";
import type { Box } from "../box";
import { clamp, type XY } from "../math";

// `panX, panY`: screen px from the drawing's home to its
// origin
export type View = { panX: number; panY: number; zoom: number };

// The part of a drawing an svg shows.
// `centered`: home is the svg's middle, else its corner
export function usePanZoom({
  min,
  max,
  start = { panX: 0, panY: 0, zoom: 1 },
  centered = false,
}: {
  min: number;
  max: number;
  start?: View;
  centered?: boolean;
}) {
  const svgRef = useRef<SVGSVGElement>(null);
  const panX = useSignal(start.panX);
  const panY = useSignal(start.panY);
  const zoom = useSignal(start.zoom);
  const transform = useComputed(
    () => `translate(${panX.value},${panY.value}) scale(${zoom.value})`,
  );
  // device px a drawing px, to the nearest power of 2, so
  // zooming redraws textured ink once a doubling
  const inkPx = useComputed(() => 2 ** Math.round(Math.log2(zoom.value * devicePixelRatio)));

  // the svg's middle, from home
  function middle(): XY {
    const { width, height } = svgRef.current!.getBoundingClientRect();
    return centered ? { x: 0, y: 0 } : { x: width / 2, y: height / 2 };
  }
  function fromHome(clientX: number, clientY: number): XY {
    const { left, top, width, height } = svgRef.current!.getBoundingClientRect();
    const home = centered ? { x: left + width / 2, y: top + height / 2 } : { x: left, y: top };
    return { x: clientX - home.x, y: clientY - home.y };
  }
  function toContent(clientX: number, clientY: number): XY {
    const { x, y } = fromHome(clientX, clientY);
    return { x: (x - panX.value) / zoom.value, y: (y - panY.value) / zoom.value };
  }
  function setView(v: View) {
    batch(() => {
      panX.value = v.panX;
      panY.value = v.panY;
      zoom.value = v.zoom;
    });
  }
  // the view at `zoom` with what's at `x, y` still there
  function zoomedAt({ x, y }: XY, to: number): View {
    const next = clamp(to, min, max);
    const k = next / zoom.value;
    return { panX: x - (x - panX.value) * k, panY: y - (y - panY.value) * k, zoom: next };
  }
  // `pad`: screen px around it
  function fitted(box: Box, pad = 0, most = max): View {
    const { width, height } = svgRef.current!.getBoundingClientRect();
    const room = Math.min(
      (width - 2 * pad) / (box.x1 - box.x0),
      (height - 2 * pad) / (box.y1 - box.y0),
    );
    const zoom = clamp(room, min, most);
    const { x, y } = middle();
    return {
      panX: x - ((box.x0 + box.x1) / 2) * zoom,
      panY: y - ((box.y0 + box.y1) / 2) * zoom,
      zoom,
    };
  }
  return {
    svgRef,
    panX,
    panY,
    zoom,
    transform,
    inkPx,
    middle,
    fromHome,
    toContent,
    setView,
    zoomedAt,
    fitted,
    pan: (dx: number, dy: number) =>
      setView({ panX: panX.value + dx, panY: panY.value + dy, zoom: zoom.value }),
    zoomAt: (clientX: number, clientY: number, factor: number) =>
      setView(zoomedAt(fromHome(clientX, clientY), zoom.value * factor)),
  };
}
