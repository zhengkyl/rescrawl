import { signal } from "@preact/signals";
import { trayBrushes } from "./brushes";
import { cutAt, replayOf } from "./cut";
import { fromCubics } from "./edit";
import { lineOf, type Nib, speedKnobs, startStroke } from "./ink";
import { type Preset, presetKnobs } from "./presets";
import { type Point, type Recording, writeRecordings } from "./recording";
import { toScrawl } from "./scrawl";
import { type Stroke, strokeStart } from "./stroke";

// The input of the last strokes drawn, for bug reports,
// samples and debug mode. Only in memory, and kept when a
// stroke is undone or erased.
export const KEPT_INPUTS = 200;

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
    const knobs = first?.knobs ?? presetKnobs(input.brush);
    const { size, color, zoom, pointer = "", points } = input;
    const nib = { size, color, zoom, pointer, knobs, speed: speedKnobs.value };
    const made = startStroke(nib).end(points);
    return { ...made, nib, input: { ...input, knobs: knobsOf(nib) } };
  });
  return opened.value.map((d) => d.stroke);
}

function drawnOf({ id }: Stroke): Drawn | undefined {
  const same = (d: Drawn) => d.stroke.id === id;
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

// what its line was fit to, where it was drawn, also
// when the stroke has moved since
export function fittedOf(stroke: Stroke): { points: Point[]; samples: Point[] } | undefined {
  const found = drawnOf(stroke);
  return found && { points: found.input.points, samples: found.samples };
}

// The stroke as it was at `time`, with its points and
// samples till then, or null before it began: what its
// points so far made, with the pen still down. One
// edited or without input shows its finished line as far
// as the pen got.
export function strokeAt(stroke: Stroke, time: number) {
  const found = drawnOf(stroke);
  const past = (ps: Point[] = []) => ps.filter((p) => p.t <= time);
  const points = past(found?.input.points);
  if (found?.stroke.nodes === stroke.nodes) {
    if (points.length === 0) return null;
    const { size, color } = stroke;
    return { ...startStroke({ ...found.nib, size, color }).draw(points, time), points };
  }
  if (time < strokeStart(stroke)) return null;
  const cut = cutAt(replayOf(lineOf(stroke).nodes, stroke.widths), time);
  return {
    stroke: { ...stroke, nodes: fromCubics(cut.nodes), ...(cut.widths && { widths: cut.widths }) },
    points,
    samples: past(found?.samples),
  };
}

// the input above the drawing, each starting with the
// first line of its format
export const bugReport = (strokes: Stroke[]): string =>
  `${writeRecordings(
    all().map((d) => d.input),
    [navigator.userAgent],
  )}\n${toScrawl(strokes)}`;
