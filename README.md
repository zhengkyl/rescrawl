![handwritten rescrawl animated step by step](examples/rescrawl_steps.svg)
# Rescrawl

`rescrawl` is a Typescript library that builds smooth SVG brush strokes in real-time.

Try out [rescrawl.kylezhe.ng](https://rescrawl.kylezhe.ng), a drawing app where you can export an animation (SVG, GIF, MP4, etc).

## Examples

![animated signature](examples/signature.svg)

- signature
- stroke order diagram
- crayon/different brushes
- boiling

## Background

Many apps that allow drawing vector lines simplify the path once you finish drawing, resulting in a sudden jump. `rescrawl` simplifies as the line is being drawn, trading off slight jitter while drawing and a less optimized output in exchange for no sudden jump and a consistent drawing experience.

I was inspired by [perfect-freehand](https://github.com/steveruizok/perfect-freehand), used to draw beautiful strokes in tldraw and excalidraw, 

### Links

- [A Primer on Bézier Curves](https://pomax.github.io/bezierinfo/index.html)
- [strokesvg](https://github.com/zhengkyl/strokesvg)

### notes

- some pens report pressure 0 on pointerDown
- sometimes/often/always no pointermove for pressure changes
- firefox has huuuuuge deadzone before pen movement
- PointerEvent: getPredictedEvents() is baseline but looks scuffed

### TODO

- fix fitCubics arguments
- shareable url
- revamp inspect panel
- figure out pooling and spread
- review scrawl/rawscrawl format
- zoom shortcuts
- move cursor default, scroll mouse default