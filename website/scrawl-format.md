# .scrawl format

A text file with one stroke per line. Read and written by [src/scrawl.ts](src/scrawl.ts).

```
# scrawl 2
# size=16 color=#000000 zoom=1
100,100,1765800000000,0,0,20,-30;80,0,120,-20,-30,15,0,400,c;60,20,480,-20,-5,0,0
~0,0.3;0.5,-0.1;0.5,0.05,50,0,200,0.4;1,-0.45
# a pen stroke
# size=8 color=#3366cc zoom=1
100,200,1765800002000,0,0,50,0;150,0,300,-50,0,0,0
```

Positions are in drawing px, y down. Times are in ms.

| Line                        | Meaning                                               |
| --------------------------- | ----------------------------------------------------- |
| `# scrawl 2`                | format and version, always the first line             |
| `# size=… color=… zoom=…`   | style of the strokes below, until the next style line |
| `#` without any `key=value` | comment, dropped when the app saves the file          |
| `~…`                        | widths of the stroke above                            |
| anything else               | a stroke, later ones painted over earlier ones        |

Blank lines are ignored.

## Style

- `size`: px
- `color`: `#rrggbb`
- `zoom`: canvas zoom when drawn. Sets the precision, not the scale.
- `texture`: `size,shift,octaves`, see [Texture](#texture). Optional, experimental.
- `layer`: `-1` paints the strokes under those without a layer, also earlier ones. Optional.

## Stroke

Nodes separated by `;`, joined by cubic Béziers. A single node is a dot.

```
x,y,t,inX,inY,outX,outY[,dur][,c]
```

- `x,y`: position
- `t`: when the pen arrived, Unix time
- `inX,inY`, `outX,outY`: Bézier handles, relative to the node. `0,0` before the first node and after the last.
- `dur`: how long the pen stayed. Omitted when 0.
- `c`: corner. Its handles turn separately when edited, and can be in line.

`x`, `y` and `t` are relative to the previous node, and absolute for the first node of each stroke.

## Widths

Points separated by `;`. Without this line, the stroke is `size` wide with round caps.

```
at,w[,ms,w]…
```

- `at`: node index + Bézier parameter. 1.5 is halfway through the parameter from node 1 to node 2.
- `w`: width when the pen arrived, 0 to 1 of `size`
- `ms,w`: width `ms` after arriving, for ink that pooled while the pen stayed

Each value is relative to the previous one of its kind. `at` starts from 0 on each line, `ms` from 0 at each point. `w` runs on through the pairs into the next point.

The example's widths, summed:

| `at` | `w`  | pooling                       |
| ---- | ---- | ----------------------------- |
| 0    | 0.3  |                               |
| 0.5  | 0.2  |                               |
| 1    | 0.25 | 0.25 at 50 ms, 0.65 at 250 ms |
| 2    | 0.2  |                               |

## Rendering

The ink is the area covered by a disc moving along the curve. Its radius:

1. At each width point, `r = w * size / 2`, with the last `w` of the point.
2. Limit the slope: raise `r` to at least `r' - d / 2` for every other point, where `r'` is that point's radius and `d` the arc length between them.
3. Between points, interpolate linearly by arc length. Constant before the first and after the last.

## Texture

Experimental. Noise moves the ink, as this SVG filter would in drawing px, where `S` is the stroke's size:

```xml
<feTurbulence type="fractalNoise" seed="1" baseFrequency="1 / (size * S)" numOctaves="octaves" />
<feDisplacementMap in="SourceGraphic" scale="2 * shift * S" xChannelSelector="R" yChannelSelector="A" />
```

with `color-interpolation-filters="sRGB"`. The app leaves out octaves finer than a pixel, and shifts under half a pixel.

## Playback

The pen leaves a node at `t + dur` and moves to the next at constant speed. If `t + dur` is past the next node's `t`, it jumps there. Pooling is linear between pairs.

## Precision

| Value              | Step                                                  |
| ------------------ | ----------------------------------------------------- |
| positions, handles | largest power of 10 up to 0.02 / `zoom` px, at most 1 |
| `w`                | largest power of 10 up to 0.04 / (`size` × `zoom`)    |
| `at`               | 0.001                                                 |
| `t`, `dur`, `ms`   | 1                                                     |

Absolute values are rounded before taking differences, so errors don't accumulate.

## Invalid files

Rejected with the line number:

- missing or wrong first line
- missing or invalid style, a texture with over 8 octaves, or a `layer` other than `-1`
- non-numeric or missing values
- `t`, `at` or `ms` going backwards, or a negative `dur`
- `at` past the last node
- `w` outside 0 to 1
- widths without a stroke, or a second widths line for one

Raw pen input uses another format, `.rawscrawl`, see [src/recording.ts](src/recording.ts).
