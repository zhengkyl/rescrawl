export function clamp(n: number, lo: number, hi: number): number {
  if (n < lo) return lo;
  if (n > hi) return hi;
  return n;
}

export const lerp = (a: number, b: number, u: number) => a + (b - a) * u;
