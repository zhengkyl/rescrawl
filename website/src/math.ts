export type XY = { x: number; y: number };

export function clamp(n: number, lo: number, hi: number): number {
  if (n < lo) return lo;
  if (n > hi) return hi;
  return n;
}

export const lerp = (a: number, b: number, u: number) => a + (b - a) * u;

export const dist = (a: XY, b: XY) => Math.hypot(b.x - a.x, b.y - a.y);
