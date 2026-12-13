import type { Curve, FitCurve } from "./fit/curve.ts";
import type { Point } from "./math.ts";
import type { Outline, OutlineCurve } from "./outline/outline.ts";

export type LiveCurve<T> = {
  draw(points: Point[], now: number): T;
  end(points: Point[]): T;
};

export function startCurve(
  fit: FitCurve,
  outline: OutlineCurve,
): LiveCurve<{ curve: Curve; outline: Outline }>;
export function startCurve(fit: FitCurve): LiveCurve<{ curve: Curve }>;
export function startCurve(
  fit: FitCurve,
  outline?: OutlineCurve,
): LiveCurve<{ curve: Curve; outline?: Outline }>;
export function startCurve(
  fit: FitCurve,
  outline?: OutlineCurve,
): LiveCurve<{ curve: Curve; outline?: Outline }> {
  let prev: Curve | undefined;
  let done: { curve: Curve; outline?: Outline } | undefined;
  const result = (curve: Curve) =>
    outline == null ? { curve } : { curve, outline: outline(curve) };
  return {
    draw(points, now) {
      if (done != null) return done;
      prev = fit(points, now, prev);
      return result(prev);
    },
    end(points) {
      if (done != null) return done;
      prev = fit(points, undefined, prev);
      done = result(prev);
      return done;
    },
  };
}
