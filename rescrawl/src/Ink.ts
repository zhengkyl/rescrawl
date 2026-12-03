import type { Brush, BrushPaths } from "./brush/Brush.ts";
import { Centerline } from "./centerline/Centerline.ts";
import type { CenterlineFit } from "./centerline/fit.ts";
import { setSpeedPressure } from "./brush/pressure.ts";
import type { Point3 } from "./math.ts";
import { type InkOptions, resolveOptions } from "./options.ts";

// one per stroke
export class Ink {
  fit: CenterlineFit = { samples: [], nodes: [], settled: 0 };

  readonly brush: Brush;

  private line: Centerline;
  private options: InkOptions;
  private speedPressure: boolean | null = null;

  constructor(Brush: new (o: InkOptions) => Brush, options: Partial<InkOptions> = {}) {
    this.options = resolveOptions(options);
    this.brush = new Brush(this.options);
    this.line = new Centerline([], this.options);
  }

  update(point: Point3) {
    this.speedPressure ??= this.options.pressure === "speed" || point.p === undefined;
    this.line.update(point);
  }

  // tOpen: the time now, the pen still down
  draw(tOpen: number): BrushPaths {
    return this.paint(this.line.fit(tOpen));
  }

  end(): BrushPaths {
    return this.paint(this.line.end());
  }

  private paint(fit: CenterlineFit): BrushPaths {
    this.fit = fit;
    if (this.speedPressure) setSpeedPressure(fit.samples, this.options);
    return this.brush.draw(fit);
  }
}
