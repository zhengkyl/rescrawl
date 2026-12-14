import type { CubicNode, Curve, Outline } from "rescrawl";
import { type ArcKey, arcKeys, cubicLength, nodeArcs } from "./arcKeys";
import {
  cycleKeys,
  type ExportOptions,
  inkBounds,
  placement,
  type Timeline,
  timeline,
  timing,
} from "./exportSvg";
import { type OutlineKnobs, outlinerFor } from "./ink";
import { clamp } from "./math";
import type { Stroke } from "./stroke";

export type FrameOptions = Pick<
  ExportOptions,
  | "maxPause"
  | "width"
  | "height"
  | "margin"
  | "play"
  | "delay"
  | "speed"
  | "hold"
  | "reset"
  | "ghost"
  | "background"
  | "colors"
>;

type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

// `duration`, `timeline`: as in Exported
// `draw`: the frame `ms` into a cycle,
// the finished drawing when still
// `progress`: the fraction drawn of each stroke at
// `ms`; frames with the same progress look the same
export type Frames = {
  width: number;
  height: number;
  duration: number;
  timeline: Timeline | null;
  draw: (ctx: Context, ms: number) => void;
  progress: (ms: number) => number[];
};

// A stroke in progress is the final curve cut at the
// pen, with the samples taken by then. Its outline is
// clipped to the final one, so the ink stays inside
// where it ends up.
export function exportFrames(
  strokes: Stroke[],
  curves: Curve[],
  outlineOptions: OutlineKnobs,
  o: FrameOptions,
): Frames {
  const { scale, dx, dy } = placement(inkBounds(strokes, curves, outlineOptions), o);
  // exact timing, the tolerance is for file size
  const t = timing(strokes, curves, { ...o, timingTolerance: 0 });
  const animated = o.play !== "none";
  const { width, height } = o;
  const transform = [scale, 0, 0, scale, dx, dy] as const;
  // as long as the SVG's, 0.01 output px
  const dot = 0.01 / scale;

  const outliners = strokes.map((s) => outlinerFor(s, outlineOptions));
  const finished = curves.map((c, i) => {
    const outliner = outliners[i];
    return outliner == null ? linePath(c.nodes, dot) : outlinePath(outliner(c));
  });
  const keys = curves.map((_, i) => cycleKeys(t, i));
  const arcs = curves.map((c) => nodeArcs(c.nodes));
  const times = curves.map((c) => arcKeys(c.nodes));

  // `f`: fraction of stroke `i` drawn
  function paint(ctx: Context, i: number, f: number) {
    if (f <= 0) return;
    const stroke = strokes[i];
    const color = o.colors[stroke.color] ?? stroke.color;
    const outliner = outliners[i];
    const cut = () => cutCurve(curves[i], arcs[i], times[i], f);
    if (outliner == null) {
      ctx.strokeStyle = color;
      ctx.lineWidth = stroke.size;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.stroke(f >= 1 ? finished[i] : linePath(cut().nodes, dot));
      return;
    }
    ctx.fillStyle = color;
    if (f >= 1) {
      ctx.fill(finished[i]);
      return;
    }
    ctx.save();
    ctx.clip(finished[i]);
    ctx.fill(outlinePath(outliner(cut())));
    ctx.restore();
  }

  function progress(ms: number) {
    if (!animated) return curves.map(() => 1);
    const now = t.playTime > 0 ? clamp(ms / t.playTime, 0, 1) * t.cycle : t.cycle;
    return keys.map((k) => along(k, "t", now));
  }

  // the same for every frame
  let ghost: OffscreenCanvas | null = null;

  return {
    width,
    height,
    duration: animated ? t.playTime : 0,
    timeline: animated ? timeline(t, o.speed) : null,
    progress,
    draw(ctx, ms) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, width, height);
      if (o.background != null) {
        ctx.fillStyle = o.background;
        ctx.fillRect(0, 0, width, height);
      }
      if (animated && o.ghost > 0) {
        if (ghost == null) {
          ghost = new OffscreenCanvas(width, height);
          const g = ghost.getContext("2d")!;
          g.setTransform(...transform);
          curves.forEach((_, i) => paint(g, i, 1));
        }
        // one layer, so overlaps don't darken
        ctx.globalAlpha = o.ghost;
        ctx.drawImage(ghost, 0, 0);
        ctx.globalAlpha = 1;
      }
      const fs = progress(ms);
      ctx.setTransform(...transform);
      curves.forEach((_, i) => paint(ctx, i, fs[i]));
    },
  };
}

// the first frame, the finished drawing when still
export function encodePng(frames: Frames): Promise<Blob> {
  const canvas = new OffscreenCanvas(frames.width, frames.height);
  frames.draw(canvas.getContext("2d")!, 0);
  return canvas.convertToBlob({ type: "image/png" });
}

// `keys` in order of `by`, the other value at `at`
// where `by` repeats, the last key's
function along(keys: ArcKey[], by: "t" | "s", at: number): number {
  const other = by === "t" ? "s" : "t";
  let j = 0;
  while (j + 1 < keys.length && keys[j + 1][by] <= at) j++;
  const a = keys[j];
  const b = keys[j + 1];
  if (b == null || b[by] === a[by]) return a[other];
  return a[other] + ((at - a[by]) / (b[by] - a[by])) * (b[other] - a[other]);
}

type P = [number, number];

const lerp = (a: P, b: P, u: number): P => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];

// the part of the segment before `u`
function before(a: CubicNode, b: CubicNode, u: number): [P, P, P, P] {
  const p0: P = [a.x, a.y];
  const p1: P = [a.c1x, a.c1y];
  const p2: P = [a.c2x, a.c2y];
  const p3: P = [b.x, b.y];
  const p01 = lerp(p0, p1, u);
  const p12 = lerp(p1, p2, u);
  const p012 = lerp(p01, p12, u);
  const p0123 = lerp(p012, lerp(p12, lerp(p2, p3, u), u), u);
  return [p0, p01, p012, p0123];
}

// the curve as far as the pen got by fraction `f`
// of its length, with the samples taken by then
// `arcs`: from nodeArcs, `times`: from arcKeys
function cutCurve(curve: Curve, arcs: number[], times: ArcKey[], f: number): Curve {
  const ns = curve.nodes;
  const total = arcs[arcs.length - 1];
  // a dot has no length
  if (ns.length < 2 || total === 0) return curve;
  const s = f * total;
  const time = along(times, "s", s);
  const taken = curve.samples.filter((sample) => sample.t <= time);
  const samples = taken.length > 0 ? taken : curve.samples.slice(0, 1);
  let k = 0;
  while (k + 2 < ns.length && arcs[k + 1] <= s) k++;
  const within = s - arcs[k];
  // on a node, an empty segment would have no tangent
  if (within <= 0) return { ...curve, samples, nodes: ns.slice(0, k + 1) };
  const a = ns[k];
  const b = ns[k + 1];
  let lo = 0;
  let hi = 1;
  for (let j = 0; j < 16; j++) {
    const u = (lo + hi) / 2;
    if (cubicLength(...before(a, b, u)) < within) lo = u;
    else hi = u;
  }
  const [, c1, c2, [x, y]] = before(a, b, (lo + hi) / 2);
  const head = { ...a, c1x: c1[0], c1y: c1[1], c2x: c2[0], c2y: c2[1] };
  const tip = { x, y, tStart: time, tEnd: time, corner: false, c1x: x, c1y: y, c2x: x, c2y: y };
  return { ...curve, samples, nodes: [...ns.slice(0, k), head, tip] };
}

// to stroke with round caps and joins
// `dot`: the length of a dot's line, for its caps
function linePath(ns: CubicNode[], dot: number): Path2D {
  const path = new Path2D();
  path.moveTo(ns[0].x, ns[0].y);
  if (ns.length === 1) path.lineTo(ns[0].x + dot, ns[0].y);
  for (let j = 1; j < ns.length; j++) {
    const a = ns[j - 1];
    const b = ns[j];
    path.bezierCurveTo(a.c1x, a.c1y, a.c2x, a.c2y, b.x, b.y);
  }
  return path;
}

// to fill nonzero
function outlinePath(outline: Outline): Path2D {
  const path = new Path2D();
  for (const { nodes: cs } of outline.shapes) {
    if (cs.length < 2) continue;
    path.moveTo(cs[0].x, cs[0].y);
    cs.forEach((a, i) => {
      const b = cs[(i + 1) % cs.length];
      path.bezierCurveTo(a.c1x, a.c1y, a.c2x, a.c2y, b.x, b.y);
    });
    path.closePath();
  }
  return path;
}
