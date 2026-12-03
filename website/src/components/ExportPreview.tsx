import { type Signal, useSignalEffect } from "@preact/signals";
import { type ComponentChildren, type JSX } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { useApp } from "../context";
import type { Exported } from "../exportSvg";
import { useGestures } from "../hooks/useGestures";

// `zoom`: 1 fits the stage
// `x`, `y`: CSS px from stage center to frame center
type View = { zoom: number; x: number; y: number };
const FIT: View = { zoom: 1, x: 0, y: 0 };
const ZOOM_MIN = 0.25;
const ZOOM_MAX = 64;

function zoomAbout(v: View, k: number, px: number, py: number): View {
  const zoom = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, v.zoom * k));
  const r = zoom / v.zoom;
  return { zoom, x: px - (px - v.x) * r, y: py - (py - v.y) * r };
}

// shadow root keeps SVG styles out of the page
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

  useGestures(stageRef, {
    pan: (dx, dy) => setView((v) => ({ ...v, x: v.x + dx, y: v.y + dy })),
    zoomAt: (clientX, clientY, factor) => {
      const r = stageRef.current!.getBoundingClientRect();
      const px = clientX - r.left - r.width / 2;
      const py = clientY - r.top - r.height / 2;
      setView((v) => zoomAbout(v, factor, px, py));
    },
    prefs,
  });

  useEffect(() => {
    const element = stageRef.current!;
    const observer = new ResizeObserver(([e]) =>
      setStage({ w: e.contentRect.width, h: e.contentRect.height }),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // stop just before the end, where a loop wraps
  function seek(t: number) {
    const at = Math.min(t, exported.duration - 0.01);
    for (const a of animations.current) a.currentTime = at;
    svgRef.current?.setCurrentTime(at / 1000);
  }

  useEffect(() => {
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

  // 1 px on each side for the outline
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
      <div class="export-stage" ref={stageRef} onDblClick={() => setView(FIT)}>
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
