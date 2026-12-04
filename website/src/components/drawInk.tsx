import type { Stroke } from "../stroke";

// nonzero: the inner side of a turn folds back over itself and must fill solid
export function drawInk({ brush, color, size }: Stroke, d: string, key: string | number) {
  return brush === "brush" ? (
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
