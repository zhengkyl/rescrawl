import type { ComponentChildren, VNode } from "preact";
import { useId } from "preact/hooks";
import { pathOf } from "../ink";
import type { Stroke } from "../stroke";
import { inkPx, inkTexture, TEXTURES, textureValues } from "./textures";

// the texture for strokes of `size` at this zoom:
// its filter, null for none or too fine to show,
// and the opacity of each stroke's ink
function textureFor(size: number) {
  const texture = TEXTURES.find((t) => t.kind === inkTexture.value.kind);
  if (texture == null) return null;
  const values = textureValues(texture);
  const at = { size, px: inkPx.value };
  return {
    filter: texture.filter(values, at),
    pad: texture.pad?.(values, at) ?? 0,
    shared: texture.shared === true,
    opacity: texture.opacity?.(values) ?? 1,
  };
}

// `d`: from pathOf, or a stroke being drawn
export function drawInk(stroke: Stroke, d: string, key: string | number) {
  const texture = textureFor(stroke.size);
  if (texture?.filter == null) return plainInk(stroke, d, key, texture?.opacity);
  return (
    <FilteredInk key={key} strokes={[stroke]} paths={[d]} {...texture}>
      {plainInk(stroke, d, undefined, texture.opacity)}
    </FilteredInk>
  );
}

// strokes in order, each from `wrap` around its ink;
// where the texture allows, a run of one size shares
// a filter, which draws the same with fewer filters
export function drawInks(
  strokes: Stroke[],
  wrap: (ink: VNode, s: Stroke, j: number) => ComponentChildren,
) {
  const out: ComponentChildren[] = [];
  let i = 0;
  while (i < strokes.length) {
    const { size } = strokes[i];
    const texture = textureFor(size);
    if (texture?.filter == null || !texture.shared) {
      out.push(wrap(drawInk(strokes[i], pathOf(strokes[i]), i), strokes[i], i));
      i++;
      continue;
    }
    let k = i + 1;
    while (k < strokes.length && strokes[k].size === size) k++;
    const run = strokes.slice(i, k);
    const paths = run.map(pathOf);
    out.push(
      <FilteredInk key={`run ${i}`} strokes={run} paths={paths} {...texture}>
        {run.map((s, n) => wrap(plainInk(s, paths[n], i + n, texture.opacity), s, i + n))}
      </FilteredInk>,
    );
    i = k;
  }
  return out;
}

// nonzero: the inner side of a turn folds back over itself and must fill solid
function plainInk({ widths, color, size }: Stroke, d: string, key?: string | number, opacity = 1) {
  return widths != null ? (
    <path key={key} d={d} fill={color} fill-opacity={opacity} fill-rule="nonzero" />
  ) : (
    <path
      key={key}
      d={d}
      stroke={color}
      stroke-opacity={opacity}
      stroke-width={size}
      fill="none"
      stroke-linecap="round"
      stroke-linejoin="round"
    />
  );
}

// a filter over strokes, its region around them, so
// a change repaints their area
// `paths`: the strokes' ink
// `pad`: how far the filter moves ink out, drawing px
function FilteredInk({
  strokes,
  paths,
  filter,
  pad,
  children,
}: {
  strokes: Stroke[];
  paths: string[];
  filter: ComponentChildren;
  pad: number;
  children: ComponentChildren;
}) {
  const id = "ink-" + useId();
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  let out = 0;
  strokes.forEach((s, i) => {
    const box = pathBox(s, paths[i]);
    if (box == null) return;
    x0 = Math.min(x0, box.x0);
    y0 = Math.min(y0, box.y0);
    x1 = Math.max(x1, box.x1);
    y1 = Math.max(y1, box.y1);
    // a pen's width, and room for antialiasing
    out = Math.max(out, s.size / 2 + 2 + pad);
  });
  if (x0 > x1) return null;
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
        {filter}
      </filter>
      <g filter={`url(#${id})`}>{children}</g>
    </>
  );
}

type Box = { x0: number; y0: number; x1: number; y1: number };

// by stroke, for the path it was last drawn with
const boxes = new WeakMap<Stroke, { d: string; box: Box | null }>();

// around the path's points and handles, read from
// the commands rescrawl writes: M, then relative l, c, h, z
function pathBox(stroke: Stroke, d: string): Box | null {
  const kept = boxes.get(stroke);
  if (kept?.d === d) return kept.box;
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  const add = (px: number, py: number) => {
    x0 = Math.min(x0, px);
    y0 = Math.min(y0, py);
    x1 = Math.max(x1, px);
    y1 = Math.max(y1, py);
  };
  let cmd = "";
  let args: number[] = [];
  let [x, y, startX, startY] = [0, 0, 0, 0];
  for (const [token] of d.matchAll(/[Mlchz]|-?(?:\d+\.?\d*|\.\d+)/g)) {
    if (/[Mlchz]/.test(token)) {
      cmd = token;
      args = [];
      if (cmd === "z") [x, y] = [startX, startY];
      continue;
    }
    args.push(+token);
    if (cmd === "M" && args.length === 2) {
      [x, y, startX, startY] = [args[0], args[1], args[0], args[1]];
      add(x, y);
      args = [];
    } else if (cmd === "l" && args.length === 2) {
      x += args[0];
      y += args[1];
      add(x, y);
      args = [];
    } else if (cmd === "c" && args.length === 6) {
      add(x + args[0], y + args[1]);
      add(x + args[2], y + args[3]);
      x += args[4];
      y += args[5];
      add(x, y);
      args = [];
    } else if (cmd === "h") {
      x += args[0];
      add(x, y);
      args = [];
    }
  }
  const box = x0 <= x1 ? { x0, y0, x1, y1 } : null;
  boxes.set(stroke, { d, box });
  return box;
}
