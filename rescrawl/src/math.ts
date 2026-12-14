export type XY = { x: number; y: number };
export type Point = { x: number; y: number; t: number; p?: number };
// a cubic's start and handles, ending at the next one's
export type Cubic = XY & { c1x: number; c1y: number; c2x: number; c2y: number };

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export function clamp(n: number, lo: number, hi: number): number {
  if (n < lo) return lo;
  if (n > hi) return hi;
  return n;
}

// Math.hypot is 3-4x slower
export const dist = (a: XY, b: XY) => {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.sqrt(dx * dx + dy * dy);
};

// hermite tangent length for circular arc is chord * sec²(turn/4)
export function chordRule(chord: number, ax: number, ay: number, bx: number, by: number): number {
  // apply half angle identity twice
  // cos^2(x/2) = (1 + cos(x)) / 2
  // sec²(x/4) = 2 / (1 + cos(x/2))
  const half = Math.sqrt((1 + clamp(ax * bx + ay * by, -1, 1)) / 2);
  return (chord * 2) / (1 + half);
}

export function point(a: Cubic, b: XY, u: number): XY {
  const v = 1 - u;
  return {
    x: v * v * v * a.x + 3 * v * v * u * a.c1x + 3 * v * u * u * a.c2x + u * u * u * b.x,
    y: v * v * v * a.y + 3 * v * v * u * a.c1y + 3 * v * u * u * a.c2y + u * u * u * b.y,
  };
}

// d/du
export function derivative(a: Cubic, b: XY, u: number): XY {
  const v = 1 - u;
  return {
    x: 3 * (v * v * (a.c1x - a.x) + 2 * v * u * (a.c2x - a.c1x) + u * u * (b.x - a.c2x)),
    y: 3 * (v * v * (a.c1y - a.y) + 2 * v * u * (a.c2y - a.c1y) + u * u * (b.y - a.c2y)),
  };
}
