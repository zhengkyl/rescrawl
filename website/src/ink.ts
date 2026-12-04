import {
  type CubicNode,
  Ink,
  INK_DEFAULTS,
  type InkOptions,
  LineBrush,
  OutlineBrush,
  type Paint,
} from "rescrawl";
import { savedSignal } from "./storage";
import type { Stroke } from "./stroke";

export { INK_DEFAULTS, type InkOptions } from "rescrawl";

// bump when a knob's meaning changes
export const inkOptions = savedSignal<InkOptions>("rescrawl-ink-8", INK_DEFAULTS);

export type Drawn = { paths: string[]; paint: Paint; color: string };

export class StrokeInk {
  private stroke: Stroke;
  private ink: Ink;
  private fed = 0;

  constructor(stroke: Stroke, options: InkOptions) {
    this.stroke = stroke;
    const Brush = stroke.brush === "pen" ? LineBrush : OutlineBrush;
    this.ink = new Ink(Brush, { ...options, zoom: stroke.zoom, width: stroke.size });
  }

  get nodes(): CubicNode[] {
    return this.ink.fit.nodes;
  }

  // the pen still down at t
  at(t: number): Drawn {
    const pts = this.stroke.points;
    while (this.fed < pts.length && pts[this.fed].t <= t) this.ink.update(pts[this.fed++]);
    return { paths: this.ink.draw(t).paths, paint: this.ink.brush.paint, color: this.stroke.color };
  }

  whole(): Drawn {
    const pts = this.stroke.points;
    while (this.fed < pts.length) this.ink.update(pts[this.fed++]);
    return { paths: this.ink.end().paths, paint: this.ink.brush.paint, color: this.stroke.color };
  }
}

export function fitNodes(stroke: Stroke, options: InkOptions): CubicNode[] {
  const ink = new StrokeInk(stroke, options);
  ink.whole();
  return ink.nodes;
}
