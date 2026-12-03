import {
  type CenterlineFit,
  Ink,
  type InkOptions,
  LineBrush,
  OutlineBrush,
  type Paint,
} from "rescrawl";
import type { Stroke } from "./stroke";

export { INK_DEFAULTS, type InkOptions } from "rescrawl";

// bump when a knob's meaning changes: stale knob settings are dropped, strokes are kept
export const INK_STORAGE_KEY = "rescrawl-ink-8";

export type Drawn = { paths: string[]; paint: Paint; color: string };

// fed the stroke's points as their time comes, so a replay draws what the pen drew
export class StrokeInk {
  private stroke: Stroke;
  private ink: Ink;
  private fed = 0;
  t = -Infinity;

  constructor(stroke: Stroke, options: InkOptions) {
    this.stroke = stroke;
    const Brush = stroke.brush === "pen" ? LineBrush : OutlineBrush;
    this.ink = new Ink(Brush, { ...options, zoom: stroke.zoom, width: stroke.size });
  }

  get fit(): CenterlineFit {
    return this.ink.fit;
  }

  // the pen still down at t
  at(t: number): Drawn {
    const pts = this.stroke.points;
    while (this.fed < pts.length && pts[this.fed].t <= t) this.ink.update(pts[this.fed++]);
    this.t = t;
    return { paths: this.ink.draw(t).paths, paint: this.ink.brush.paint, color: this.stroke.color };
  }

  whole(): Drawn {
    const pts = this.stroke.points;
    while (this.fed < pts.length) this.ink.update(pts[this.fed++]);
    return { paths: this.ink.end().paths, paint: this.ink.brush.paint, color: this.stroke.color };
  }
}
