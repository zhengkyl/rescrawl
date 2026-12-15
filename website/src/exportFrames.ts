import type { CubicNode, Curve, Outline } from "rescrawl";
import { type ArcKey, arcKeys, cubicLength, nodeArcs } from "./arcKeys";
import { type Box, inkBox, union } from "./bounds";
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
import { type Stroke, strokeStart } from "./stroke";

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
// `progress`: the fraction of each stroke's time drawn
// at `ms`; frames with the same progress look the same
// `updater`: draws frames on `ctx` in any order, each
// over the one before: it redraws the strokes that
// changed and returns the box redrawn, output px, null
// for none; the first draws the whole frame
export type Frames = {
  width: number;
  height: number;
  duration: number;
  timeline: Timeline | null;
  draw: (ctx: Context, ms: number) => void;
  progress: (ms: number) => number[];
  updater: (ctx: Context) => (ms: number) => Box | null;
};

// A stroke in progress is the final curve cut at the
// pen, with the samples taken by then. Its outline is
// clipped to the final one, so the ink stays inside
// where it ends up. A pool grows while the pen rests.
// The reset retracts the curve with its pools full.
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
  const outlines = curves.map((c, i) => outliners[i]?.(c));
  const finished = curves.map((c, i) => {
    const outline = outlines[i];
    return outline == null ? linePath(c.nodes, dot) : outlinePath(outline);
  });
  // output px that hold a stroke's ink at any time,
  // out a px for antialiasing; null off the frame
  const boxes = curves.map((c, i) => {
    const b = inkBox(c, outlines[i], strokes[i].size);
    const box = {
      x0: Math.max(0, Math.floor(b.x0 * scale + dx) - 1),
      y0: Math.max(0, Math.floor(b.y0 * scale + dy) - 1),
      x1: Math.min(width, Math.ceil(b.x1 * scale + dx) + 1),
      y1: Math.min(height, Math.ceil(b.y1 * scale + dy) + 1),
    };
    return box.x0 < box.x1 && box.y0 < box.y1 ? box : null;
  });
  const keys = curves.map((_, i) => cycleKeys(t, i));
  const arcs = curves.map((c) => nodeArcs(c.nodes));
  const times = curves.map((c) => arcKeys(c.nodes));
  const begins = strokes.map(strokeStart);
  // a rest changes a stroke where its ink pools
  const pools = outliners.map((outliner) => outliner != null && outlineOptions.pooling > 0);
  // the fraction of stroke `i`'s time at `time`
  const fraction = (i: number, time: number) => clamp((time - begins[i]) / t.durations[i], 0, 1);

  // `f`: fraction of stroke `i`'s time drawn
  function paint(ctx: Context, i: number, f: number) {
    if (f <= 0) return;
    const stroke = strokes[i];
    const color = o.colors[stroke.color] ?? stroke.color;
    const outliner = outliners[i];
    const cut = () => cutCurve(curves[i], arcs[i], times[i], begins[i] + f * t.durations[i]);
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
    return curves.map((_, i) => {
      if (now <= t.drawn) {
        const f = clamp((now - t.starts[i]) / t.durations[i], 0, 1);
        if (pools[i] || f <= 0 || f >= 1) return f;
        // the end of a rest, so the frames during it match
        const arc = along(times[i], "t", begins[i] + f * t.durations[i]);
        return fraction(i, along(times[i], "s", arc));
      }
      // the reset's place along the stroke, as a time
      const s = along(keys[i], "t", now);
      const total = arcs[i][arcs[i].length - 1];
      if (s <= 0 || s >= 1 || total === 0) return s;
      return fraction(i, along(times[i], "s", s * total));
    });
  }

  // the same for every frame
  let ghost: OffscreenCanvas | null = null;

  const full = { x0: 0, y0: 0, x1: width, y1: height };

  // `box` of the frame with each stroke drawn to its
  // fraction in `fs`; strokes that meet it draw whole
  function render(ctx: Context, fs: number[], box: Box) {
    const { x0, y0, x1, y1 } = box;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(x0, y0, x1 - x0, y1 - y0);
    if (o.background != null) {
      ctx.fillStyle = o.background;
      ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    }
    if (animated && o.ghost > 0) {
      // faded as one layer, so overlaps don't darken,
      // and once, so a box of it draws as the whole
      if (ghost == null) {
        const ink = new OffscreenCanvas(width, height);
        const g = ink.getContext("2d")!;
        g.setTransform(...transform);
        curves.forEach((_, i) => paint(g, i, 1));
        ghost = new OffscreenCanvas(width, height);
        const faded = ghost.getContext("2d")!;
        faded.globalAlpha = o.ghost;
        faded.drawImage(ink, 0, 0);
      }
      ctx.drawImage(ghost, x0, y0, x1 - x0, y1 - y0, x0, y0, x1 - x0, y1 - y0);
    }
    ctx.setTransform(...transform);
    curves.forEach((_, i) => {
      const b = boxes[i];
      if (b != null && b.x0 < x1 && b.x1 > x0 && b.y0 < y1 && b.y1 > y0) paint(ctx, i, fs[i]);
    });
  }

  return {
    width,
    height,
    duration: animated ? t.playTime : 0,
    timeline: animated ? timeline(t, o.speed) : null,
    progress,
    draw: (ctx, ms) => render(ctx, progress(ms), full),
    updater(ctx) {
      // boxes are drawn here and copied over: clipping
      // strokes to a box changes their antialiasing.
      // All frames draw here, on the CPU, so they
      // rasterize alike.
      const layer = new OffscreenCanvas(width, height).getContext("2d", {
        willReadFrequently: true,
      })!;
      let drawn: number[] | null = null;
      return (ms) => {
        const fs = progress(ms);
        const before = drawn;
        drawn = fs;
        let box: Box = full;
        if (before != null) {
          const changed: Box[] = [];
          fs.forEach((f, i) => {
            const b = boxes[i];
            if (f !== before[i] && b != null) changed.push(b);
          });
          if (changed.length === 0) return null;
          box = union(changed);
        }
        render(layer, fs, box);
        const { x0, y0, x1, y1 } = box;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(x0, y0, x1 - x0, y1 - y0);
        ctx.drawImage(layer.canvas, x0, y0, x1 - x0, y1 - y0, x0, y0, x1 - x0, y1 - y0);
        return box;
      };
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

// the curve as far as the pen got by `time`, with the
// samples taken by then; the last one's stay ends by
// `time`, so its pool is the size it was then
// `arcs`: from nodeArcs, `times`: from arcKeys
function cutCurve(curve: Curve, arcs: number[], times: ArcKey[], time: number): Curve {
  const ns = curve.nodes;
  const taken = curve.samples.filter((sample) => sample.t <= time);
  const last = taken.pop() ?? curve.samples[0];
  const samples = [...taken, { ...last, stay: clamp(time - last.t, 0, last.stay) }];
  const total = arcs[arcs.length - 1];
  // a dot has no length
  if (ns.length < 2 || total === 0) return { ...curve, samples };
  const s = along(times, "t", time);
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
