// Draws rescrawl_steps.svg from rescrawl_steps.scrawl
import { readFileSync, writeFileSync } from "node:fs";
import {
  type CubicNode,
  type Curve,
  makeFitCurve,
  makeOutlineCurve,
  type Outline,
  OUTLINE_DEFAULTS,
  type Point,
  startCurve,
  writeCurve,
  writeOutline,
} from "rescrawl";

const DIR = new URL("./", import.meta.url);
const NAME = "rescrawl_steps";

// strokes in the app's format,
// see website/src/scrawl.ts
const lines = readFileSync(new URL(`${NAME}.scrawl`, DIR), "utf8")
  .split("\n")
  .filter((l) => l.trim() !== "");
const header = lines.find((l) => l.startsWith("#") && l.includes("=")) ?? "";
const setting = (key: string) => new RegExp(`\\b${key}=(\\S+)`).exec(header)?.[1];
const size = Number(setting("size") ?? 16);
const zoom = Number(setting("zoom") ?? 1);
const pen = setting("pointer") === "pen";

const recorded = lines
  .filter((l) => !l.startsWith("#") && !l.startsWith("~"))
  .map((line) => {
    const at = { x: 0, y: 0, t: 0, p: 0 };
    return line.split(";").map((token): Point => {
      const [dx, dy, dt, dp] = token.split(",").map(Number);
      at.x += dx;
      at.y += dy;
      at.t += dt;
      if (dp == null) return { x: at.x, y: at.y, t: at.t };
      at.p += dp;
      return { ...at };
    });
  });

// ms from the first stroke's start, longer gaps
// between strokes cut to MAX_PAUSE
const MAX_PAUSE = 300;
let shift = recorded[0][0].t;
let drawn = shift;
const strokes = recorded.map((points) => {
  shift += Math.max(0, points[0].t - drawn - MAX_PAUSE);
  drawn = Math.max(drawn, points[points.length - 1].t);
  return points.map((p) => ({ ...p, t: p.t - shift }));
});
const points = strokes.flat();
const tEnd = Math.max(...points.map((p) => p.t));

// the app's default knobs: a pen's own pressure,
// else from speed
const outliner = makeOutlineCurve(
  {
    minSize: (size * OUTLINE_DEFAULTS.minSize) / OUTLINE_DEFAULTS.maxSize,
    maxSize: size,
  },
  pen ? undefined : {},
);

// the app's live loop: a fit each 60 Hz frame with
// the points in by then, and the end on pointer up,
// whose point repeats the last at its time
type Frame = { t: number; curve: Curve; outline: Outline };
const fits = strokes.map((points) => {
  const live = startCurve(makeFitCurve({ zoom }), outliner);
  const t0 = points[0].t;
  const t1 = points[points.length - 1].t;
  const frames: Frame[] = [];
  for (let k = 0; t0 + (k * 1000) / 60 < t1; k++) {
    const t = t0 + (k * 1000) / 60;
    frames.push({
      t,
      ...live.draw(
        points.filter((p) => p.t <= t),
        t,
      ),
    });
  }
  frames.push({ t: t1, ...live.end(points) });
  return frames;
});
const finished = fits.map((frames) => frames[frames.length - 1]);

// the finished ink's bounds, drawing px
const edgeNodes = finished.flatMap(({ outline }) => outline.shapes.flatMap((s) => s.nodes));
const x0 = Math.min(...edgeNodes.map((n) => n.x));
const y0 = Math.min(...edgeNodes.map((n) => n.y));
const x1 = Math.max(...edgeNodes.map((n) => n.x));
const y1 = Math.max(...edgeNodes.map((n) => n.y));

// figure px, the width of a GitHub README's column
const WIDTH = 830;
const PAD = 20;
const TOP = 60; // room for the steps' labels
const s = (WIDTH - 2 * PAD) / (x1 - x0);
const tx = PAD - x0 * s;
const ty = TOP - y0 * s;
const HEIGHT = TOP + (y1 - y0) * s + PAD;
const f = (n: number) => +n.toFixed(1);
// for paths in drawing px, and their figure px width
const place = `transform="matrix(${+s.toFixed(4)} 0 0 ${+s.toFixed(4)} ${f(tx)} ${f(ty)})"`;
const width = (px: number) => `stroke-width="${+(px / s).toFixed(4)}"`;

// ms of the loop, each step plays as drawn, and the
// step before it again, dimmed, in sync
// a finished step holds, then fades before the next
const HOLD = 300;
const FADE = 300;
const GONE = tEnd + HOLD + FADE; // from a step's start
const P0 = 400; // points arrive
const C0 = P0 + GONE + 100; // live centerline
const O0 = C0 + GONE + 100; // live outline
const L0 = O0 + GONE + 100; // fill
const E0 = L0 + tEnd + 2500; // the fill fades
const E1 = E0 + 500;
const LOOP = Math.round(E1 + 300);
const keyTime = (ms: number) => +(ms / LOOP).toFixed(5);

// transforms here are translations
function animate(attribute: string, keys: [number, number | string][], discrete = false) {
  const ks = [...keys];
  if (ks[0][0] !== 0) ks.unshift([0, ks[0][1]]);
  if (!discrete && ks[ks.length - 1][0] !== LOOP) ks.push([LOOP, ks[ks.length - 1][1]]);
  const element = attribute === "transform" ? `animateTransform type="translate"` : "animate";
  return (
    `<${element} attributeName="${attribute}"${discrete ? ` calcMode="discrete"` : ""}` +
    ` dur="${LOOP}ms" repeatCount="indefinite"` +
    ` keyTimes="${ks.map(([ms]) => keyTime(ms)).join(";")}"` +
    ` values="${ks.map(([, v]) => v).join(";")}"/>`
  );
}

// a layer's opacity, `level` in each step it plays,
// from the step's start till it fades
const playing = (steps: [number, number][]) =>
  animate("opacity", [
    [0, 0],
    ...steps.flatMap(([start, level]): [number, number][] => [
      [start, 0],
      [start, level],
      [start + tEnd + HOLD, level],
      [start + GONE, 0],
    ]),
  ]);

// a slot is a segment, node or shape, with keys in
// the frames its value changes
// `starts`: of the steps it plays in
// `valuesOf`: a frame's values by slot
function slots(
  starts: number[],
  frames: Frame[],
  valuesOf: (frame: Frame) => string[],
  empty: string,
): [number, string][][] {
  const perFrame = frames.map(valuesOf);
  const count = Math.max(...perFrame.map((vs) => vs.length));
  return Array.from({ length: count }, (_, j) => {
    const keys: [number, string][] = [[0, empty]];
    for (const start of starts) {
      perFrame.forEach((vs, i) => {
        const v = vs[j] ?? empty;
        if (v !== keys[keys.length - 1][1]) keys.push([start + frames[i].t, v]);
      });
      keys.push([start + GONE, empty]);
    }
    return keys;
  });
}

// a path per slot, its d swapped
const EMPTY = "M0 0";
const paths = (
  attributes: string,
  starts: number[],
  frames: Frame[],
  dsOf: (frame: Frame) => string[],
) =>
  slots(starts, frames, dsOf, EMPTY)
    .map((keys) => `<path ${attributes} d="${EMPTY}">${animate("d", keys, true)}</path>`)
    .join("");

// path data in drawing px, where the points are on
// a grid of 2 decimals
const nums = (...ns: number[]) =>
  ns
    .map((n) => +n.toFixed(2))
    .join(" ")
    .replaceAll(" -", "-");

// the points in groups of 50 ms, as drawn
const GROUP_MS = 50;
let dots = "";
for (let i = 0; i < points.length;) {
  const group = Math.floor(points[i].t / GROUP_MS);
  let j = i;
  while (j < points.length && Math.floor(points[j].t / GROUP_MS) === group) j++;
  const d = points
    .slice(i, j)
    .map((p, k, ps) =>
      k === 0 ? `M${nums(p.x, p.y)}h0` : `m${nums(p.x - ps[k - 1].x, p.y - ps[k - 1].y)}h0`,
    )
    .join("");
  const shown = animate(
    "opacity",
    [
      [0, 0],
      ...[P0, C0].flatMap((start): [number, number][] => [
        [start + points[i].t, 1],
        [start + GONE, 0],
      ]),
    ],
    true,
  );
  dots += `<g opacity="0">${shown}<path class="pt" d="${d}"/></g>`;
  i = j;
}
// dimmed under the centerline
const dotsFade = playing([
  [P0, 1],
  [C0, 0.35],
]);

// the centerline's segments, drawn scaled
const segments = ({ curve: { nodes, tolerance } }: Frame) =>
  nodes.slice(1).map((b, k) => writeCurve({ nodes: [nodes[k], b], tolerance }));
const centerline = fits.map((frames) => paths(`class="cl"`, [C0, O0], frames, segments)).join("");
// and its nodes, hollow, corners square, like the
// app's node editing, each moved to its place, off
// the figure when empty
const R = 3.5;
const RING = `M${-R} 0a${R} ${R} 0 1 0 ${2 * R} 0a${R} ${R} 0 1 0 ${-2 * R} 0z`;
const SQUARE = `M${-R} ${-R}h${2 * R}v${2 * R}h${-2 * R}z`;
const AWAY = `${-2 * R} ${-2 * R}`;
const nodesOf = (frames: Frame[], corner: boolean) =>
  slots(
    [C0, O0],
    frames,
    ({ curve }) =>
      curve.nodes
        .filter((n) => n.corner === corner)
        .map((n) => `${f(n.x * s + tx)} ${f(n.y * s + ty)}`),
    AWAY,
  )
    .map(
      (keys) =>
        `<path class="nd" d="${corner ? SQUARE : RING}" transform="translate(${AWAY})">` +
        `${animate("transform", keys, true)}</path>`,
    )
    .join("");
const rings = fits.map((frames) => nodesOf(frames, false) + nodesOf(frames, true)).join("");
// dimmed under the outline
const centerlineFade = playing([
  [C0, 1],
  [O0, 0.35],
]);

// the outline's edge, a closed shape per run between
// corners, drawn scaled
const shapes = ({ outline }: Frame) =>
  outline.shapes.map((shape) => writeOutline({ shapes: [shape], tolerance: outline.tolerance }));
const edge = fits.map((frames) => paths(`class="ol"`, [O0], frames, shapes)).join("");
// gone before the fill
const edgeFade = playing([[O0, 1]]);

// the fill in pieces, each uncovered by a mask along
// its centerline, like the app's SVG export
// cut where a mask, reaching MASK_PAD / 2 past the
// stroke, would touch a later stretch
const MASK_PAD = 2; // figure px
let masks = "";
let fill = "";
finished.forEach(({ curve }, i) => {
  outliner(curve, size + MASK_PAD / (2 * s)).shapes.forEach((piece, j) => {
    const nodes = curve.nodes.slice(piece.from, piece.to + 1);
    // offset 1 hides a path of pathLength 1, 0 shows it
    const keys = drawKeys(nodes).map(([t, share]): [number, number] => [
      L0 + t,
      +(1 - share).toFixed(4),
    ]);
    const id = `fill${i}-${j}`;
    masks +=
      `<mask id="${id}"><path class="uncover" stroke="#fff"` +
      ` stroke-width="${+(size + MASK_PAD / s).toFixed(2)}" pathLength="1" stroke-dasharray="1 2"` +
      ` d="${writeCurve({ nodes, tolerance: curve.tolerance })}">` +
      `${animate("stroke-dashoffset", [[0, 1], ...keys])}</path></mask>`;
    fill += `<path mask="url(#${id})" d="${writeOutline({ shapes: [piece], tolerance: curve.tolerance })}"/>`;
  });
});
const fillFade = animate("opacity", [
  [E0, 1],
  [E1, 0],
]);

// ms and the share of the nodes' length drawn by
// then: where the pen reached each node and where it
// left, as website/src/arcKeys.ts keys them
function drawKeys(nodes: CubicNode[]): [number, number][] {
  // 16 chords a segment, near enough here
  const at = [0];
  for (let i = 1; i < nodes.length; i++) {
    const a = nodes[i - 1];
    const b = nodes[i];
    let length = 0;
    let [x, y] = [a.x, a.y];
    for (let k = 1; k <= 16; k++) {
      const u = k / 16;
      const v = 1 - u;
      const nx = v * v * v * a.x + 3 * v * v * u * a.c1x + 3 * v * u * u * a.c2x + u * u * u * b.x;
      const ny = v * v * v * a.y + 3 * v * v * u * a.c1y + 3 * v * u * u * a.c2y + u * u * u * b.y;
      length += Math.hypot(nx - x, ny - y);
      [x, y] = [nx, ny];
    }
    at.push(at[i - 1] + length);
  }
  const total = at[at.length - 1];
  const keys: [number, number][] = [];
  let t = -Infinity;
  nodes.forEach((n, i) => {
    // a dot shows whole
    const share = total > 0 ? at[i] / total : 1;
    t = Math.max(t, n.tStart);
    keys.push([t, share]);
    if (n.tEnd > t) {
      t = n.tEnd;
      keys.push([t, share]);
    }
  });
  return keys;
}

// the steps in a row, the one playing highlighted
const sum = (of: (f: Frame) => number) => finished.reduce((n, f) => n + of(f), 0);
const STEPS: [string, string, number][] = [
  ["Live points", `${points.length} from a ${setting("pointer") ?? "pointer"}`, P0],
  ["Fitted centerline", `${sum((f) => f.curve.nodes.length)} nodes`, C0],
  ["Widened outline", `${sum((f) => f.outline.shapes.length)} shapes`, O0],
  ["Finalized SVG", "Masked stroke animation", L0],
];
const DIM = 0.3;
const labels = STEPS.map(([title, sub, start], i) => {
  const x = f(PAD + ((i + 0.5) * (WIDTH - 2 * PAD)) / STEPS.length);
  const end = STEPS[i + 1]?.[2] ?? E1;
  const highlight = animate("opacity", [
    [0, DIM],
    [start - 150, DIM],
    [start, 1],
    [end - 150, 1],
    [end, DIM],
  ]);
  return (
    `<g class="step">${highlight}<text class="lbl" x="${x}" y="20">${title}</text>` +
    `<text class="sub" x="${x}" y="38">${sub}</text></g>`
  );
});

// colors for light and dark, and with reduced
// motion, the fill and all the labels
const STYLE = `<style>
.step{font:14px system-ui,-apple-system,"Segoe UI",sans-serif;text-anchor:middle}
.lbl{font-weight:600;fill:#1f2328}
.sub{fill:#59636e}
.ink{fill:#1d1a17}
.pt{stroke:#ef4444}
.cl{stroke:#2563eb}
.nd{stroke:#2563eb;stroke-width:1.5}
.ol{stroke:#0d9488}
@media (prefers-color-scheme:dark){
.lbl{fill:#f0f6fc}.sub{fill:#9198a1}.ink{fill:#f6f3ed}
.cl,.nd{stroke:#4c8dff}.ol{stroke:#2dd4bf}
}
@media (prefers-reduced-motion:reduce){
.moving{opacity:0!important}.fill,.step{opacity:1!important}
.uncover{stroke-dashoffset:0!important}
}</style>`;

// the points over the centerline, which would
// cover them
const svg =
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${f(HEIGHT)}">${STYLE}` +
  `<g fill="none" stroke-linecap="round" stroke-linejoin="round">` +
  `<defs>${masks}</defs>` +
  `<g class="moving">${centerlineFade}<g ${place} ${width(1.5)}>${centerline}</g>${rings}</g>` +
  `<g class="moving" ${place} ${width(1.5)}>${edgeFade}${edge}</g>` +
  `<g class="moving" ${place} ${width(3)}>${dotsFade}${dots}</g>` +
  `<g class="ink fill" ${place}>${fillFade}${fill}</g>` +
  labels.join("") +
  `</g></svg>`;
const out = new URL(`${NAME}.svg`, DIR);
writeFileSync(out, svg);
const frameCount = fits.reduce((n, frames) => n + frames.length, 0);
console.log(`${out.pathname}: ${frameCount} frames, ${(svg.length / 1024).toFixed(0)} KB`);
