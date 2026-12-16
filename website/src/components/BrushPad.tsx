import { type Signal, useComputed, useSignal } from "@preact/signals";
import type { ComponentChildren } from "preact";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { Point } from "rescrawl";
import type { Brush } from "../brushes";
import { inkBounds } from "../hitTest";
import { useGestures } from "../hooks/useGestures";
import { useNarrow } from "../hooks/useNarrow";
import { makeStroke, speedKnobs, startStroke } from "../ink";
import { clamp } from "../math";
import { eventTime, type Stroke, timeNow } from "../stroke";
import { drawInk, drawInks } from "./drawInk";
import { Icon } from "./Icon";

const MIN_ZOOM = 0.05;
const MAX_ZOOM = 64;
const FIT_PAD = 64; // screen px around fitted ink

// what drew a stroke, for the brush to redraw
type Input = { points: Point[]; pointer: string; zoom: number };

// Shown while nothing is drawn: loops around the origin,
// each smaller, slow over their tops and at the ends, for
// the widths to change.
function loops(): Point[] {
  const points: Point[] = [];
  const end = 2.9 * Math.PI;
  let angle = -end;
  for (let t = 0; angle < end; t += 16) {
    const r = 32 - 0.7 * angle;
    points.push({ x: 15 * angle - r * Math.sin(angle), y: -r * Math.cos(angle), t });
    angle += 0.1 * clamp(end - Math.abs(angle), 0.2, 1.6);
  }
  return points;
}
const SAMPLE: Input[] = [{ points: loops(), pointer: "mouse", zoom: 1 }];

function Live({
  live,
  px,
}: {
  live: Signal<{ stroke: Stroke; d: string } | null>;
  px: Signal<number>;
}) {
  return live.value && <g>{drawInk(live.value.stroke, live.value.d, "live", px)}</g>;
}

// Draws with the brush, and redraws its strokes as the
// brush changes.
// `brush`: none when the tray has none
// `children`: over its bottom, or under it on a phone
export function BrushPad({
  brush,
  onClose,
  children,
}: {
  brush: Brush | undefined;
  onClose: () => void;
  children: ComponentChildren;
}) {
  const narrow = useNarrow();
  const speed = speedKnobs.value;
  const svgRef = useRef<SVGSVGElement>(null);
  const [drawn, setDrawn] = useState<Input[]>([]);
  const live = useSignal<{ stroke: Stroke; d: string } | null>(null);
  const drawing = useComputed(() => live.value != null).value;
  const empty = drawn.length === 0;
  const inputs = empty && !drawing ? SAMPLE : drawn;
  // as if this brush had drawn it, at the same zoom
  const strokes = useMemo(() => {
    if (brush == null) return [];
    const { knobs, size, color } = brush;
    return inputs.map(({ points, pointer, zoom }) => {
      const look = { size: size / zoom, color, zoom };
      return makeStroke(knobs, speed, look, pointer, points).stroke;
    });
  }, [inputs, brush, speed]);

  // screen px from the pad's middle to the origin
  const panX = useSignal(0);
  const panY = useSignal(0);
  const zoom = useSignal(1);
  const transform = useComputed(
    () => `translate(${panX.value},${panY.value}) scale(${zoom.value})`,
  );
  const percent = useComputed(() => `${Math.round(zoom.value * 100)}%`);
  const px = useComputed(() => 2 ** Math.round(Math.log2(zoom.value * devicePixelRatio)));
  function fit() {
    const r = svgRef.current!.getBoundingClientRect();
    const box = strokes.length > 0 ? inkBounds(strokes) : { x0: 0, y0: 0, x1: 0, y1: 0 };
    const room = Math.min(
      (r.width - 2 * FIT_PAD) / (box.x1 - box.x0),
      (r.height - 2 * FIT_PAD) / (box.y1 - box.y0),
    );
    zoom.value = clamp(room, MIN_ZOOM, 1);
    panX.value = (-(box.x0 + box.x1) / 2) * zoom.value;
    panY.value = (-(box.y0 + box.y1) / 2) * zoom.value;
  }

  const press = useRef<{ input: Input; ink: ReturnType<typeof startStroke> } | null>(null);
  const frame = useRef(0);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  // screen px from the pad's middle
  function fromMiddle(clientX: number, clientY: number) {
    const r = svgRef.current!.getBoundingClientRect();
    return { x: clientX - r.left - r.width / 2, y: clientY - r.top - r.height / 2 };
  }
  function pointAt(e: PointerEvent): Point {
    const at = fromMiddle(e.clientX, e.clientY);
    const x = (at.x - panX.value) / zoom.value;
    const y = (at.y - panY.value) / zoom.value;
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
  function clear() {
    setDrawn([]);
    panX.value = 0;
    panY.value = 0;
    zoom.value = 1;
  }
  useGestures(svgRef, {
    pan(dx, dy) {
      panX.value += dx;
      panY.value += dy;
    },
    zoomAt(clientX, clientY, factor) {
      const { x, y } = fromMiddle(clientX, clientY);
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
        if (brush == null) return;
        const { knobs, size, color } = brush;
        const at = Math.round(zoom.value * 100) / 100;
        const look = { size: size / at, color, zoom: at };
        press.current = {
          input: { points: [pointAt(e)], pointer: e.pointerType, zoom: at },
          ink: startStroke(knobs, speed, look, e.pointerType),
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
    <div class="pad">
      <svg id="brush-pad" ref={svgRef} aria-label="Test pad">
        {/* its origin is the pad's middle at any size */}
        <svg x="50%" y="50%" overflow="visible">
          <g transform={transform}>
            {drawInks(strokes, px, (ink) => ink)}
            <Live live={live} px={px} />
          </g>
        </svg>
        {brush == null && (
          <text x="50%" y="50%" text-anchor="middle" dominant-baseline="middle">
            Add a brush
          </text>
        )}
      </svg>
      <div class="pad-bar">
        {!narrow && (
          <>
            <button disabled={empty} onClick={undo}>
              Undo
            </button>
            <button title="Zoom to fit" onClick={fit}>
              {percent}
            </button>
          </>
        )}
        {(!narrow || !empty) && (
          <button disabled={empty} onClick={clear}>
            Clear
          </button>
        )}
        {!narrow && (
          <button class="close" onClick={onClose} aria-label="Close">
            <Icon>
              <path d="M6 6l12 12M18 6 6 18" />
            </Icon>
          </button>
        )}
      </div>
      {children}
    </div>
  );
}
