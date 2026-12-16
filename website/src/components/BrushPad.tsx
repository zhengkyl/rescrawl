import { useComputed } from "@preact/signals";
import type { ComponentChildren } from "preact";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { Point } from "rescrawl";
import type { Brush } from "../brushes";
import { inkBounds } from "../hitTest";
import { useDrawing } from "../hooks/useDrawing";
import { useGestures } from "../hooks/useGestures";
import { useNarrow } from "../hooks/useNarrow";
import { usePanZoom } from "../hooks/usePanZoom";
import { type Nib, speedKnobs, startStroke } from "../ink";
import { clamp } from "../math";
import { drawInks, LiveInk } from "./canvas/drawInk";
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
  const view = usePanZoom({ min: MIN_ZOOM, max: MAX_ZOOM, centered: true });
  const percent = useComputed(() => `${Math.round(view.zoom.value * 100)}%`);
  const [drawn, setDrawn] = useState<Input[]>([]);
  const drawing = useDrawing(view.toContent);
  const busy = useComputed(() => drawing.live.value != null).value;
  const empty = drawn.length === 0;
  const inputs = empty && !busy ? SAMPLE : drawn;
  const nibOf = ({ size, color, knobs }: Brush, pointer: string, zoom: number): Nib => ({
    size: size / zoom,
    color,
    zoom,
    pointer,
    knobs,
    speed,
  });
  // as if this brush had drawn it, at the same zoom
  const strokes = useMemo(
    () =>
      brush == null
        ? []
        : inputs.map(
            ({ points, pointer, zoom }) =>
              startStroke(nibOf(brush, pointer, zoom)).end(points).stroke,
          ),
    [inputs, brush, speed],
  );

  function fit() {
    if (strokes.length > 0) view.setView(view.fitted(inkBounds(strokes), FIT_PAD, 1));
  }
  // of the press
  const at = useRef({ pointer: "", zoom: 1 });
  const undo = () => setDrawn((drawn) => drawn.slice(0, -1));
  function clear() {
    setDrawn([]);
    view.setView({ panX: 0, panY: 0, zoom: 1 });
  }
  useGestures(view.svgRef, {
    pan: view.pan,
    zoomAt: view.zoomAt,
    onTap: (fingers) => {
      if (fingers === 2) undo();
    },
    press: {
      down(e) {
        if (brush == null) return;
        at.current = { pointer: e.pointerType, zoom: Math.round(view.zoom.value * 100) / 100 };
        drawing.start(e, nibOf(brush, at.current.pointer, at.current.zoom));
      },
      move: drawing.move,
      up(e) {
        const made = drawing.end(e);
        if (made != null) setDrawn((drawn) => [...drawn, { points: made.points, ...at.current }]);
      },
      cancel: drawing.cancel,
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
      <svg id="brush-pad" ref={view.svgRef} aria-label="Test pad">
        {/* its origin is the pad's middle at any size */}
        <svg x="50%" y="50%" overflow="visible">
          <g transform={view.transform}>
            {drawInks(strokes, view.inkPx, (ink) => ink)}
            <LiveInk live={drawing.live} px={view.inkPx} />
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
