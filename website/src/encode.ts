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

// lets the page respond between frames
function pacer() {
  let last = performance.now();
  return async () => {
    if (performance.now() - last < 16) return;
    await new Promise((resolve) => setTimeout(resolve));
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
  // `dispose`: 1 keeps the frame under the next one,
  // 2 clears it first
  type Frame = { index: Uint8Array; delay: number; dispose: number };
  const write = ({ index, delay, dispose }: Frame) =>
    gif.writeFrame(index, width, height, {
      palette: written++ === 0 ? [...palette, [0, 0, 0]] : undefined,
      delay,
      repeat: loop ? 0 : -1,
      transparent: true,
      transparentIndex: clear,
      dispose,
    });
  const turn = pacer();
  let first = new Uint8Array(0);
  let previous: Uint8Array | null = null;
  let drawn = "";
  // the pixels each new look changes, for the preview
  // `lookOf`: the looks frame `k` has gone through
  const looks: { at: Uint32Array; from: Uint8Array; to: Uint8Array }[] = [];
  const lookOf = new Int32Array(count);
  const changes = new Uint32Array(width * height);
  // the coverage of each pixel when its look last
  // changed. While strokes are drawn, a pixel whose
  // coverage drops keeps its look: the tip of a stroke
  // in progress can thin, and a GIF clears a pixel only
  // with a whole frame. The finished drawing is exact.
  const held = new Uint8Array(width * height);
  // written once a later frame differs, so frames
  // that match add to its delay
  let pending: Frame = { index: new Uint8Array(0), delay: 0, dispose: 1 };
  for (let k = 0; k < count; k++) {
    signal.throwIfAborted();
    const fs = frames.progress(at(k));
    const progress = fs.join();
    if (previous != null && progress === drawn) pending.delay += length(k);
    else {
      const data = image(at(k)).data;
      const index = indices(data);
      if (previous == null) {
        first = index;
        for (let i = 0; i < held.length; i++) held[i] = data[4 * i + 3];
        pending = { index, delay: length(k), dispose: 1 };
      } else {
        const drawing = at(k) < done && fs.some((f) => f < 1);
        const delta = new Uint8Array(index.length);
        let n = 0;
        let leaves = false;
        for (let i = 0; i < index.length; i++) {
          const coverage = data[4 * i + 3];
          if (drawing && index[i] !== previous[i] && coverage < held[i]) index[i] = previous[i];
          if (index[i] === previous[i]) delta[i] = clear;
          else {
            held[i] = coverage;
            delta[i] = index[i];
            changes[n++] = i;
            if (index[i] === clear) leaves = true;
          }
        }
        if (n > 0) {
          const at = changes.slice(0, n);
          const before = previous;
          const from = Uint8Array.from(at, (i) => before[i]);
          looks.push({ at, from, to: Uint8Array.from(at, (i) => index[i]) });
        }
        // a clear pixel over the frame before shows it,
        // so ink that leaves clears that frame, and this
        // one is written whole
        if (leaves) {
          pending.dispose = 2;
          write(pending);
          pending = { index, delay: length(k), dispose: 1 };
        } else if (n > 0) {
          write(pending);
          pending = { index: delta, delay: length(k), dispose: 1 };
        } else pending.delay += length(k);
      }
      previous = index;
      drawn = progress;
    }
    lookOf[k] = looks.length;
    onProgress((k + 1) / count);
    await turn();
  }
  // so the next pass starts clear
  if (loop) pending.dispose = 2;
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
  const ctx = canvas.getContext("2d")!;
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
      frames.draw(ctx, at(k));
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
