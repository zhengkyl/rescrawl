import { type CubicNode, type Outline, outlineInk } from "rescrawl";
import { along } from "./arcKeys";
import { type Box, inkBox, union } from "./bounds";
import { type Displacement, MIN_SHIFT_PX, octavesAt, SEED } from "./components/textures";
import { cutAt, replayOf } from "./cut";
import {
  cycleKeys,
  type ExportOptions,
  inkBounds,
  placement,
  type Timeline,
  timeline,
  timing,
} from "./exportSvg";
import { lineOf, outlineOf } from "./ink";
import { clamp } from "./math";
import { fractalNoise } from "./noise";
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
  | "texture"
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
// pen, with the widths up to there. Its outline is
// clipped to the final one, so the ink stays inside
// where it ends up. A pool grows while the pen rests.
// The reset retracts the curve with its pools full.
export function exportFrames(strokes: Stroke[], o: FrameOptions): Frames {
  const { scale, dx, dy } = placement(inkBounds(strokes), o);
  // exact timing, the tolerance is for file size
  const t = timing(strokes, { ...o, timingTolerance: 0 });
  const animated = o.play !== "none";
  const { width, height } = o;
  const transform = [scale, 0, 0, scale, dx, dy] as const;
  // as long as the SVG's, 0.01 output px
  const dot = 0.01 / scale;

  const outlines = strokes.map((s) => outlineOf(s));
  const finished = strokes.map((s, i) => {
    const outline = outlines[i];
    return outline == null ? linePath(lineOf(s).nodes, dot) : outlinePath(outline);
  });
  // by stroke size, null for plain ink
  const shiftFor = (size: number) =>
    o.texture && makeShift(o.texture, size, transform, width, height);
  // output px a stroke's ink can reach at any time,
  // moved by its texture, out a px for antialiasing;
  // null off the frame
  const reach = strokes.map((s, i) => {
    const b = inkBox(lineOf(s), outlines[i], s.size);
    const out = 1 + (shiftFor(s.size)?.pad ?? 0);
    const box = {
      x0: Math.max(0, Math.floor(b.x0 * scale + dx) - out),
      y0: Math.max(0, Math.floor(b.y0 * scale + dy) - out),
      x1: Math.min(width, Math.ceil(b.x1 * scale + dx) + out),
      y1: Math.min(height, Math.ceil(b.y1 * scale + dy) + out),
    };
    return box.x0 < box.x1 && box.y0 < box.y1 ? box : null;
  });
  // the first stroke of each stroke's group: a run of
  // one size that moves as one, as it shares a filter
  // on the canvas, or a stroke with plain ink alone
  const groups: number[] = [];
  strokes.forEach((s, i) => {
    const run = i > 0 && s.size === strokes[i - 1].size && shiftFor(s.size) != null;
    groups.push(run ? groups[i - 1] : i);
  });
  const keys = strokes.map((_, i) => cycleKeys(t, i));
  const replays = strokes.map((s) => replayOf(lineOf(s).nodes, s.widths));
  const begins = strokes.map(strokeStart);
  // a rest changes a stroke where its ink pools
  const pools = strokes.map((s) => s.widths?.some((p) => p.grow != null) ?? false);
  // the fraction of stroke `i`'s time at `time`
  const fraction = (i: number, time: number) => clamp((time - begins[i]) / t.durations[i], 0, 1);

  // `f`: fraction of stroke `i`'s time drawn
  function paint(ctx: Context, i: number, f: number) {
    if (f <= 0) return;
    const stroke = strokes[i];
    const color = o.colors[stroke.color] ?? stroke.color;
    const cut = () => cutAt(replays[i], begins[i] + f * t.durations[i]);
    if (stroke.widths == null) {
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
    const { nodes, widths } = cut();
    const { tolerance } = lineOf(stroke);
    ctx.fill(outlinePath(outlineInk({ nodes, widths: widths!, tolerance }, stroke.size)));
    ctx.restore();
  }

  function progress(ms: number) {
    if (!animated) return strokes.map(() => 1);
    const now = t.playTime > 0 ? clamp(ms / t.playTime, 0, 1) * t.cycle : t.cycle;
    return strokes.map((_, i) => {
      const { arcs, times } = replays[i];
      if (now <= t.drawn) {
        const f = clamp((now - t.starts[i]) / t.durations[i], 0, 1);
        if (pools[i] || f <= 0 || f >= 1) return f;
        // the end of a rest, so the frames during it match
        const arc = along(times, "t", begins[i] + f * t.durations[i]);
        return fraction(i, along(times, "s", arc));
      }
      // the reset's place along the stroke, as a time
      const s = along(keys[i], "t", now);
      const total = arcs[arcs.length - 1];
      if (s <= 0 || s >= 1 || total === 0) return s;
      return fraction(i, along(times, "s", s * total));
    });
  }

  // the same for every frame
  let ghost: OffscreenCanvas | null = null;

  const full = { x0: 0, y0: 0, x1: width, y1: height };
  const cpu = () =>
    new OffscreenCanvas(width, height).getContext("2d", { willReadFrequently: true })!;
  // a stroke painted plain, and its ink once moved
  let painted: OffscreenCanvasRenderingContext2D | null = null;
  let moved: OffscreenCanvasRenderingContext2D | null = null;
  // `box` of `from` onto `to`, in place of what was there
  const copy = (from: OffscreenCanvasRenderingContext2D, to: Context, box: Box) => {
    const { x0, y0, x1, y1 } = box;
    to.setTransform(1, 0, 0, 1, 0, 0);
    to.clearRect(x0, y0, x1 - x0, y1 - y0);
    to.drawImage(from.canvas, x0, y0, x1 - x0, y1 - y0, x0, y0, x1 - x0, y1 - y0);
  };

  // the strokes in `group`, each drawn to its fraction
  // in `fs`, over `ctx` in `box`, then moved by their
  // texture; they're painted whole, as in a whole frame
  function drawGroup(ctx: Context, fs: number[], group: number[], box: Box) {
    const shift = shiftFor(strokes[group[0]].size);
    if (shift == null) {
      ctx.setTransform(...transform);
      for (const k of group) paint(ctx, k, fs[k]);
      return;
    }
    const near = union(group.map((k) => reach[k]!));
    const x0 = Math.max(box.x0, near.x0);
    const y0 = Math.max(box.y0, near.y0);
    const x1 = Math.min(box.x1, near.x1);
    const y1 = Math.min(box.y1, near.y1);
    if (x0 >= x1 || y0 >= y1) return;
    // the pixels the ink comes from
    const { pad, fromX, fromY, made } = shift;
    const sx0 = Math.max(0, x0 - pad);
    const sy0 = Math.max(0, y0 - pad);
    const sx1 = Math.min(width, x1 + pad);
    const sy1 = Math.min(height, y1 + pad);
    painted ??= cpu();
    painted.setTransform(1, 0, 0, 1, 0, 0);
    painted.clearRect(sx0, sy0, sx1 - sx0, sy1 - sy0);
    painted.setTransform(...transform);
    for (const k of group) paint(painted, k, fs[k]);
    const sw = sx1 - sx0;
    const from = new Uint32Array(painted.getImageData(sx0, sy0, sw, sy1 - sy0).data.buffer);
    const w = x1 - x0;
    const image = new ImageData(w, y1 - y0);
    const to = new Uint32Array(image.data.buffer);
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const p = y * width + x;
        if (made[p] === 0) shift.make(p);
        const fx = x + fromX[p];
        const fy = y + fromY[p];
        if (fx < sx0 || fx >= sx1 || fy < sy0 || fy >= sy1) continue;
        to[(y - y0) * w + x - x0] = from[(fy - sy0) * sw + fx - sx0];
      }
    }
    moved ??= cpu();
    moved.putImageData(image, x0, y0);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(moved.canvas, x0, y0, w, y1 - y0, x0, y0, w, y1 - y0);
  }

  // the strokes of group `g` that show in `box`
  const shown = (g: number, fs: number[], box: Box) => {
    const group: number[] = [];
    for (let k = g; k < strokes.length && groups[k] === g; k++) {
      if (fs[k] > 0 && meets(reach[k], box)) group.push(k);
    }
    return group;
  };

  // the strokes that reach `box`, each drawn to its
  // fraction in `fs`, group by group
  function drawStrokes(ctx: Context, fs: number[], box: Box) {
    for (let g = 0; g < strokes.length; g++) {
      if (groups[g] !== g) continue;
      const group = shown(g, fs, box);
      if (group.length > 0) drawGroup(ctx, fs, group, box);
    }
  }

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
        drawStrokes(
          ink.getContext("2d")!,
          strokes.map(() => 1),
          full,
        );
        ghost = new OffscreenCanvas(width, height);
        const faded = ghost.getContext("2d")!;
        faded.globalAlpha = o.ghost;
        faded.drawImage(ink, 0, 0);
      }
      ctx.drawImage(ghost, x0, y0, x1 - x0, y1 - y0, x0, y0, x1 - x0, y1 - y0);
    }
    drawStrokes(ctx, fs, box);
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
      const layer = cpu();
      // the frame in `box` without the group that changes,
      // while that group is the one that changes and no
      // later stroke draws there
      let under: OffscreenCanvasRenderingContext2D | null = null;
      let without: { g: number; box: Box } | null = null;
      let drawn: number[] | null = null;
      return (ms) => {
        const fs = progress(ms);
        const before = drawn;
        drawn = fs;
        if (before == null) {
          render(layer, fs, full);
          copy(layer, ctx, full);
          return full;
        }
        const changed = fs.flatMap((f, i) => (f !== before[i] && reach[i] != null ? [i] : []));
        if (changed.length === 0) return null;
        const box = union(changed.map((k) => reach[k]!));
        const g = groups[changed[0]];
        const above = (f: number, k: number) => groups[k] > g && f > 0 && meets(reach[k], box);
        if (changed.some((k) => groups[k] !== g) || fs.some(above)) {
          without = null;
          render(layer, fs, box);
          copy(layer, ctx, box);
          return box;
        }
        const same = (a: Box, b: Box) =>
          a.x0 === b.x0 && a.y0 === b.y0 && a.x1 === b.x1 && a.y1 === b.y1;
        if (without == null || without.g !== g || !same(without.box, box)) {
          under ??= cpu();
          render(
            under,
            fs.map((f, k) => (groups[k] === g ? 0 : f)),
            box,
          );
          without = { g, box };
        }
        copy(under!, layer, box);
        const group = shown(g, fs, box);
        if (group.length > 0) drawGroup(layer, fs, group, box);
        copy(layer, ctx, box);
        return box;
      };
    },
  };
}

// whether boxes `a` and `b` share a pixel
const meets = (a: Box | null, b: Box) =>
  a != null && a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;

// where each output px takes its ink from, as offsets
// made when a pixel first needs them
// `pad`: output px, the farthest offset
type Shift = {
  pad: number;
  fromX: Int16Array;
  fromY: Int16Array;
  made: Uint8Array;
  make: (p: number) => void;
};

// the last shifts made, by texture, stroke size and
// placement, so frames for new timing reuse the noise
const recentShifts = new Map<string, Shift | null>();

// the texture's noise for strokes of `size`, as the
// canvas's filter draws it with `transform`; null
// where the shift is too small to show
function makeShift(
  texture: Displacement,
  size: number,
  transform: readonly number[],
  width: number,
  height: number,
): Shift | null {
  const key = JSON.stringify([texture, size, transform, width, height]);
  const recent = recentShifts.get(key);
  if (recent !== undefined) return recent;
  if (recentShifts.size >= 8) recentShifts.delete(recentShifts.keys().next().value!);
  const [scale, , , , dx, dy] = transform;
  const most = texture.shift * size * scale;
  if (most < MIN_SHIFT_PX) {
    recentShifts.set(key, null);
    return null;
  }
  const noiseSize = texture.size * size;
  const noise = fractalNoise(SEED, octavesAt(noiseSize, texture.octaves, scale));
  const x = "RGBA".indexOf(texture.x);
  const y = "RGBA".indexOf(texture.y);
  const fromX = new Int16Array(width * height);
  const fromY = new Int16Array(width * height);
  const made = new Uint8Array(width * height);
  const shift: Shift = {
    pad: Math.ceil(most),
    fromX,
    fromY,
    made,
    make(p) {
      const px = p % width;
      const py = (p - px) / width;
      // at the pixel's center plus half a user unit,
      // where Chrome samples the noise
      const u = ((px + 0.5 - dx) / scale + 0.5) / noiseSize;
      const v = ((py + 0.5 - dy) / scale + 0.5) / noiseSize;
      fromX[p] = Math.round(2 * most * (noise(x, u, v) - 0.5));
      fromY[p] = Math.round(2 * most * (noise(y, u, v) - 0.5));
      made[p] = 1;
    },
  };
  recentShifts.set(key, shift);
  return shift;
}

// the first frame, the finished drawing when still
export function encodePng(frames: Frames): Promise<Blob> {
  const canvas = new OffscreenCanvas(frames.width, frames.height);
  frames.draw(canvas.getContext("2d")!, 0);
  return canvas.convertToBlob({ type: "image/png" });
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
