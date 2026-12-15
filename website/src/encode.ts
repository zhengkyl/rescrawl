import { type Box, union } from "./bounds";
import type { Frames } from "./exportFrames";
import { clamp } from "./math";

// `frames`: the file's frames, to preview a GIF; a
// video plays the file
export type Encoded = { file: Blob; frames: Frames | null };

// `onProgress`: the fraction of frames done
type Job = {
  frames: Frames;
  fps: number;
  loop: boolean;
  onProgress: (done: number) => void;
  signal: AbortSignal;
};

// frame `k` starts at `at(k)` ms and lasts `length(k)`
// played once, the last frame starts at the end, with
// the finished drawing
// `frameAt`: the frame on show at `ms`
function schedule(frames: Frames, fps: number, loop: boolean) {
  const { duration } = frames;
  const step = 1000 / fps;
  const count = loop ? Math.max(1, Math.round(duration / step)) : Math.ceil(duration / step) + 1;
  const at = (k: number) => Math.min(k * step, duration);
  return {
    count,
    at,
    length: (k: number) => (k + 1 < count ? at(k + 1) - at(k) : step),
    frameAt: (ms: number) =>
      ms >= duration ? count - 1 : clamp(Math.floor(ms / step), 0, count - 1),
  };
}

// lets the page respond between frames; a message
// comes back sooner than a timer, which waits 4 ms
// once timers nest
function pacer() {
  const { port1, port2 } = new MessageChannel();
  let last = performance.now();
  return async () => {
    if (performance.now() - last < 16) return;
    await new Promise((resolve) => {
      port1.onmessage = resolve;
      port2.postMessage(null);
    });
    last = performance.now();
  };
}

export async function encodeGif({ frames, fps, loop, onProgress, signal }: Job): Promise<Encoded> {
  const { GIFEncoder, nearestColorIndex, quantize } = await import("gifenc");
  const { width, height, timeline } = frames;
  const { count, at, length, frameAt } = schedule(frames, fps, loop);
  const ctx = new OffscreenCanvas(width, height).getContext("2d", { willReadFrequently: true })!;
  const image = (ms: number) => {
    frames.draw(ctx, ms);
    return ctx.getImageData(0, 0, width, height);
  };
  // ms when the last stroke is done
  const done = timeline ? timeline.delay + timeline.drawing : 0;
  // from the ghost alone and the finished ink over it
  const ghost = image(0).data;
  const ink = image(done).data;
  const sample = new Uint8Array(ghost.length + ink.length);
  sample.set(ghost);
  sample.set(ink, ghost.length);
  const palette = quantize(sample, 255);
  // the transparent index: a clear pixel, and after
  // the first frame, a pixel the same as before
  const clear = palette.length;
  // index + 1 of each RGB color, 0 until looked up;
  // one table for all frames, so a color keeps its
  // index from frame to frame
  const lookup = new Uint8Array(1 << 24);
  // a pixel is solid or clear, so ink that covers at
  // least half of it is solid
  const indices = (data: Uint8ClampedArray) => {
    const pixels = new Uint32Array(data.buffer);
    const index = new Uint8Array(pixels.length);
    for (let i = 0; i < pixels.length; i++) {
      const p = pixels[i];
      if (p >>> 24 < 128) {
        index[i] = clear;
        continue;
      }
      const rgb = p & 0xffffff;
      if (lookup[rgb] === 0) {
        const color = [rgb & 0xff, (rgb >> 8) & 0xff, rgb >> 16];
        lookup[rgb] = nearestColorIndex(palette, color) + 1;
      }
      index[i] = lookup[rgb] - 1;
    }
    return index;
  };

  const gif = GIFEncoder();
  let written = 0;
  // `box`: where the frame goes, output px
  // `dispose`: 1 keeps the frame under the next one,
  // 2 clears its box first
  type Frame = { index: Uint8Array; box: Box; delay: number; dispose: number };
  const write = ({ index, box, delay, dispose }: Frame) => {
    const start = gif.bytesView().length;
    gif.writeFrame(index, box.x1 - box.x0, box.y1 - box.y0, {
      palette: written++ === 0 ? [...palette, [0, 0, 0]] : undefined,
      delay,
      repeat: loop ? 0 : -1,
      transparent: true,
      transparentIndex: clear,
      dispose,
    });
    if (box.x0 === 0 && box.y0 === 0) return;
    // gifenc puts each frame at 0, 0; its image
    // descriptor follows the 8 byte control extension
    const bytes = gif.bytesView();
    const descriptor = start + 8;
    if (bytes[descriptor] !== 0x2c) throw new Error("Unexpected GIF frame layout.");
    bytes.set([box.x0 & 0xff, box.x0 >> 8, box.y0 & 0xff, box.y0 >> 8], descriptor + 1);
  };
  const full = { x0: 0, y0: 0, x1: width, y1: height };
  // an empty box, and `include` grows a box to hold
  // a pixel
  const empty = () => ({ x0: width, y0: height, x1: 0, y1: 0 });
  const include = (box: Box, x: number, y: number) => {
    box.x0 = Math.min(box.x0, x);
    box.y0 = Math.min(box.y0, y);
    box.x1 = Math.max(box.x1, x + 1);
    box.y1 = Math.max(box.y1, y + 1);
  };
  // `index` over `box` placed in `to`, clear around it
  const grow = (index: Uint8Array, box: Box, to: Box) => {
    const w = box.x1 - box.x0;
    const out = new Uint8Array((to.x1 - to.x0) * (to.y1 - to.y0)).fill(clear);
    for (let y = box.y0; y < box.y1; y++) {
      const row = (y - box.y0) * w;
      out.set(index.subarray(row, row + w), (y - to.y0) * (to.x1 - to.x0) + box.x0 - to.x0);
    }
    return out;
  };
  const turn = pacer();
  const update = frames.updater(ctx);
  // the index of each pixel after the last frame
  const screen = new Uint8Array(width * height);
  // the pixels of `screen` within `box`
  const crop = (box: Box) => {
    const w = box.x1 - box.x0;
    const out = new Uint8Array(w * (box.y1 - box.y0));
    for (let y = box.y0; y < box.y1; y++) {
      out.set(screen.subarray(y * width + box.x0, y * width + box.x1), (y - box.y0) * w);
    }
    return out;
  };
  // the pixels each new look changes, for the preview
  // `lookOf`: the looks frame `k` has gone through
  const looks: { at: Uint32Array; from: Uint8Array; to: Uint8Array }[] = [];
  const lookOf = new Int32Array(count);
  const changes = new Uint32Array(width * height);
  const from = new Uint8Array(width * height);
  // the coverage of each pixel when its look last
  // changed. While strokes are drawn, a pixel whose
  // coverage drops keeps its look: the tip of a stroke
  // in progress can thin, and a GIF clears a pixel only
  // by clearing a box and drawing it again. The
  // finished drawing is exact.
  const held = new Uint8Array(width * height);
  // around the pixels that kept their look, to look at
  // again once no stroke is drawn
  let kept = empty();
  // the first frame, whole
  update(at(0));
  const whole = ctx.getImageData(0, 0, width, height).data;
  const first = indices(whole);
  screen.set(first);
  for (let i = 0; i < held.length; i++) held[i] = whole[4 * i + 3];
  // written once a later frame differs, so frames
  // that match add to its delay
  let pending: Frame = { index: first, box: full, delay: length(0), dispose: 1 };
  onProgress(1 / count);
  for (let k = 1; k < count; k++) {
    signal.throwIfAborted();
    const redrawn = update(at(k));
    const drawing = at(k) < done && frames.progress(at(k)).some((f) => f < 1);
    let box = redrawn;
    if (!drawing && kept.x0 < kept.x1) {
      box = redrawn == null ? kept : union([redrawn, kept]);
      kept = empty();
    }
    if (box == null) pending.delay += length(k);
    else {
      const w = box.x1 - box.x0;
      const data = ctx.getImageData(box.x0, box.y0, w, box.y1 - box.y0).data;
      const index = indices(data);
      // the box of the pixels that change
      const moved = empty();
      let n = 0;
      let leaves = false;
      for (let y = box.y0; y < box.y1; y++) {
        for (let x = box.x0; x < box.x1; x++) {
          const i = y * width + x;
          const j = (y - box.y0) * w + x - box.x0;
          const coverage = data[4 * j + 3];
          if (index[j] === screen[i]) continue;
          if (drawing && coverage < held[i]) {
            include(kept, x, y);
            continue;
          }
          held[i] = coverage;
          changes[n] = i;
          from[n++] = screen[i];
          screen[i] = index[j];
          if (index[j] === clear) leaves = true;
          include(moved, x, y);
        }
      }
      if (n === 0) pending.delay += length(k);
      else {
        const changed = changes.slice(0, n);
        const to = Uint8Array.from(changed, (i) => screen[i]);
        looks.push({ at: changed, from: from.slice(0, n), to });
        // a clear pixel over the frame before shows it,
        // so ink that leaves clears the box of that
        // frame, grown to cover the ink, and this frame
        // fills the box again
        if (leaves) {
          const both = union([pending.box, moved]);
          const grown = grow(pending.index, pending.box, both);
          write({ ...pending, index: grown, box: both, dispose: 2 });
          pending = { index: crop(both), box: both, delay: length(k), dispose: 1 };
        } else {
          write(pending);
          const mw = moved.x1 - moved.x0;
          const delta = new Uint8Array(mw * (moved.y1 - moved.y0)).fill(clear);
          for (const i of changed) {
            const y = Math.floor(i / width);
            delta[(y - moved.y0) * mw + i - y * width - moved.x0] = screen[i];
          }
          pending = { index: delta, box: moved, delay: length(k), dispose: 1 };
        }
      }
    }
    lookOf[k] = looks.length;
    onProgress((k + 1) / count);
    await turn();
  }
  // so the next pass starts clear
  if (loop) {
    const grown = grow(pending.index, pending.box, full);
    pending = { ...pending, index: grown, box: full, dispose: 2 };
  }
  write(pending);
  gif.finish();

  // RGBA by index as one word; the clear index stays 0
  const colors = new Uint32Array(256);
  palette.forEach(([r, g, b], v) => (colors[v] = (255 << 24) | (b << 16) | (g << 8) | r));
  const pixels = new ImageData(width, height);
  const words = new Uint32Array(pixels.data.buffer);
  first.forEach((v, i) => (words[i] = colors[v]));
  // the looks `pixels` has gone through, and what the
  // canvas last given has
  let look = 0;
  let shownOn: unknown = null;
  let shown = 0;
  const view: Frames = {
    ...frames,
    // steps through the changes to the frame at `ms`,
    // so a frame costs the pixels it changes
    draw(target, ms) {
      const want = lookOf[frameAt(ms)];
      for (; look < want; look++) {
        const { at, to } = looks[look];
        at.forEach((i, j) => (words[i] = colors[to[j]]));
      }
      for (; look > want; look--) {
        const { at, from } = looks[look - 1];
        at.forEach((i, j) => (words[i] = colors[from[j]]));
      }
      if (shownOn === target && shown === look) return;
      target.putImageData(pixels, 0, 0);
      shownOn = target;
      shown = look;
    },
    // the file's frames too, through `draw`
    updater: (target) => (ms) => {
      view.draw(target, ms);
      return full;
    },
  };
  return { file: new Blob([gif.bytes()], { type: "image/gif" }), frames: view };
}

// H.264, the MP4 codec that most players take
export async function encodeMp4({ frames, fps, loop, onProgress, signal }: Job): Promise<Encoded> {
  const { BufferTarget, CanvasSource, Mp4OutputFormat, Output, Quality, canEncodeVideo } =
    await import("mediabunny");
  const { width, height } = frames;
  const { count, at, length } = schedule(frames, fps, loop);
  if (!(await canEncodeVideo("avc", { width, height }))) {
    throw new Error("This browser can't encode MP4 video.");
  }
  const canvas = new OffscreenCanvas(width, height);
  const update = frames.updater(canvas.getContext("2d")!);
  const target = new BufferTarget();
  const output = new Output({
    format: new Mp4OutputFormat({ fastStart: "in-memory" }),
    target,
  });
  const source = new CanvasSource(canvas, {
    codec: "avc",
    quality: new Quality("high"),
    // a key frame each second, for quick seeks
    keyFrameInterval: 1,
  });
  // no frameRate, which would snap the last frame of
  // a once file onto the one before
  output.addVideoTrack(source);
  await output.start();
  const turn = pacer();
  try {
    for (let k = 0; k < count; k++) {
      signal.throwIfAborted();
      update(at(k));
      await source.add(at(k) / 1000, length(k) / 1000);
      onProgress((k + 1) / count);
      await turn();
    }
    await output.finalize();
  } catch (e) {
    await output.cancel();
    throw e;
  }
  return { file: new Blob([target.buffer!], { type: "video/mp4" }), frames: null };
}
