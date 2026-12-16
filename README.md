![handwritten rescrawl animated step by step](examples/rescrawl_steps.svg)
# Rescrawl

`rescrawl` is a Typescript library that builds smooth SVG brush strokes in real-time.

Try out [rescrawl.kylezhe.ng](https://rescrawl.kylezhe.ng), a drawing app where you can export an animation (SVG, GIF, MP4, etc).

## Examples

Here are some SVGs exported from the demo website. The `rescrawl` library only handles drawing stroke shapes.

| Signature                                     | Stroke diagram                                          |
| --------------------------------------------- | ------------------------------------------------------- |
| ![animated signature](examples/signature.svg) | ![animated stroke diagram](examples/stroke_diagram.svg) |
| SVG animation with dark/light mode support    | Show ghost of undrawn strokes                           |

| Miku                                         | Textured brushes                                                                                                                  |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| ![wiggling miku](examples/boiling_lines.svg) | ![crayon-like brushes](examples/svg_filters.svg)                                                                                  |
| Boiling lines animation                      | (Experimental) Brushes using SVG filters. Animated SVGs with SVG filters may have performance issues. Be careful, or use GIF/MP4. |

## Background

Many apps that allow drawing vector lines simplify the path once you finish drawing, resulting in a sudden jump. `rescrawl` simplifies as the line is being drawn, trading slight jitter while drawing and a less optimized output for no jump at the end. This is better suited for drawing applications.

Once you have an SVG path, you can animate it via `stroke-dasharray` for a drawing effect. However, to support strokes of varying thickness, you have to generate shapes and use them as masks for a thicker stroke. The variable width stroke logic in `rescrawl` is heavily inspired by [perfect-freehand](https://github.com/steveruizok/perfect-freehand), the GOAT of beautiful vector strokes.

One final problem remains with animating variable width strokes in SVG. The stroke will bleed at path intersections points in the mask; the only fix is to split masks before every intersection. Back in my day I did this manually for over a hundred Japanese characters ([strokesvg](https://github.com/zhengkyl/strokesvg)). To address this, `rescrawl` can return outlines cut into multiple non-self-intersecting pieces.

### Links

- [A Primer on Bézier Curves](https://pomax.github.io/bezierinfo/index.html)

### notes

- some pens report pressure 0 on pointerDown
- sometimes/often/always no pointermove for pressure changes
- firefox has huuuuuge deadzone before pen movement
- PointerEvent: getPredictedEvents() is baseline but looks scuffed

### TODO

- fix fitCubics arguments
- shareable url
- revamp inspect panel
- review scrawl/rawscrawl format
- zoom shortcuts