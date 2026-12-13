![handwritten rescrawl](examples/rescrawl_hero.svg)
# rescrawl

`rescrawl` is a Typescript library that builds smooth SVG brush strokes in real-time.

The demo at [rescrawl.kylezhe.ng](https://rescrawl.kylezhe.ng) is a drawing app where you can export an animation (SVG, GIF, MP4 etc) of the drawing process.

## Examples

- stroke order diagram
- crayon

### Links

- [perfect-freehand](https://github.com/steveruizok/perfect-freehand)
- [A Primer on Bézier Curves](https://pomax.github.io/bezierinfo/index.html)


### notes

- some pens report pressure 0 on pointerDown
- sometimes/often/always no pointermove for pressure changes
- firefox has huuuuuge deadzone before pen movement
- PointerEvent: getPredictedEvents() is baseline but looks scuffed

### TODO

- clamp function
- fix fitCubics arguments
- name exported and saved file
- stroke shadow
- patterns?
- shareable url