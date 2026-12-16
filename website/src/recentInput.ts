import { signal } from "@preact/signals";
import { trayBrushes } from "./brushes";
import { cutAt, replayOf } from "./cut";
import { fromCubics } from "./edit";
import { lineOf, type Nib, PRESET_KNOBS, speedKnobs, startStroke } from "./ink";
import { type Point, type Recording, writeRecordings } from "./recording";
import { toScrawl } from "./scrawl";
import { type Preset, type Stroke, strokeEnd, strokeStart } from "./stroke";

// The input of the last strokes drawn, for bug reports,
// samples and debug mode. Only in memory, and kept when a
// stroke is undone or erased.
export const KEPT_INPUTS = 200;

// px two coordinates are one within, as files round them
const SAME_XY = 0.02;

// `stroke`: as it came out
// `nib`: what drew it
// `samples`: what its line was fit to
type Drawn = { stroke: Stroke; nib: Nib; input: Recording; samples: Point[] };

const drawn = signal<Drawn[]>([]);
// the last .rawscrawl file's, however many
const opened = signal<Drawn[]>([]);

const all = () => [...opened.value, ...drawn.value];

export const hasInputs = () => opened.value.length + drawn.value.length > 0;

const knobsOf = ({ knobs, speed }: Nib) => ({ ...knobs, ...speed });

// `made`: from useDrawing
export function keepInput(
  { stroke, samples, points }: { stroke: Stroke; samples: Point[]; points: Point[] },
  nib: Nib,
  brush: Preset,
) {
  const { size, color, zoom, pointer } = nib;
  const dpr = devicePixelRatio;
  const input = { points, brush, size, color, zoom, pointer, dpr, knobs: knobsOf(nib) };
  drawn.value = [...drawn.value, { stroke, nib, input, samples }].slice(-KEPT_INPUTS);
}

// the strokes the tray's first pen and brush make of a
// file's input, at the size, color and zoom it was drawn
// with
export function openInput(recordings: Recording[]): Stroke[] {
  opened.value = recordings.map((input) => {
    const first = trayBrushes().find((b) => b.preset === input.brush);
    const knobs = first?.knobs ?? PRESET_KNOBS[input.brush];
    const { size, color, zoom, pointer = "", points } = input;
    const nib = { size, color, zoom, pointer, knobs, speed: speedKnobs.value };
    const made = startStroke(nib).end(points);
    return { ...made, nib, input: { ...input, knobs: knobsOf(nib) } };
  });
  return opened.value.map((d) => d.stroke);
}

function drawnOf(stroke: Stroke): Drawn | undefined {
  // an edit makes a new stroke, at the same time
  const at = strokeStart(stroke);
  const same = (d: Drawn) => strokeStart(d.stroke) - 1 <= at && at <= strokeEnd(d.stroke) + 1;
  return opened.value.find(same) ?? drawn.value.find(same);
}

export const hasInput = (stroke: Stroke) => drawnOf(stroke) != null;

// what `stroke` was drawn with, and its curve if it was
// edited, or undefined when that's gone
export function inputOf(stroke: Stroke): Recording | undefined {
  const found = drawnOf(stroke);
  if (found == null) return undefined;
  const { nodes } = found.stroke;
  const same = stroke.nodes.filter((n) => nodes.includes(n));
  // with none left it moved, away from its input
  if (stroke.nodes === nodes || same.length === 0) return found.input;
  return { ...found.input, nodes: stroke.nodes.map((n) => ({ ...n, edited: !same.includes(n) })) };
}

// the points and samples where the stroke is now
// `edited`: its line isn't what they made any more
export function fittedOf(stroke: Stroke) {
  const found = drawnOf(stroke);
  if (found == null) return undefined;
  const { input, nib, samples } = found;
  const { nodes } = found.stroke;
  // as far as most of its nodes went: moving the stroke
  // takes them all, an edit a few
  const before = new Map(nodes.map((n) => [n.t, n]));
  const moves = new Map<string, { x: number; y: number; count: number }>();
  let most = { x: 0, y: 0, count: 0 };
  for (const n of stroke.nodes) {
    const from = before.get(n.t);
    if (from == null) continue;
    const x = n.x - from.x;
    const y = n.y - from.y;
    const key = `${x.toFixed(2)} ${y.toFixed(2)}`;
    const move = moves.get(key) ?? { x, y, count: 0 };
    move.count++;
    moves.set(key, move);
    if (move.count > most.count) most = move;
  }
  const { x: dx, y: dy } = most;
  const off = (a: number, b: number) => Math.abs(a - b) > SAME_XY;
  const edited =
    stroke.nodes.length !== nodes.length ||
    stroke.nodes.some((n, k) => {
      const from = nodes[k];
      return (
        n.corner !== from.corner ||
        off(n.x - from.x, dx) ||
        off(n.y - from.y, dy) ||
        off(n.ix - from.ix, dx) ||
        off(n.iy - from.iy, dy) ||
        off(n.ox - from.ox, dx) ||
        off(n.oy - from.oy, dy)
      );
    });
  const shift = (p: Point) => ({ ...p, x: p.x + dx, y: p.y + dy });
  const still = dx === 0 && dy === 0;
  return {
    nib,
    points: still ? input.points : input.points.map(shift),
    samples: still ? samples : samples.map(shift),
    edited,
  };
}

// The stroke as it was at `time`, with its points and
// samples till then, or null before it began: what its
// points so far made, with the pen still down. One
// edited or without input shows its finished line as far
// as the pen got.
export function strokeAt(stroke: Stroke, time: number) {
  const fitted = fittedOf(stroke);
  const past = (ps: Point[] = []) => ps.filter((p) => p.t <= time);
  const points = past(fitted?.points);
  if (fitted != null && !fitted.edited) {
    if (points.length === 0) return null;
    const { size, color } = stroke;
    return { ...startStroke({ ...fitted.nib, size, color }).draw(points, time), points };
  }
  if (time < strokeStart(stroke)) return null;
  const cut = cutAt(replayOf(lineOf(stroke).nodes, stroke.widths), time);
  return {
    stroke: { ...stroke, nodes: fromCubics(cut.nodes), ...(cut.widths && { widths: cut.widths }) },
    points,
    samples: past(fitted?.samples),
  };
}

// the input above the drawing, each starting with the
// first line of its format
export const bugReport = (strokes: Stroke[]): string =>
  `${writeRecordings(
    all().map((d) => d.input),
    [navigator.userAgent],
  )}\n${toScrawl(strokes)}`;
