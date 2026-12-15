import { signal } from "@preact/signals";
import { type Recording, writeRecordings } from "./recording";
import { toScrawl } from "./scrawl";
import { type Stroke, strokeEnd, strokeStart } from "./stroke";

// The input of the last strokes drawn, for bug reports
// and samples. Only in memory, and kept when a stroke is
// undone or erased.
export const KEPT_INPUTS = 200;

// `stroke`: as it came out
type Drawn = { stroke: Stroke; input: Recording };

const drawn = signal<Drawn[]>([]);

export const hasInput = () => drawn.value.length > 0;

export function keepInput(stroke: Stroke, input: Recording) {
  drawn.value = [...drawn.value, { stroke, input }].slice(-KEPT_INPUTS);
}

// what `stroke` was drawn with, and its curve if it was
// edited, or undefined when that's gone
export function inputOf(stroke: Stroke): Recording | undefined {
  // an edit makes a new stroke, at the same time
  const at = strokeStart(stroke);
  const found = drawn.value.find(
    (d) => strokeStart(d.stroke) - 1 <= at && at <= strokeEnd(d.stroke) + 1,
  );
  if (found == null) return undefined;
  const { nodes } = found.stroke;
  const same = stroke.nodes.filter((n) => nodes.includes(n));
  // with none left it moved, away from its input
  if (stroke.nodes === nodes || same.length === 0) return found.input;
  return { ...found.input, nodes: stroke.nodes.map((n) => ({ ...n, edited: !same.includes(n) })) };
}

// the input above the drawing, each starting with the
// first line of its format
export const bugReport = (strokes: Stroke[]): string =>
  `${writeRecordings(
    drawn.value.map((d) => d.input),
    [navigator.userAgent],
  )}\n${toScrawl(strokes)}`;
