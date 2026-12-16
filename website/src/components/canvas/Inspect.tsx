import { type ReadonlySignal, useComputed } from "@preact/signals";
import { useMemo } from "preact/hooks";
import { type OutlineNode, writeCurve } from "rescrawl";
import { ACCENT, LAYERS, SAME_COLOR, SAME_PX, scrub } from "../../debug";
import { lineOf, outlineOf } from "../../ink";
import { dist, type XY } from "../../math";
import { type Layer, prefs } from "../../prefs";
import { fittedOf, strokeAt } from "../../recentInput";
import { type Stroke, strokeEnd, strokeStart } from "../../stroke";
import { drawInk } from "./drawInk";
import { dots, Handles, Mark, NodeDots } from "./marks";

const CENTERLINE_PX = 1.5;

// a segment from a to b, shaped by a's handles:
// each end and its handle's tip
function armsOf(a: OutlineNode, b: XY): [XY, XY][] {
  return [
    [a, { x: a.c1x, y: a.c1y }],
    [b, { x: a.c2x, y: a.c2y }],
  ];
}

// with both shown, a point and a sample within SAME_PX
// of each other draw as one dot, so those that moved
// stand out
function PointsAndSamples({
  points,
  samples,
  zoom,
}: {
  points: XY[] | null;
  samples: XY[] | null;
  zoom: ReadonlySignal<number>;
}) {
  const reach = SAME_PX / zoom.value;
  const [movedPoints, movedSamples, same] = useMemo(() => {
    const among = (ps: XY[] | null, p: XY) => ps?.some((q) => dist(p, q) <= reach) ?? false;
    return [
      (points ?? []).filter((p) => !among(samples, p)),
      (samples ?? []).filter((p) => !among(points, p)),
      (points ?? []).filter((p) => among(samples, p)),
    ];
  }, [points, samples, reach]);
  return (
    <>
      <Mark d={dots(same)} color={SAME_COLOR} width={5} />
      <Mark d={dots(movedSamples)} color={LAYERS.samples.color} width={6} />
      <Mark d={dots(movedPoints)} color={LAYERS.points.color} width={4} />
    </>
  );
}

type Fitted = { points: XY[]; samples: XY[] };

// the layers debug mode draws under the curve's
// `past`: while scrubbed, its points and samples then
export function DebugLayers({
  stroke,
  past,
  zoom,
}: {
  stroke: Stroke;
  past?: Fitted;
  zoom: ReadonlySignal<number>;
}) {
  const { debug, layers } = prefs.value;
  const shown = (layer: Layer) => debug && layers.includes(layer);
  // none for a line of one width
  const shapes =
    shown("outlineNodes") || shown("outlineHandles")
      ? (outlineOf(stroke)?.shapes.map((shape) => shape.nodes) ?? [])
      : [];
  const fitted = shown("points") || shown("samples") ? (past ?? fittedOf(stroke)) : undefined;
  return (
    <>
      {shown("outlineHandles") && (
        <Handles
          arms={shapes.flatMap((cs) =>
            // a handle on its node: a straight segment
            cs.flatMap((a, i) =>
              a.c1x !== a.x || a.c1y !== a.y ? armsOf(a, cs[(i + 1) % cs.length]) : [],
            ),
          )}
          layer="outlineHandles"
          zoom={zoom}
        />
      )}
      {shown("outlineNodes") && (
        <Mark d={dots(shapes.flat())} color={LAYERS.outlineNodes.color} width={5} />
      )}
      {fitted != null && (
        <PointsAndSamples
          points={shown("points") ? fitted.points : null}
          samples={shown("samples") ? fitted.samples : null}
          zoom={zoom}
        />
      )}
    </>
  );
}

// the line over a selected stroke, and the layers picked
// in the panel in debug mode, as they were at the
// scrubbed time
// `offset`: ms from playback time to the stroke's
export function Inspect({
  stroke: finished,
  offset,
  scrubbing,
  zoom,
  px,
}: {
  stroke: Stroke;
  offset: number;
  scrubbing: boolean;
  zoom: ReadonlySignal<number>;
  px: ReadonlySignal<number>;
}) {
  const { debug, layers } = prefs.value;
  // the same before it began and once it's finished, so
  // the stroke being drawn is the one to render
  const at = useComputed(() => {
    if (scrub.value == null) return null;
    const t = scrub.value + offset;
    return t < strokeEnd(finished) ? Math.max(t, strokeStart(finished) - 1) : null;
  }).value;
  const past = at == null ? undefined : strokeAt(finished, at);
  if (past === null) return null;
  const stroke = past?.stroke ?? finished;
  const shown = (layer: Layer) => debug && layers.includes(layer);
  const line = lineOf(stroke);
  const ns = line.nodes;
  return (
    <g>
      {/* over the stroke's faded ink */}
      {scrubbing && drawInk(stroke, "ink", px)}
      <Mark d={writeCurve(line)} color={ACCENT} width={CENTERLINE_PX} />
      <DebugLayers stroke={stroke} past={past} zoom={zoom} />
      {shown("handles") && (
        <Handles
          arms={ns.slice(0, -1).flatMap((a, i) => armsOf(a, ns[i + 1]))}
          layer="handles"
          zoom={zoom}
        />
      )}
      {shown("nodes") && <NodeDots nodes={ns} />}
    </g>
  );
}
