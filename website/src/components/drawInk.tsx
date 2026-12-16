import type { ReadonlySignal } from "@preact/signals";
import type { ComponentChildren, VNode } from "preact";
import { useId } from "preact/hooks";
import { union } from "../bounds";
import { boxOf, pathOf } from "../ink";
import type { Stroke } from "../stroke";
import { isPlain, sharesFilter, TextureFilter } from "./textures";

// `px`: device px a drawing px, read when it's textured
export function drawInk(stroke: Stroke, key: string | number, px: ReadonlySignal<number>) {
  if (stroke.texture == null || isPlain(stroke, px.value)) return plainInk(stroke, key);
  return (
    <FilteredInk key={key} strokes={[stroke]} px={px.value}>
      {plainInk(stroke)}
    </FilteredInk>
  );
}

// the stroke being drawn; each frame redraws this and
// skips the component it's in
export function LiveInk({
  live,
  px,
}: {
  live: ReadonlySignal<Stroke | null>;
  px: ReadonlySignal<number>;
}) {
  return live.value && <g>{drawInk(live.value, "live", px)}</g>;
}

// strokes in order, each from `wrap` around its ink;
// a run of one size and texture shares a filter, which
// draws the same with fewer filters
export function drawInks(
  strokes: Stroke[],
  px: ReadonlySignal<number>,
  wrap: (ink: VNode, s: Stroke, j: number) => ComponentChildren,
) {
  const out: ComponentChildren[] = [];
  let i = 0;
  while (i < strokes.length) {
    const first = strokes[i];
    if (first.texture == null || isPlain(first, px.value)) {
      out.push(wrap(plainInk(first, i), first, i));
      i++;
      continue;
    }
    let k = i + 1;
    while (k < strokes.length && sharesFilter(first, strokes[k])) k++;
    const run = strokes.slice(i, k);
    out.push(
      <FilteredInk key={`run ${i}`} strokes={run} px={px.value}>
        {run.map((s, n) => wrap(plainInk(s, i + n), s, i + n))}
      </FilteredInk>,
    );
    i = k;
  }
  return out;
}

// nonzero: the inner side of a turn folds back over itself and must fill solid
function plainInk(stroke: Stroke, key?: string | number) {
  const { widths, color, size } = stroke;
  const d = pathOf(stroke);
  return widths != null ? (
    <path key={key} d={d} fill={color} fill-rule="nonzero" />
  ) : (
    <path
      key={key}
      d={d}
      stroke={color}
      stroke-width={size}
      fill="none"
      stroke-linecap="round"
      stroke-linejoin="round"
    />
  );
}

// a filter over strokes of one size and texture, its
// region around them, so a change repaints their area
function FilteredInk({
  strokes,
  px,
  children,
}: {
  strokes: Stroke[];
  px: number;
  children: ComponentChildren;
}) {
  const id = "ink-" + useId();
  const { size } = strokes[0];
  const texture = strokes[0].texture!;
  const { x0, y0, x1, y1 } = union(strokes.map(boxOf));
  // room for antialiasing
  const out = 2 + texture.shift * size;
  return (
    <>
      <filter
        id={id}
        filterUnits="userSpaceOnUse"
        x={x0 - out}
        y={y0 - out}
        width={x1 - x0 + 2 * out}
        height={y1 - y0 + 2 * out}
        color-interpolation-filters="sRGB"
      >
        <TextureFilter texture={texture} size={size} px={px} />
      </filter>
      <g filter={`url(#${id})`}>{children}</g>
    </>
  );
}
