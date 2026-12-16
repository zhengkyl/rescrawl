import type { ReadonlySignal } from "@preact/signals";
import type { ComponentChildren, VNode } from "preact";
import { useId } from "preact/hooks";
import { union } from "../../box";
import { boxOf, pathOf } from "../../ink";
import type { Stroke } from "../../stroke";
import { inkRuns, type Noise, noiseOf, SEED, SHIFT_X, SHIFT_Y } from "../../texture";

// `px`: device px a drawing px, read when it's textured
export function drawInk(stroke: Stroke, key: string | number, px: ReadonlySignal<number>) {
  const noise = stroke.texture && noiseOf(stroke, px.value);
  if (noise == null) return plainInk(stroke, key);
  return (
    <FilteredInk key={key} strokes={[stroke]} noise={noise}>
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
// a run with one filter draws the same as with more
export function drawInks(
  strokes: Stroke[],
  px: ReadonlySignal<number>,
  wrap: (ink: VNode, s: Stroke, j: number) => ComponentChildren,
) {
  const textured = strokes.some((s) => s.texture != null);
  return inkRuns(strokes, textured ? px.value : 1).map(({ noise, members }) => {
    const [first] = members;
    const ink = members.map((i) => wrap(plainInk(strokes[i], i), strokes[i], i));
    if (noise == null) return ink;
    return (
      <FilteredInk key={`run ${first}`} strokes={members.map((i) => strokes[i])} noise={noise}>
        {ink}
      </FilteredInk>
    );
  });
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

// a filter over strokes with the same noise, its region
// around them, so a change repaints their area
function FilteredInk({
  strokes,
  noise,
  children,
}: {
  strokes: Stroke[];
  noise: Noise;
  children: ComponentChildren;
}) {
  const id = "ink-" + useId();
  const { x0, y0, x1, y1 } = union(strokes.map(boxOf));
  // room for antialiasing
  const out = 2 + noise.shift;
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
        <feTurbulence
          type="fractalNoise"
          baseFrequency={1 / noise.size}
          numOctaves={noise.octaves}
          seed={SEED}
        />
        <feDisplacementMap
          in="SourceGraphic"
          scale={2 * noise.shift}
          xChannelSelector={SHIFT_X}
          yChannelSelector={SHIFT_Y}
        />
      </filter>
      <g filter={`url(#${id})`}>{children}</g>
    </>
  );
}
