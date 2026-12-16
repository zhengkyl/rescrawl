import { type CubicNode, type Outline, outlineInk } from "rescrawl";
import { along } from "./arcKeys";
import { boiled, DRAWINGS } from "./boil";
import { type Box, union } from "./box";
import { cutAt, cutFrom, replayOf } from "./cut";
import {
  cycleKeys,
  type ExportOptions,
  type Placement,
  placement,
  type Timeline,
  timeline,
  timing,
} from "./exportPlan";
import { boxOf, lineOf, outlineOf } from "./ink";
import { clamp } from "./math";
import { fractalNoise } from "./noise";
import { type Stroke, strokeStart } from "./stroke";
import { type InkRun, inkRuns, type Noise, noiseOf, SEED, SHIFT_X, SHIFT_Y } from "./texture";

type FrameOptions = Omit<
  ExportOptions,
  "timingTolerance" | "method" | "respectReducedMotion" | "dark" | "precision"
>;

type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

// `duration`, `timeline`: as in Exported
// `draw`: the frame `ms` into a cycle,
// the finished drawing when still
// `progress`: the fraction of each stroke's time drawn
// at `ms`, past 1 by the fraction of its length erased;
// frames with the same progress look the same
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

export function exportFrames(strokes: Stroke[], o: FrameOptions): Frames {
  if (o.play === "boil") return boilFrames(strokes, o);
  return drawingFrames(strokes, o, placement(strokes, o), SEED);
}

// each of its drawings is a still, drawn once
function boilFrames(strokes: Stroke[], o: FrameOptions): Frames {
  const drawings = boiled(strokes, o.boilAmount);
  const fit = placement(drawings.flat(), o);
  const stills = drawings.map((d, k) => drawingFrames(d, { ...o, play: "none" }, fit, SEED + k));
  const images: OffscreenCanvas[] = [];
  const imageOf = (k: number) => {
    if (images[k] == null) {
      images[k] = new OffscreenCanvas(o.width, o.height);
      stills[k].draw(images[k].getContext("2d")!, 0);
    }
    return images[k];
  };
  const step = 1000 / o.boilSpeed;
  const cycles = Math.max(1, Math.round(o.boilLength / (DRAWINGS * step)));
  // a frame's time can round to just before its turn
  const turnAt = (ms: number) => Math.floor(ms / step + 1e-6) % DRAWINGS;
  const draw = (ctx: Context, k: number) => {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, o.width, o.height);
    ctx.drawImage(imageOf(k), 0, 0);
  };
  return {
    ...stills[0],
    duration: cycles * DRAWINGS * step,
    draw: (ctx, ms) => draw(ctx, turnAt(ms)),
    updater(ctx) {
      let drawn: number | null = null;
      return (ms) => {
        const k = turnAt(ms);
        if (k === drawn) return null;
        drawn = k;
        draw(ctx, k);
        return { x0: 0, y0: 0, x1: o.width, y1: o.height };
      };
    },
  };
}

// A stroke in progress is the final curve cut at the
// pen, with the widths up to there. Its outline is
// clipped to the final one, so the ink stays inside
// where it ends up. A pool grows while the pen rests.
// The reset cuts the curve with its pools full.
// `seed`: of its textures' noise
function drawingFrames(
  strokes: Stroke[],
  o: FrameOptions,
  { scale, dx, dy }: Placement,
  seed: number,
): Frames {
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
  // output px a stroke's ink can reach at any time,
  // moved by its texture, out a px for antialiasing;
  // null off the frame
  const reach = strokes.map((s) => {
    const b = boxOf(s);
    const out = 1 + padOf(noiseOf(s, scale), scale);
    const box = {
      x0: Math.max(0, Math.floor(b.x0 * scale + dx) - out),
      y0: Math.max(0, Math.floor(b.y0 * scale + dy) - out),
      x1: Math.min(width, Math.ceil(b.x1 * scale + dx) + out),
      y1: Math.min(height, Math.ceil(b.y1 * scale + dy) + out),
    };
    return box.x0 < box.x1 && box.y0 < box.y1 ? box : null;
  });
  const runs = inkRuns(strokes, scale);
  const keys = strokes.map((_, i) => cycleKeys(t, i));
  const replays = strokes.map((s) => replayOf(lineOf(s).nodes, s.widths));
  const lengths = replays.map(({ arcs }) => arcs[arcs.length - 1]);
  const begins = strokes.map(strokeStart);
  // a rest changes a stroke where its ink pools
  const pools = strokes.map((s) => s.widths?.some((p) => p.grow != null) ?? false);
  // the fraction of stroke `i`'s time at `time`
  const fraction = (i: number, time: number) => clamp((time - begins[i]) / t.durations[i], 0, 1);

  // `f`: of stroke `i`, from `progress`
  function paint(ctx: Context, i: number, f: number) {
    const stroke = strokes[i];
    const color = o.colors[stroke.color] ?? stroke.color;
    const cut = () =>
      f < 1
        ? cutAt(replays[i], begins[i] + f * t.durations[i])
        : cutFrom(replays[i], (f - 1) * lengths[i]);
    if (stroke.widths == null) {
      ctx.strokeStyle = color;
      ctx.lineWidth = stroke.size;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.stroke(f === 1 ? finished[i] : linePath(cut().nodes, dot));
      return;
    }
    ctx.fillStyle = color;
    if (f === 1) {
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
      const { times } = replays[i];
      if (now <= t.drawn) {
        const f = clamp((now - t.starts[i]) / t.durations[i], 0, 1);
        if (pools[i] || f <= 0 || f >= 1) return f;
        // the end of a rest, so the frames during it match
        const arc = along(times, "t", begins[i] + f * t.durations[i]);
        return fraction(i, along(times, "s", arc));
      }
      const s = along(keys[i], "t", now);
      // a dot goes all at once
      if (lengths[i] === 0) return s > 1 ? 2 : s;
      if (s <= 0 || s >= 1) return s;
      // the rewind's place along the stroke, as a time
      return fraction(i, along(times, "s", s * lengths[i]));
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

  // the strokes of a run that show in `box`, each drawn
  // to its fraction in `fs`, over `ctx`, then moved by
  // their noise; they're painted whole, as in a whole
  // frame
  function drawRun(ctx: Context, fs: number[], { noise, members }: InkRun, box: Box) {
    const group = members.filter((k) => shows(fs[k]) && meets(reach[k], box));
    if (group.length === 0) return;
    if (noise == null) {
      ctx.setTransform(...transform);
      for (const k of group) paint(ctx, k, fs[k]);
      return;
    }
    const shift = makeShift(noise, seed, transform, width, height);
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

  const drawStrokes = (ctx: Context, fs: number[], box: Box) => {
    for (const run of runs) drawRun(ctx, fs, run, box);
  };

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
      // the frame in `box` without the run that changes,
      // while that run is the one that changes and no
      // later stroke draws there
      let under: OffscreenCanvasRenderingContext2D | null = null;
      let without: { run: InkRun; box: Box } | null = null;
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
        const run = runs.find((r) => r.members.includes(changed[0]))!;
        const first = run.members[0];
        const last = run.members[run.members.length - 1];
        const above = (f: number, k: number) => k > last && shows(f) && meets(reach[k], box);
        if (changed[changed.length - 1] > last || fs.some(above)) {
          without = null;
          render(layer, fs, box);
          copy(layer, ctx, box);
          return box;
        }
        const same = (a: Box, b: Box) =>
          a.x0 === b.x0 && a.y0 === b.y0 && a.x1 === b.x1 && a.y1 === b.y1;
        if (without == null || without.run !== run || !same(without.box, box)) {
          under ??= cpu();
          render(
            under,
            fs.map((f, k) => (k >= first && k <= last ? 0 : f)),
            box,
          );
          without = { run, box };
        }
        copy(under!, layer, box);
        drawRun(layer, fs, run, box);
        copy(layer, ctx, box);
        return box;
      };
    },
  };
}

// `f`: from `progress`, 2 once erased
const shows = (f: number) => f > 0 && f < 2;

// whether boxes `a` and `b` share a pixel
const meets = (a: Box | null, b: Box) =>
  a != null && a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;

// output px the noise moves ink by, at the most
const padOf = (noise: Noise | null, scale: number) =>
  noise == null ? 0 : Math.ceil(noise.shift * scale);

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

// the last shifts made, by noise and placement, so frames
// for new timing reuse them
const recentShifts = new Map<string, Shift>();

// as the canvas's filter moves ink, with `transform`
function makeShift(
  noise: Noise,
  seed: number,
  transform: readonly number[],
  width: number,
  height: number,
): Shift {
  const key = JSON.stringify([noise, seed, transform, width, height]);
  const recent = recentShifts.get(key);
  if (recent !== undefined) return recent;
  if (recentShifts.size >= 8) recentShifts.delete(recentShifts.keys().next().value!);
  const [scale, , , , dx, dy] = transform;
  const most = noise.shift * scale;
  const noiseAt = fractalNoise(seed, noise.octaves);
  const x = "RGBA".indexOf(SHIFT_X);
  const y = "RGBA".indexOf(SHIFT_Y);
  const fromX = new Int16Array(width * height);
  const fromY = new Int16Array(width * height);
  const made = new Uint8Array(width * height);
  const shift: Shift = {
    pad: padOf(noise, scale),
    fromX,
    fromY,
    made,
    make(p) {
      const px = p % width;
      const py = (p - px) / width;
      // at the pixel's center plus half a user unit,
      // where Chrome samples the noise
      const u = ((px + 0.5 - dx) / scale + 0.5) / noise.size;
      const v = ((py + 0.5 - dy) / scale + 0.5) / noise.size;
      fromX[p] = Math.round(2 * most * (noiseAt(x, u, v) - 0.5));
      fromY[p] = Math.round(2 * most * (noiseAt(y, u, v) - 0.5));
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
