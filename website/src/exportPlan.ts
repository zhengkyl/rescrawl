import type { CubicNode } from "rescrawl";
import { type ArcKey, arcKeys, simplifyArcKeys } from "./arcKeys";
import { inkBounds } from "./hitTest";
import { lineOf } from "./ink";
import { clamp } from "./math";
import { pauseOffsets, type Stroke, strokeEnd, strokeStart } from "./stroke";

// Where and when an export draws each stroke, the same
// for every format.

// `maxPause`: real ms, longer gaps are cut to it
// `width`, `height`: output px, also the view box
// `margin`: minimum output px around the ink
// `delay`: ms before the first stroke, each loop
// `speed`: relative to how it was drawn
// `hold`: ms a loop shows the finished drawing
// `reset`: ms a loop takes to play backwards
// `ghost`: opacity of the drawing under the ink
// `timingTolerance`: ms a stroke may stray from its timing
// "constant" plays each stroke at constant speed
// `method`: "smil" plays in older browsers
// "css" needs the linear() easing function
// `background`: null is transparent
// `colors`: keyed by drawn color, missing keeps it
// `dark`: for prefers-color-scheme, null adds no rule
// `precision`: max decimals, null is natural
export type ExportOptions = {
  maxPause: number;
  width: number;
  height: number;
  margin: number;
  play: "none" | "once" | "loop";
  delay: number;
  speed: number;
  hold: number;
  reset: number;
  ghost: number;
  timingTolerance: number | "constant";
  method: "smil" | "css";
  respectReducedMotion: boolean;
  background: string | null;
  colors: Record<string, string>;
  dark: DarkColors | null;
  precision: number | null;
};
export type DarkColors = { background: string | null; colors: Record<string, string> };

// ms of playback
// `delay`, `drawing`, `hold`, `reset`: the phases
// of one cycle, in order
export type Timeline = {
  delay: number;
  drawing: number;
  hold: number;
  reset: number;
};

const MIN_MARGIN = 0.5; // avoid cutoff at any precision

// drawing px to output px: x * scale + dx
export type Placement = { scale: number; dx: number; dy: number };

// the largest scale that fits the ink inside the margin,
// centered
export function placement(
  strokes: Stroke[],
  o: Pick<ExportOptions, "width" | "height" | "margin">,
): Placement {
  const ink = inkBounds(strokes);
  const margin = Math.max(o.margin, MIN_MARGIN);
  const width = ink.x1 - ink.x0;
  const height = ink.y1 - ink.y0;
  const scale = Math.min(
    Math.max(1, o.width - 2 * margin) / Math.max(1, width),
    Math.max(1, o.height - 2 * margin) / Math.max(1, height),
  );
  return {
    scale,
    dx: (o.width - width * scale) / 2 - ink.x0 * scale,
    dy: (o.height - height * scale) / 2 - ink.y0 * scale,
  };
}

// ms of drawing time, except `playTime`
// `delay`: before the first stroke
// `starts`, `durations`: long pauses capped
// starts include the delay
// `keys`: ms from a stroke's start, fraction drawn
// `drawn`: when the last stroke ends
// `hold`: 0 without a loop
// `reset`: backwards play, 0 without one
// `backwards`: when the reset passes a time
// `cycle`: one play-through
// `playTime`: `cycle` in real ms
export type Timing = {
  delay: number;
  starts: number[];
  durations: number[];
  keys: ArcKey[][];
  drawn: number;
  hold: number;
  reset: number;
  backwards: (ms: number) => number;
  cycle: number;
  playTime: number;
};

export function timing(
  strokes: Stroke[],
  o: Pick<
    ExportOptions,
    "maxPause" | "play" | "delay" | "speed" | "hold" | "reset" | "timingTolerance"
  >,
): Timing {
  // real ms to drawing time
  const offsets = pauseOffsets(strokes, o.maxPause * o.speed);
  // SMIL has no backwards fill, so a delay
  // before `begin` would show the paths
  const delay = Math.round(o.delay * o.speed);
  const starts = strokes.map((s, i) => delay + Math.round(strokeStart(s) - offsets[i]));
  const durations = strokes.map((s) => Math.max(1, Math.round(strokeEnd(s) - strokeStart(s))));
  const tolerance = o.timingTolerance === "constant" ? Infinity : o.timingTolerance * o.speed;
  const keys = strokes.map((s, i) =>
    strokeKeys(lineOf(s).nodes, strokeStart(s), durations[i], tolerance),
  );
  const drawn = Math.max(delay + 1, ...starts.map((start, i) => start + durations[i]));
  const loop = o.play === "loop";
  const hold = loop ? Math.round(o.hold * o.speed) : 0;
  const reset = loop ? Math.round(o.reset * o.speed) : 0;
  const cycle = drawn + hold + reset;
  return {
    delay,
    starts,
    durations,
    keys,
    drawn,
    hold,
    reset,
    backwards: (ms) => cycle - (reset * (ms - delay)) / (drawn - delay),
    cycle,
    playTime: Math.round(cycle / o.speed),
  };
}

// `t`: ms of drawing time
// `s`: fraction of stroke `i` drawn
// a reset retracts it at constant speed
export function cycleKeys(t: Timing, i: number): ArcKey[] {
  const start = t.starts[i];
  const end = start + t.durations[i];
  return [
    { t: 0, s: 0 },
    ...t.keys[i].map((k) => ({ t: start + k.t, s: k.s })),
    ...(t.reset > 0
      ? [
          { t: t.backwards(end), s: 1 },
          { t: t.backwards(start), s: 0 },
          { t: t.cycle, s: 0 },
        ]
      : [{ t: t.cycle, s: 1 }]),
  ];
}

// the phases in real ms
export const timeline = (t: Timing, speed: number): Timeline => ({
  delay: t.delay / speed,
  drawing: (t.drawn - t.delay) / speed,
  hold: t.hold / speed,
  reset: t.reset / speed,
});

// constant speed keeps the stroke's duration
// a dot has no length, so it draws in one step
function strokeKeys(nodes: CubicNode[], start: number, duration: number, tolerance: number) {
  const keys = arcKeys(nodes);
  const length = keys.length > 0 ? keys[keys.length - 1].s : 0;
  if (length === 0) {
    return [
      { t: 0, s: 0 },
      { t: duration, s: 1 },
    ];
  }
  const scaled = keys.map((k) => ({
    t: clamp(k.t - start, 0, duration),
    s: k.s / length,
  }));
  scaled[0] = { t: 0, s: 0 };
  scaled[scaled.length - 1] = { t: duration, s: 1 };
  return simplifyArcKeys(scaled, tolerance);
}
