![handwritten rescrawl](https://raw.githubusercontent.com/zhengkyl/rescrawl/main/examples/rescrawl_hero.svg)

# rescrawl

Smooth SVG brush strokes from pointer input, in real time. [Demo](https://rescrawl.kylezhe.ng)

```sh
npm install rescrawl
```

## Usage

```ts
import { makeFitCurve, makeOutlineCurve, startCurve, writeOutline, type Point } from "rescrawl";

const svg = document.querySelector("svg")!;

// make once, reuse for every stroke
const fit = makeFitCurve();
const outline = makeOutlineCurve({ minSize: 2, maxSize: 12 });

svg.addEventListener("pointerdown", (e) => {
  svg.setPointerCapture(e.pointerId);
  const box = svg.getBoundingClientRect();
  const toPoint = (e: PointerEvent): Point => ({
    x: e.clientX - box.left,
    y: e.clientY - box.top,
    t: e.timeStamp,
    p: e.pressure,
  });

  const path = svg.appendChild(document.createElementNS("http://www.w3.org/2000/svg", "path"));
  const points = [toPoint(e)];
  const stroke = startCurve(fit, outline);

  // redraw every frame: the tip settles and ink pools even while the pen is still
  let frame = requestAnimationFrame(function draw() {
    path.setAttribute("d", writeOutline(stroke.draw(points, performance.now()).outline));
    frame = requestAnimationFrame(draw);
  });

  const move = (e: PointerEvent) => points.push(...e.getCoalescedEvents().map(toPoint));
  const up = () => {
    cancelAnimationFrame(frame);
    path.setAttribute("d", writeOutline(stroke.end(points).outline));
    svg.removeEventListener("pointermove", move);
  };
  svg.addEventListener("pointermove", move);
  svg.addEventListener("pointerup", up, { once: true });
});
```

Fill the path (`fill="currentColor"`). For a single-width line, skip the outline and stroke `writeCurve(curve)` with round caps and joins.

## API

- `makeFitCurve(options?)` fits cubic Béziers to points. `zoom` scales the pixel tolerances when drawing on a zoomed canvas.
- `makeOutlineCurve(options?, speed?)` turns a curve into a filled outline. Width follows `p`, or pen speed if `speed` is given (`{}` for defaults).
- `startCurve(fit, outline?)` makes a live stroke: `draw(points, now)` while the pointer is down, `end(points)` when lifted.
- `writeCurve(curve)`, `writeOutline(outline)` write compact SVG path data.

Defaults are exported as `CURVE_DEFAULTS`, `OUTLINE_DEFAULTS` and `SPEED_DEFAULTS`.
