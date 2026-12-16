import { type Signal, useSignalEffect } from "@preact/signals";
import { type ComponentChildren, type JSX } from "preact";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import type { Frames } from "../exportFrames";
import type { Exported } from "../exportSvg";
import { useGestures } from "../hooks/useGestures";
import type { Playhead } from "../hooks/usePlayhead";
import { clamp } from "../math";
import "./exportPreview.css";

// `zoom`: 1 fits the fit area
// `x`, `y`: CSS px from the fit area's center to
// the frame's
type View = { zoom: number; x: number; y: number };
const FIT: View = { zoom: 1, x: 0, y: 0 };
const ZOOM_MIN = 0.25;
const ZOOM_MAX = 64;

function zoomAbout(v: View, k: number, px: number, py: number): View {
  const zoom = clamp(v.zoom * k, ZOOM_MIN, ZOOM_MAX);
  const r = zoom / v.zoom;
  return { zoom, x: px - (px - v.x) * r, y: py - (py - v.y) * r };
}

// `width`, `height`: output px
// `raster`: the frame holds the file's pixels
// `start`, `children`: the bar's left and right ends
export function Preview({
  width,
  height,
  raster,
  start,
  frame,
  children,
}: {
  width: number;
  height: number;
  raster?: boolean;
  start: ComponentChildren;
  frame: ComponentChildren;
  children: ComponentChildren;
}) {
  const stageRef = useRef<HTMLDivElement>(null);
  const areaRef = useRef<HTMLDivElement>(null);
  // stage px, clear of the controls over it
  const [area, setArea] = useState({ x: 0, y: 0, w: 0, h: 0 });
  const [view, setView] = useState(FIT);

  useGestures(stageRef, {
    pan: (dx, dy) => setView((v) => ({ ...v, x: v.x + dx, y: v.y + dy })),
    zoomAt: (clientX, clientY, factor) => {
      const r = areaRef.current!.getBoundingClientRect();
      const px = clientX - r.left - r.width / 2;
      const py = clientY - r.top - r.height / 2;
      setView((v) => zoomAbout(v, factor, px, py));
    },
  });

  useEffect(() => {
    const element = areaRef.current!;
    const observer = new ResizeObserver(() =>
      setArea({
        x: element.offsetLeft,
        y: element.offsetTop,
        w: element.offsetWidth,
        h: element.offsetHeight,
      }),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // 1 px on each side for the outline
  const fit = Math.min((area.w - 2) / width, (area.h - 2) / height);
  const scale = Math.max(0, fit) * view.zoom;
  const w = width * scale;
  const h = height * scale;
  // square pixels once each covers 2 device px
  const pixelated = raster && scale * devicePixelRatio >= 2;
  return (
    <>
      <div class="preview-bar">
        {start}
        <div class="end">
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
      </div>
      <div class="export-stage" ref={stageRef} onDblClick={() => setView(FIT)}>
        <div class="fit-area" ref={areaRef} />
        <div
          class="export-frame"
          style={{
            width: `${w}px`,
            height: `${h}px`,
            left: `${area.x + area.w / 2 + view.x - w / 2}px`,
            top: `${area.y + area.h / 2 + view.y - h / 2}px`,
            imageRendering: pixelated ? "pixelated" : undefined,
          }}
        >
          {frame}
        </div>
      </div>
    </>
  );
}

// shadow root keeps SVG styles out of the page
export function SvgFrame({
  exported,
  dark,
  elapsed,
}: {
  exported: Exported;
  dark: boolean;
  elapsed: Signal<number>;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const animations = useRef<Animation[]>([]);

  // stop just before the end, where a loop wraps
  function seek(t: number) {
    const at = Math.min(t, exported.duration - 0.01);
    for (const a of animations.current) a.currentTime = at;
    svgRef.current?.setCurrentTime(at / 1000);
  }

  // before paint, so a view transition captures the new SVG
  useLayoutEffect(() => {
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

  return <div ref={hostRef} />;
}

// the file's pixels
export function CanvasFrame({ frames, elapsed }: { frames: Frames; elapsed: Signal<number> }) {
  const ref = useRef<HTMLCanvasElement>(null);
  // redraws what changed since the last frame drawn
  const updater = useRef<{ frames: Frames; update: (ms: number) => unknown } | null>(null);
  const draw = (ms: number) => {
    if (updater.current?.frames !== frames) {
      updater.current = { frames, update: frames.updater(ref.current!.getContext("2d")!) };
    }
    updater.current.update(ms);
  };
  useLayoutEffect(() => draw(elapsed.peek()), [frames]);
  useSignalEffect(() => draw(elapsed.value));
  return <canvas ref={ref} width={frames.width} height={frames.height} />;
}

// plays along with the playhead, and seeks to it
// when paused or out of step
export function VideoFrame({ file, clock, loop }: { file: Blob; clock: Playhead; loop: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  const url = useMemo(() => URL.createObjectURL(file), [file]);
  useEffect(() => () => URL.revokeObjectURL(url), [url]);
  const { elapsed, isPlaying } = clock;

  useEffect(() => {
    const video = ref.current!;
    // a pause before it starts rejects
    if (isPlaying) video.play().catch(() => {});
    else video.pause();
  }, [isPlaying, url]);

  useSignalEffect(() => {
    const s = elapsed.value / 1000;
    const video = ref.current!;
    if (video.paused || Math.abs(video.currentTime - s) > 0.1) video.currentTime = s;
  });

  return <video ref={ref} src={url} muted playsInline loop={loop} />;
}

const TOKEN = /(<\/?\w+|\/?>)|([\w:-]+)="([^"]*)"|([\w-]+)(?=: )/g;

export function highlight(code: string): (string | JSX.Element)[] {
  const out: (string | JSX.Element)[] = [];
  let last = 0;
  for (const m of code.matchAll(TOKEN)) {
    out.push(code.slice(last, m.index));
    const k = m.index;
    if (m[1] != null) {
      out.push(
        <span key={k} class="tag">
          {m[1]}
        </span>,
      );
    } else if (m[2] != null) {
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
