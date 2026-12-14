# rescrawl

Smooth SVG brush strokes from pointer input, in real-time. [Demo](https://rescrawl.kylezhe.ng)

```sh
npm install rescrawl
```

## Usage

```
// create reusuable fitter and outliner per brush
const fitCurve = makeFitCurve(fitOptions);
const outlineCurve = makeOutlineCurve(outlineOptions, pressureFromSpeedOptions?);

// start a new curve for every stroke
const stroke = startCurve(fitCurve, outlineCurve);

// fit and outline every frame
const { curve, outline } = stroke.draw(points, timestamp);
// finalize result on pointer up
const { curve, outline } = stroke.end(points);

// writeCurve(curve) and/or writeOutline(outline) serialize to SVG path string
```

See code for API specifics.

### Minimal working example

```ts
import { makeFitCurve, makeOutlineCurve, startCurve, writeOutline, type Point } from "rescrawl";

const svg = document.querySelector("svg")!;

const size = 16;
const minSizeRatio = 0.1;

const fit = makeFitCurve({});
// passing a defined speedOptions enables simulating pressure
const outline = makeOutlineCurve({ maxSize: size, minSize: size * minSizeRatio }, {});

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

  const move = (e: PointerEvent) => points.push(toPoint(e));
  const up = () => {
    cancelAnimationFrame(frame);
    path.setAttribute("d", writeOutline(stroke.end(points).outline));
    svg.removeEventListener("pointermove", move);
  };
  svg.addEventListener("pointermove", move);
  svg.addEventListener("pointerup", up, { once: true });
});
```

For outlined paths, make sure to add a `fill`, and for bare curves, add `stroke-linecap="round"` and `stroke-linejoin="round"`.

