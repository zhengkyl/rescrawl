import type { Signal } from "@preact/signals";
import { LAYERS } from "../../debug";
import type { XY } from "../../math";
import type { Layer } from "../../prefs";

// What the canvas draws over the ink. Widths are in
// screen px.

const TIP_PX = 4; // a handle tip's center to its points
const HOLE_COLOR = "#fff";

export function Ring({ cx, cy, r }: { cx: number | string; cy: number | string; r: number }) {
  return (
    <g opacity="0.35" fill="none">
      <circle cx={cx} cy={cy} r={r} stroke="#fff" stroke-width="2" />
      <circle cx={cx} cy={cy} r={r} stroke="#1a1a1a" stroke-width="1" />
    </g>
  );
}

// a subpath for each point, its cap draws the dot
export function dots(points: { x: number; y: number }[]): string {
  return points.map((p) => `M${p.x} ${p.y}h0`).join("");
}

// `cap`: for dots
export function Mark({
  d,
  color,
  width,
  cap = "round",
}: {
  d: string;
  color: string;
  width: number;
  cap?: "round" | "square";
}) {
  return (
    <path
      d={d}
      fill="none"
      stroke={color}
      stroke-width={width}
      stroke-linecap={cap}
      stroke-linejoin="round"
      vector-effect="non-scaling-stroke"
    />
  );
}

// lines from the nodes to the tips, in the layer's tint,
// and the tips as filled diamonds, so they don't read
// as nodes
export function Handles({
  arms,
  layer,
  zoom,
}: {
  arms: [XY, XY][];
  layer: Layer;
  zoom: Signal<number>;
}) {
  const { color, line = color } = LAYERS[layer];
  const r = TIP_PX / zoom.value;
  return (
    <>
      <Mark
        d={arms.map(([n, tip]) => `M${n.x} ${n.y}L${tip.x} ${tip.y}`).join("")}
        color={line}
        width={1}
      />
      <path
        d={arms.map(([, t]) => `M${t.x} ${t.y - r}l${r} ${r}l${-r} ${r}l${-r} ${-r}z`).join("")}
        fill={color}
      />
    </>
  );
}

type Corner = { x: number; y: number; corner: boolean };

// hollow, or filled when `picked`
// corners are square
export function NodeDots({ nodes, picked = false }: { nodes: Corner[]; picked?: boolean }) {
  const smooth = dots(nodes.filter((n) => !n.corner));
  const corners = dots(nodes.filter((n) => n.corner));
  const { color } = LAYERS.nodes;
  return (
    <>
      <Mark d={smooth} color={color} width={9} />
      <Mark d={corners} color={color} width={9} cap="square" />
      {!picked && <Mark d={smooth} color={HOLE_COLOR} width={5} />}
      {!picked && <Mark d={corners} color={HOLE_COLOR} width={5} cap="square" />}
    </>
  );
}
