import { type Signal, useSignalEffect } from "@preact/signals";
import { type ComponentChildren, type JSX } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { useApp } from "../context";
import { CLOCK, type Exported } from "../exportSvg";
import { usePanZoom } from "../hooks/usePanZoom";

// Shadow roots ignore @property, so --t would animate discretely in the preview. Register it
// on the page instead. Registering a name twice throws InvalidModificationError, which
// happens when a hot reload runs this module again in the same page; the first registration
// stays in effect.
function registerClock() {
  try {
    CSS.registerProperty(CLOCK);
  } catch (e) {
    if (!(e instanceof DOMException && e.name === "InvalidModificationError")) throw e;
  }
}

// `zoom`: relative to the scale that fits the stage
// `x`, `y`: the frame center's offset from the stage center in CSS px
type View = { zoom: number; x: number; y: number };
const FIT: View = { zoom: 1, x: 0, y: 0 };
const ZOOM_MIN = 0.25;
const ZOOM_MAX = 64;

// Returns the view zoomed by `k` about (px, py), measured from the stage center, so the point
// under it stays put. The zoom is clamped to ZOOM_MIN and ZOOM_MAX.
function zoomAbout(v: View, k: number, px: number, py: number): View {
  const zoom = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, v.zoom * k));
  const r = zoom / v.zoom;
  return { zoom, x: px - (px - v.x) * r, y: py - (py - v.y) * r };
}

// Shows the SVG on a stage that zooms and pans with usePanZoom, as the canvas does, where a
// plain drag pans too. Touches pan with one finger and pinch with two. A double click or the
// zoom readout fits the SVG to the stage again. The frame outlines the SVG's bounds.
// The SVG sits in a shadow root so its styles stay out of the page. Its CSS and SMIL
// animations are paused and seeked to the playhead.
// `dark`: show the SVG on a dark page, with its dark-mode rules applied
// `children`: controls for the right end of the bar above the stage
export function Preview({
  exported,
  dark,
  elapsed,
  children,
}: {
  exported: Exported;
  dark: boolean;
  elapsed: Signal<number>;
  children: ComponentChildren;
}) {
  const { prefs } = useApp();
  const stageRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const animations = useRef<Animation[]>([]);
  const [stage, setStage] = useState({ w: 0, h: 0 });
  const [view, setView] = useState(FIT);
  // touches on the stage, at their last position
  const pointers = useRef(new Map<number, { x: number; y: number }>());

  // client coordinates from the stage center, where the view's offset is measured from
  function fromCenter(clientX: number, clientY: number): [number, number] {
    const r = stageRef.current!.getBoundingClientRect();
    return [clientX - r.left - r.width / 2, clientY - r.top - r.height / 2];
  }
  usePanZoom(stageRef, {
    pan: (dx, dy) => setView((v) => ({ ...v, x: v.x + dx, y: v.y + dy })),
    zoomAt: (clientX, clientY, factor) => {
      const [px, py] = fromCenter(clientX, clientY);
      setView((v) => zoomAbout(v, factor, px, py));
    },
    prefs,
    dragPans: true,
  });

  useEffect(() => {
    const element = stageRef.current!;
    const observer = new ResizeObserver(([e]) =>
      setStage({ w: e.contentRect.width, h: e.contentRect.height }),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  function handlePointerDown(e: PointerEvent) {
    if (e.pointerType !== "touch") return;
    stageRef.current!.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
  }

  // One finger pans. With two, the view follows their midpoint and zooms by the change in
  // their distance.
  function handlePointerMove(e: PointerEvent) {
    const all = pointers.current;
    const last = all.get(e.pointerId);
    if (last === undefined) return;
    const now = { x: e.clientX, y: e.clientY };
    all.set(e.pointerId, now);
    if (all.size === 1) {
      setView((v) => ({ ...v, x: v.x + now.x - last.x, y: v.y + now.y - last.y }));
      return;
    }
    if (all.size !== 2) return;
    const other = [...all].find(([id]) => id !== e.pointerId)![1];
    const before = Math.hypot(last.x - other.x, last.y - other.y);
    const after = Math.hypot(now.x - other.x, now.y - other.y);
    // two pointers on the same spot give no distance to scale by
    if (before === 0) return;
    const [px, py] = fromCenter((last.x + other.x) / 2, (last.y + other.y) / 2);
    setView((v) => {
      const zoomed = zoomAbout(v, after / before, px, py);
      return {
        ...zoomed,
        x: zoomed.x + (now.x - last.x) / 2,
        y: zoomed.y + (now.y - last.y) / 2,
      };
    });
  }

  function handlePointerUp(e: PointerEvent) {
    pointers.current.delete(e.pointerId);
  }

  // clamp 0.01 ms before the end, where a looping animation wraps to its start
  function seek(t: number) {
    const at = Math.min(t, exported.duration - 0.01);
    for (const a of animations.current) a.currentTime = at;
    svgRef.current?.setCurrentTime(at / 1000);
  }

  useEffect(() => {
    registerClock();
    const host = hostRef.current!;
    const root = host.shadowRoot ?? host.attachShadow({ mode: "open" });
    const svg = dark ? exported.previewDark : exported.preview;
    root.innerHTML = `<style>svg{display:block;width:100%;height:100%}</style>${svg}`;
    const element = root.querySelector("svg")!;
    svgRef.current = element;
    element.pauseAnimations();
    animations.current = element.getAnimations({ subtree: true });
    for (const a of animations.current) a.pause();
    seek(elapsed.peek());
  }, [exported.preview, exported.previewDark, dark]);

  useSignalEffect(() => seek(elapsed.value));

  // CSS px per output px. The fit leaves 1 px on each side for the frame's outline, which
  // the stage would clip.
  const fit = Math.min((stage.w - 2) / exported.width, (stage.h - 2) / exported.height);
  const scale = Math.max(0, fit) * view.zoom;
  const w = exported.width * scale;
  const h = exported.height * scale;
  return (
    <>
      <div class="preview-bar">
        <button
          class="zoom"
          title="Zoom to fit"
          aria-label={`Zoom ${Math.round(scale * 100)}%, zoom to fit`}
          onClick={() => setView(FIT)}
        >
          {Math.round(scale * 100)}%
        </button>
        {children}
      </div>
      <div
        class="export-stage"
        ref={stageRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onDblClick={() => setView(FIT)}
      >
        <div
          class="export-frame"
          ref={hostRef}
          style={{
            width: `${w}px`,
            height: `${h}px`,
            left: `${stage.w / 2 + view.x - w / 2}px`,
            top: `${stage.h / 2 + view.y - h / 2}px`,
          }}
        />
      </div>
    </>
  );
}

// matches tags, attribute name/value pairs, and CSS property names
const TOKEN = /(<\/?\w+|\/?>)|([\w:-]+)="([^"]*)"|([\w-]+)(?=: )/g;

export function highlight(code: string): (string | JSX.Element)[] {
  const out: (string | JSX.Element)[] = [];
  let last = 0;
  for (const m of code.matchAll(TOKEN)) {
    out.push(code.slice(last, m.index));
    const k = m.index;
    if (m[1] !== undefined) {
      out.push(
        <span key={k} class="tag">
          {m[1]}
        </span>,
      );
    } else if (m[2] !== undefined) {
      out.push(
        <span key={k} class="attr">
          {m[2]}
        </span>,
        "=",
        <span key={`${k}v`} class="value">
          "{m[3]}"
        </span>,
      );
    } else {
      out.push(
        <span key={k} class="prop">
          {m[4]}
        </span>,
      );
    }
    last = m.index + m[0].length;
  }
  out.push(code.slice(last));
  return out;
}
