import { type Signal, useComputed, useSignal } from "@preact/signals";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { Point } from "rescrawl";
import { inkBounds } from "../hitTest";
import { useGestures } from "../hooks/useGestures";
import { brushKnobs, makeStroke, speedKnobs, startStroke } from "../ink";
import { clamp } from "../math";
import { type Brush, eventTime, type Stroke, timeNow } from "../stroke";
import { BrushControls, brushes } from "./Brushes";
import { drawInk, drawInks } from "./drawInk";
import { Icon } from "./Icon";

const MIN_ZOOM = 0.05;
const MAX_ZOOM = 64;
const FIT_PAD = 64; // screen px around fitted ink

// what drew a stroke, for the brush to redraw
type Input = { points: Point[]; pointer: string; zoom: number };

function Live({
  live,
  px,
}: {
  live: Signal<{ stroke: Stroke; d: string } | null>;
  px: Signal<number>;
}) {
  return live.value && <g>{drawInk(live.value.stroke, live.value.d, "live", px)}</g>;
}

// draws with the brush, and redraws its strokes as the
// brush changes
export function BrushPad({ tool, onClose }: { tool: Brush; onClose: () => void }) {
  const brush = brushKnobs.value[tool];
  const speed = speedKnobs.value;
  const { size, color } = brushes.value[tool];
  const svgRef = useRef<SVGSVGElement>(null);
  const [drawn, setDrawn] = useState<Input[]>([]);
  // as if this brush had drawn it, at the same zoom
  const strokes = useMemo(
    () =>
      drawn.map(({ points, pointer, zoom }) => {
        const look = { size: size / zoom, color, zoom };
        return makeStroke(brush, speed, look, pointer, points).stroke;
      }),
    [drawn, brush, speed, size, color],
  );

  // screen px from the pad's corner to the origin
  const panX = useSignal(0);
  const panY = useSignal(0);
  const zoom = useSignal(1);
  const transform = useComputed(
    () => `translate(${panX.value},${panY.value}) scale(${zoom.value})`,
  );
  const px = useComputed(() => 2 ** Math.round(Math.log2(zoom.value * devicePixelRatio)));
  function fit() {
    const r = svgRef.current!.getBoundingClientRect();
    const box = strokes.length > 0 ? inkBounds(strokes) : { x0: 0, y0: 0, x1: 0, y1: 0 };
    const room = Math.min(
      (r.width - 2 * FIT_PAD) / (box.x1 - box.x0),
      (r.height - 2 * FIT_PAD) / (box.y1 - box.y0),
    );
    zoom.value = clamp(room, MIN_ZOOM, 1);
    panX.value = r.width / 2 - ((box.x0 + box.x1) / 2) * zoom.value;
    panY.value = r.height / 2 - ((box.y0 + box.y1) / 2) * zoom.value;
  }

  const press = useRef<{ input: Input; ink: ReturnType<typeof startStroke> } | null>(null);
  const live = useSignal<{ stroke: Stroke; d: string } | null>(null);
  const drawing = useComputed(() => live.value != null).value;
  const frame = useRef(0);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  function pointAt(e: PointerEvent): Point {
    const r = svgRef.current!.getBoundingClientRect();
    const x = (e.clientX - r.left - panX.value) / zoom.value;
    const y = (e.clientY - r.top - panY.value) / zoom.value;
    // a mouse reports a fixed 0.5
    const p = e.pointerType === "pen" ? { p: e.pressure } : {};
    return { x, y, t: eventTime(e), ...p };
  }
  function drawFrame() {
    const a = press.current;
    if (a == null) return;
    live.value = { stroke: a.ink.look, d: a.ink.draw(a.input.points, timeNow()) };
    frame.current = requestAnimationFrame(drawFrame);
  }
  function endPress() {
    cancelAnimationFrame(frame.current);
    press.current = null;
    live.value = null;
  }
  const undo = () => setDrawn((drawn) => drawn.slice(0, -1));
  useGestures(svgRef, {
    pan(dx, dy) {
      panX.value += dx;
      panY.value += dy;
    },
    zoomAt(clientX, clientY, factor) {
      const r = svgRef.current!.getBoundingClientRect();
      const x = clientX - r.left;
      const y = clientY - r.top;
      const next = clamp(zoom.value * factor, MIN_ZOOM, MAX_ZOOM);
      const k = next / zoom.value;
      panX.value = x - (x - panX.value) * k;
      panY.value = y - (y - panY.value) * k;
      zoom.value = next;
    },
    onTap: (fingers) => {
      if (fingers === 2) undo();
    },
    press: {
      down(e) {
        const at = Math.round(zoom.value * 100) / 100;
        const look = { size: size / at, color, zoom: at };
        press.current = {
          input: { points: [pointAt(e)], pointer: e.pointerType, zoom: at },
          ink: startStroke(brush, speed, look, e.pointerType),
        };
        drawFrame();
      },
      move: (e) => press.current?.input.points.push(pointAt(e)),
      up(e) {
        const a = press.current;
        if (a == null) return;
        // end dwell
        const { points } = a.input;
        const last = points[points.length - 1];
        points.push({ ...last, t: Math.max(eventTime(e), last.t) });
        endPress();
        setDrawn((drawn) => [...drawn, a.input]);
      },
      cancel: endPress,
    },
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.key.toLowerCase() !== "z") return;
      e.preventDefault();
      undo();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div class="editor-pad">
      <svg id="brush-pad" ref={svgRef} aria-label="Drawing pad">
        <g transform={transform}>
          {drawInks(strokes, px, (ink) => ink)}
          <Live live={live} px={px} />
        </g>
        {drawn.length === 0 && !drawing && (
          <text x="50%" y="50%" text-anchor="middle">
            {`Draw here to try the ${tool}`}
          </text>
        )}
      </svg>
      <div class="pad-bar">
        <button disabled={drawn.length === 0} onClick={undo}>
          Undo
        </button>
        <button disabled={drawn.length === 0} onClick={() => setDrawn([])}>
          Clear
        </button>
        <button title="Zoom to fit" onClick={fit}>
          {useComputed(() => `${Math.round(zoom.value * 100)}%`)}
        </button>
        <button class="close" onClick={onClose} aria-label="Close">
          <Icon>
            <path d="M6 6l12 12M18 6 6 18" />
          </Icon>
        </button>
      </div>
      <div class="pad-ink">
        <BrushControls brush={tool} />
      </div>
    </div>
  );
}
