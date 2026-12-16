import { type CubicNode, decimalsFor, type OutlineNode, writeCurve, writeOutline } from "rescrawl";
import { type ArcKey, nodeArcs } from "./arcKeys";
import { bezierOf, lengthOf } from "./bezier";
import { boiled, DRAWINGS } from "./boil";
import { type Box, union } from "./box";
import {
  cycleKeys,
  type DarkColors,
  type ExportOptions,
  type Placement,
  placement,
  type Timeline,
  timeline,
  type Timing,
  timing,
} from "./exportPlan";
import { boxOf, lineOf, outlineOf } from "./ink";
import type { Stroke } from "./stroke";
import { type InkRun, inkRuns, type Noise, SEED, SHIFT_X, SHIFT_Y } from "./texture";
import { clamp, type XY } from "./math";

// `preview`, `previewDark`: without reduced motion
// and with dark rules left out or applied
// `width`, `height`: output px
// `finest`: most natural decimals of any stroke
// `duration`: ms of one cycle, 0 when still
// `timeline`: null when still
export type Exported = {
  svg: string;
  preview: string;
  previewDark: string;
  width: number;
  height: number;
  finest: number;
  duration: number;
  timeline: Timeline | null;
};

// output px, the mask's soft edge past the outline
const MASK_PAD = 2;

export function exportSvg(strokes: Stroke[], o: ExportOptions): Exported {
  const boils = o.play === "boil";
  const versions = boils ? boiled(strokes, o.boilAmount) : [strokes];
  const fit = placement(versions.flat(), o);
  const t = timing(strokes, o);
  const method = boils || o.play === "none" ? null : o.method;
  const ghost = method != null && o.ghost > 0;
  const cycle = Math.round((1000 * DRAWINGS) / o.boilSpeed);
  const drawings = versions.map((v, k) =>
    drawingOf(v, o, { fit, t, method, ghost, seed: SEED + k, turn: boils ? { k, cycle } : null }),
  );
  // pen strokes with a ghost are uses
  const selector = ghost ? "mask path, use:not([mask])" : "path";

  const backdrop =
    o.background != null || (o.dark != null && o.dark.background != null)
      ? [element("rect", [`width="100%"`, `height="100%"`, `fill="${o.background ?? "none"}"`])]
      : [];
  const body = [...backdrop, ...drawings.map((d) => d.content)].map((e) => e.replace(/^/gm, "  "));
  const dark = o.dark == null ? [] : darkRules(strokes, o, o.dark);
  // `still`: with the reduced motion rules
  // `scheme`: "auto" follows the viewer's
  function head(still: boolean, scheme: "auto" | "light" | "dark"): string[] {
    const rules = [
      ...(method === "css" ? cssAnimation(t, o, selector) : []),
      ...(method && still && o.respectReducedMotion ? reducedMotion(method, selector) : []),
      ...(boils && still && o.respectReducedMotion ? STILL_BOIL : []),
      ...(scheme === "auto" ? media("prefers-color-scheme: dark", dark) : []),
      ...(scheme === "dark" ? dark : []),
    ];
    if (rules.length === 0) return [];
    return ["  <style>", ...rules.map((r) => `    ${r}`), "  </style>"];
  }
  const page = (still: boolean, scheme: "auto" | "light" | "dark") =>
    [
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${num(o.width)} ${num(o.height)}" width="${num(o.width)}" height="${num(o.height)}">`,
      ...head(still, scheme),
      ...body,
      "</svg>",
      "",
    ].join("\n");
  return {
    svg: page(true, "auto"),
    preview: page(false, "light"),
    previewDark: page(false, "dark"),
    width: o.width,
    height: o.height,
    finest: Math.max(...drawings.map((d) => d.finest)),
    duration: method ? t.playTime : boils ? cycle : 0,
    timeline: method ? timeline(t, o.speed) : null,
  };
}

// `seed`: of its textures' noise
// `turn`: when a boil shows it, `cycle` is ms
type DrawingOptions = {
  fit: Placement;
  t: Timing;
  method: "smil" | "css" | null;
  ghost: boolean;
  seed: number;
  turn: { k: number; cycle: number } | null;
};

// the group that draws `strokes`
// `finest`: as in Exported
function drawingOf(
  strokes: Stroke[],
  o: ExportOptions,
  { fit, t, method, ghost, seed, turn }: DrawingOptions,
): { content: string; finest: number } {
  const curves = strokes.map(lineOf);
  // noise is fixed to the origin, so a textured file
  // keeps the drawing's and a group moves the ink
  const textured = strokes.some((s) => s.texture != null);
  const place = !textured ? fit : { ...fit, dx: 0, dy: 0 };
  // a coarser tolerance in output px needs a coarser grid
  const natural = curves.map((c) => decimalsFor(c.tolerance * place.scale));
  const decimals = natural.map((n) => Math.min(o.precision ?? n, n));
  const timeDecimals = keyTimeDecimals(t.playTime, o.timingTolerance);

  // attributes and children that draw a line
  // along as `keys` say, `length` in output px
  // CSS also needs pathLength="1" on the path
  function animation(i: number, length: number, keys: ArcKey[]): [string[], string[]] {
    const grid = 10 ** decimals[i];
    if (method === "css") {
      // steps of at most one grid step
      const drawnDecimals = splitDecimals(length * grid);
      // erased to past the end, or rounding would
      // leave a dot there
      const reached = (s: number) => (s === 2 ? "2.01" : fixed(s, drawnDecimals));
      const points = keys.map(
        (k) => `${reached(k.s)} ${fixed((100 * k.t) / t.cycle, Math.max(0, timeDecimals - 2))}%`,
      );
      return [[`style="animation-timing-function: linear(${dedupe(points).join(", ")})"`], []];
    }
    // the dash covers the path, the gap is twice that
    // offset by the dash hides it, offset 0 shows it,
    // and on to minus the dash erases it
    // on the grid, or rounding down would show a dot
    const dash = Math.ceil((length + 0.1) * grid) / grid;
    const pairs = dedupe(
      keys.map(
        (k) => `${fixed(dash * (1 - k.s), decimals[i])};${fixed(k.t / t.cycle, timeDecimals)}`,
      ),
    );
    const animate = element("animate", [
      `attributeName="stroke-dashoffset"`,
      `values="${pairs.map((p) => p.split(";")[0]).join(";")}"`,
      `keyTimes="${pairs.map((p) => p.split(";")[1]).join(";")}"`,
      `dur="${t.playTime}ms"`,
      ...(o.play === "loop" ? [`repeatCount="indefinite"`] : []),
      `fill="freeze"`,
    ]);
    return [
      [`stroke-dasharray="${fixed(dash, decimals[i])} ${fixed(2 * dash, decimals[i])}"`],
      [animate],
    ];
  }
  const pathLength = method === "css" ? [`pathLength="1"`] : [];

  // pen strokes, none for a brush
  const lines = curves.map((c, i) =>
    strokes[i].widths == null ? pathData(c, decimals[i], place) : null,
  );
  // a brush fills pieces, each uncovered by a mask
  // drawn along the piece's centerline
  // cut where a mask, reaching past the stroke by
  // MASK_PAD / 2, would touch a later stretch
  // none for the pen
  const cut = strokes.map((s) => outlineOf(s, s.size + MASK_PAD / (2 * place.scale)));
  const pieces = cut.map((outline) => outline?.shapes ?? []);
  // masks and filters
  const defs: string[] = [];
  const outlines = pieces.map((ps, i) =>
    ps.map((p) => {
      const shapes = [{ ...p, nodes: p.nodes.map(placeNode(place)) }];
      return writeOutline({ shapes, tolerance: curves[i].tolerance * place.scale }, decimals[i]);
    }),
  );
  // strokes under one filter, or plain ones
  // a still has the canvas's filters; when animated, a
  // change redraws all a filter covers, so each stroke
  // has one
  const sets: InkRun[] = [];
  for (const { noise, members } of inkRuns(strokes, place.scale)) {
    const last = sets[sets.length - 1];
    if (noise == null && last != null && last.noise == null) last.members.push(...members);
    else if (noise == null || method == null) sets.push({ noise, members });
    else sets.push(...members.map((i) => ({ noise, members: [i] })));
  }
  const filters = sets.map(({ noise, members }) => {
    const ink = union(members.map((i) => boxOf(strokes[i])));
    return noise && textureFilter(noise, ink, place.scale, seed);
  });
  // ids differ between drawings on one page
  const prefix = `m${hash([...lines.map((l) => l?.d), ...outlines.flat(), ...filters.flat(2)].join(""))}-`;
  let ids = 0;

  // `own`: attributes not set by a group
  // with a ghost, the paths go in it
  // and the ink uses them
  function draw(i: number, own: string[]) {
    const out = { ghost: [] as string[], ink: [] as string[] };
    function add(path: string[], ink: string[] = [], children: string[] = []) {
      if (!ghost) {
        out.ink.push(element("path", [...path, ...ink], children));
        return;
      }
      const id = prefix + ids++;
      out.ghost.push(element("path", [`id="${id}"`, ...path]));
      out.ink.push(element("use", [`href="#${id}"`, ...ink], children));
    }

    const line = lines[i];
    if (line != null) {
      const path = [`d="${line.d}"`, ...own];
      if (method == null) add(path);
      else add([...path, ...pathLength], ...animation(i, line.length, cycleKeys(t, i)));
      return out;
    }
    const curve = curves[i];
    const ends = nodeFractions(curve.nodes);
    const keys = cycleKeys(t, i);
    const maskPaint = [
      `stroke="white"`,
      `stroke-width="${num(strokes[i].size * place.scale + MASK_PAD)}"`,
    ];
    pieces[i].forEach((p, j) => {
      const path = [`d="${outlines[i][j]}"`, ...own];
      if (method == null) return add(path);
      const id = prefix + ids++;
      // one piece draws as the stroke does
      const share = pieces[i].length === 1 ? keys : pieceKeys(keys, ends[p.from], ends[p.to]);
      const nodes = curve.nodes.slice(p.from, p.to + 1);
      const { d, length } = pathData({ nodes, tolerance: curve.tolerance }, decimals[i], place);
      const [attributes, children] = animation(i, length, share);
      const centerline = element(
        "path",
        [`d="${d}"`, ...maskPaint, ...pathLength, ...attributes],
        children,
      );
      defs.push(element("mask", [`id="${id}"`], [centerline]));
      add(path, [`mask="url(#${id})"`]);
    });
    return out;
  }

  // group neighbors painted alike
  // others would change the paint order
  const color = (s: Stroke) => o.colors[s.color] ?? s.color;
  const paint = (s: Stroke) =>
    s.widths == null
      ? [`stroke="${color(s)}"`, `stroke-width="${num(s.size * place.scale)}"`]
      : [`fill="${color(s)}"`];
  const under: string[] = [];
  const body: string[] = [];
  sets.forEach(({ members }, n) => {
    const runs: number[][] = [];
    for (const i of members) {
      const run = runs[runs.length - 1];
      if (run != null && paint(strokes[run[0]]).join() === paint(strokes[i]).join()) run.push(i);
      else runs.push([i]);
    }
    const set = { ghost: [] as string[], ink: [] as string[] };
    for (const run of runs) {
      const own = paint(strokes[run[0]]);
      const alone = run.length === 1 && pieces[run[0]].length <= 1;
      const drawn = run.map((i) => draw(i, alone ? own : []));
      const group = (parts: string[]) => (alone ? parts : [element("g", own, parts)]);
      if (ghost) set.ghost.push(...group(drawn.flatMap((d) => d.ghost)));
      set.ink.push(...group(drawn.flatMap((d) => d.ink)));
    }
    const filter = filters[n];
    if (filter == null) {
      under.push(...set.ghost);
      body.push(...set.ink);
      return;
    }
    const id = prefix + ids++;
    const [attributes, children] = filter;
    defs.push(element("filter", [`id="${id}"`, ...attributes], children));
    const url = [`filter="url(#${id})"`];
    if (ghost) under.push(element("g", url, set.ghost));
    body.push(element("g", url, set.ink));
  });
  // one group, so overlaps don't darken
  const ghostGroup = ghost ? [element("g", [`opacity="${num(o.ghost)}"`], under)] : [];
  const content = element(
    "g",
    [
      `fill="none"`,
      `stroke-linecap="round"`,
      `stroke-linejoin="round"`,
      ...(!textured ? [] : [`transform="translate(${num(fit.dx)} ${num(fit.dy)})"`]),
      ...(turn == null ? [] : [`display="${shownAt(turn.k, 0)}"`]),
    ],
    [
      ...(turn == null ? [] : [turnOf(turn)]),
      ...(defs.length > 0 ? [element("defs", [], defs)] : []),
      ...ghostGroup,
      ...body,
    ],
  );
  return { content, finest: Math.max(0, ...natural) };
}

// CSS overrides the attributes it selects
// the pen strokes, the brush fills
// colors exported alike share the first one's rule
function darkRules(strokes: Stroke[], o: ExportOptions, dark: DarkColors): string[] {
  const rules: string[] = [];
  if (dark.background !== o.background)
    rules.push("rect {", `  fill: ${dark.background ?? "none"};`, "}");
  const done = new Set<string>();
  for (const { widths, color } of strokes) {
    const paint = widths == null ? "stroke" : "fill";
    const lightColor = o.colors[color] ?? color;
    const darkColor = dark.colors[color] ?? lightColor;
    const key = `${paint} ${lightColor}`;
    if (done.has(key) || darkColor === lightColor) continue;
    done.add(key);
    rules.push(`[${paint}="${lightColor}"] {`, `  ${paint}: ${darkColor};`, "}");
  }
  return rules;
}

const media = (query: string, rules: string[]) =>
  rules.length === 0 ? [] : [`@media (${query}) {`, ...rules.map((r) => `  ${r}`), "}"];

// a piece's share of a stroke's keys
// `a`, `b`: where it starts and ends, as fractions
// of the stroke, from nodeFractions
function pieceKeys(keys: ArcKey[], a: number, b: number): ArcKey[] {
  const part = (s: number) => (b > a ? clamp((s - a) / (b - a), 0, 1) : s > a ? 1 : 0);
  // past 1, the erase reaches the piece as drawing did
  const share = (s: number) => (s <= 1 ? part(s) : 1 + part(s - 1));
  const out: ArcKey[] = [];
  keys.forEach((k, i) => {
    const prev = keys[i - 1];
    // a key where the stroke passes each end
    if (prev != null && prev.s !== k.s) {
      const passed = [a, b, 1 + a, 1 + b]
        .map((e) => (e - prev.s) / (k.s - prev.s))
        .filter((u) => u > 0 && u < 1)
        .sort((u, v) => u - v);
      for (const u of passed) {
        out.push({ t: prev.t + u * (k.t - prev.t), s: share(prev.s + u * (k.s - prev.s)) });
      }
    }
    out.push({ t: k.t, s: share(k.s) });
  });
  // a run of equal keys needs only its ends
  return out.filter((k, i) => !(out[i - 1]?.s === k.s && out[i + 1]?.s === k.s));
}

// how far along the stroke each node is, 0 to 1
function nodeFractions(nodes: CubicNode[]): number[] {
  const at = nodeArcs(nodes);
  const total = at[at.length - 1];
  // a dot has no length
  return at.map((s) => (total > 0 ? s / total : 0));
}

// attributes and children of the canvas's filter,
// in output px, around `ink`, drawing px
function textureFilter(noise: Noise, ink: Box, scale: number, seed: number): [string[], string[]] {
  const shift = noise.shift * scale;
  // out a px for antialiasing and rounded paths
  const x = Math.floor(ink.x0 * scale - shift) - 1;
  const y = Math.floor(ink.y0 * scale - shift) - 1;
  const width = Math.ceil(ink.x1 * scale + shift) + 1 - x;
  const height = Math.ceil(ink.y1 * scale + shift) + 1 - y;
  return [
    [
      `filterUnits="userSpaceOnUse"`,
      `x="${x}"`,
      `y="${y}"`,
      `width="${width}"`,
      `height="${height}"`,
      `color-interpolation-filters="sRGB"`,
    ],
    [
      element("feTurbulence", [
        `type="fractalNoise"`,
        `baseFrequency="${Number((1 / (noise.size * scale)).toPrecision(6))}"`,
        `numOctaves="${noise.octaves}"`,
        `seed="${seed}"`,
      ]),
      element("feDisplacementMap", [
        `in="SourceGraphic"`,
        `scale="${num(2 * shift)}"`,
        `xChannelSelector="${SHIFT_X}"`,
        `yChannelSelector="${SHIFT_Y}"`,
      ]),
    ],
  ];
}

// FNV-1a, in base 36
function hash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(36);
}

const placeNode =
  ({ scale, dx, dy }: Placement) =>
  <T extends OutlineNode>(n: T): T => ({
    ...n,
    x: n.x * scale + dx,
    y: n.y * scale + dy,
    c1x: n.c1x * scale + dx,
    c1y: n.c1y * scale + dy,
    c2x: n.c2x * scale + dx,
    c2y: n.c2y * scale + dy,
  });

// output px
// length is of the rounded path
function pathData(
  { nodes, tolerance }: { nodes: CubicNode[]; tolerance: number },
  decimals: number,
  place: Placement,
) {
  const { scale, dx, dy } = place;
  const k = Math.pow(10, decimals);
  const at = ({ x, y }: XY): XY => ({
    x: Math.round((x * scale + dx) * k) / k,
    y: Math.round((y * scale + dy) * k) / k,
  });
  // animates like other paths
  // round caps draw the dot
  if (nodes.length === 1) {
    const { x, y } = at(nodes[0]);
    return { d: `M${x} ${y}h.01`, length: 0.01 };
  }
  let length = 0;
  for (let j = 1; j < nodes.length; j++) {
    const [a, b, c, d] = bezierOf(nodes[j - 1], nodes[j]);
    length += lengthOf([at(a), at(b), at(c), at(d)]);
  }
  const placed = { nodes: nodes.map(placeNode(place)), tolerance: tolerance * scale };
  return { d: writeCurve(placed, decimals), length };
}

// lines that `selector` picks play the same keyframes
// linear() easing sets the timing
// pathLength="1", offset 1 hides, offset 0 shows
// easing past 1 takes the offset below 0, to erase
function cssAnimation(t: Timing, o: ExportOptions, selector: string): string[] {
  return [
    "@keyframes draw {",
    "  from {",
    "    stroke-dashoffset: 1px;",
    "  }",
    "  to {",
    "    stroke-dashoffset: 0px;",
    "  }",
    "}",
    `${selector} {`,
    "  stroke-dasharray: 1 2;",
    `  animation: draw ${t.playTime}ms linear ${o.play === "loop" ? "infinite" : "forwards"};`,
    "}",
  ];
}

// a boil's drawing `k` is on show in turn `j`
const shownAt = (k: number, j: number) => (k === j ? "inline" : "none");

function turnOf({ k, cycle }: { k: number; cycle: number }): string {
  const turns = Array.from({ length: DRAWINGS }, (_, j) => shownAt(k, j));
  return element("animate", [
    `attributeName="display"`,
    `values="${turns.join(";")}"`,
    `calcMode="discrete"`,
    `dur="${cycle}ms"`,
    `repeatCount="indefinite"`,
  ]);
}

// the first drawing
const STILL_BOIL = media("prefers-reduced-motion: reduce", [
  `[display="none"] {`,
  "  display: none !important;",
  "}",
  `[display="inline"] {`,
  "  display: inline !important;",
  "}",
]);

// shows the drawing finished
// !important beats SMIL's animated values
function reducedMotion(method: "smil" | "css", selector: string): string[] {
  const rules =
    method === "css"
      ? [`${selector} {`, "  animation: none;", "}"]
      : [`${selector} {`, "  stroke-dashoffset: 0 !important;", "}"];
  return media("prefers-reduced-motion: reduce", rules);
}

const num = (n: number) => String(Math.round(n * 100) / 100);

// no trailing zeros, no exponent
const fixed = (n: number, d: number) =>
  n
    .toFixed(d)
    .replace(/(\.\d*?)0+$/, "$1")
    .replace(/\.$/, "")
    .replace(/^-0$/, "0");

// read as f32 in Chromium and Firefox
const MAX_DECIMALS = 7;
const TIME_GRID = 0.2; // multiple of the timing tolerance
const FINEST_TIME = 1; // ms, when the tolerance is 0 or "constant"

// to split 1 into at least `steps` steps
const splitDecimals = (steps: number) => clamp(Math.ceil(Math.log10(steps)), 0, MAX_DECIMALS);

function keyTimeDecimals(playTime: number, tolerance: number | "constant"): number {
  const coarse = tolerance !== "constant" && tolerance > 0;
  return splitDecimals(playTime / (coarse ? TIME_GRID * tolerance : FINEST_TIME));
}

// keys can round to the same text
const dedupe = (keys: string[]) => keys.filter((k, i) => k !== keys[i - 1]);

// one attribute per line past 80 columns
function element(name: string, attributes: string[], children: string[] = []): string {
  const inline = [`<${name}`, ...attributes].join(" ");
  const fits = inline.length + 3 <= 80;
  const open = fits ? inline : [`<${name}`, ...attributes.map((a) => `  ${a}`)].join("\n");
  if (children.length === 0) return open + (fits ? " />" : "\n/>");
  const inner = children.map((c) => c.replace(/^/gm, "  ")).join("\n");
  return `${open}${fits ? ">" : "\n>"}\n${inner}\n</${name}>`;
}
