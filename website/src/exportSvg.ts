import { type CubicNode, decimalsFor, type OutlineNode, writeCurve, writeOutline } from "rescrawl";
import { type ArcKey, arcKeys, cubicLength, nodeArcs, simplifyArcKeys } from "./arcKeys";
import { inkBox, union } from "./bounds";
import { type Displacement, MIN_SHIFT_PX, octavesAt, SEED } from "./components/textures";
import { lineOf, outlineOf } from "./ink";
import { pauseOffsets, type Stroke, strokeEnd, strokeStart } from "./stroke";
import { clamp } from "./math";

// `maxPause`: real ms, longer gaps are cut to it
// `width`, `height`: output px, also the view box
// `margin`: minimum output px around the ink
// `delay`: ms before the first stroke, each loop
// `speed`: relative to how it was drawn
// `hold`: ms a loop shows the finished drawing
// `reset`: ms a loop takes to play backwards
// `ghost`: opacity of the drawing under the ink
// `timingTolerance`: ms a stroke may stray from its timing
// "constant" plays each stroke at constant speed
// `method`: "smil" plays in older browsers
// "css" needs the linear() easing function
// `background`: null is transparent
// `colors`: keyed by drawn color, missing keeps it
// `dark`: for prefers-color-scheme, null adds no rule
// `precision`: max decimals, null is natural
// `texture`: noise that moves the ink, as on the
// canvas, null is plain
export type ExportOptions = {
  maxPause: number;
  width: number;
  height: number;
  margin: number;
  play: "none" | "once" | "loop";
  delay: number;
  speed: number;
  hold: number;
  reset: number;
  ghost: number;
  timingTolerance: number | "constant";
  method: "smil" | "css";
  respectReducedMotion: boolean;
  background: string | null;
  colors: Record<string, string>;
  dark: DarkColors | null;
  precision: number | null;
  texture: Displacement | null;
};
export type DarkColors = { background: string | null; colors: Record<string, string> };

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

// ms of playback
// `delay`, `drawing`, `hold`, `reset`: the phases
// of one cycle, in order
export type Timeline = {
  delay: number;
  drawing: number;
  hold: number;
  reset: number;
};

// output px, the mask's soft edge past the outline
const MASK_PAD = 2;
const MIN_MARGIN = 0.5; // avoid cutoff at any precision

export function exportSvg(strokes: Stroke[], o: ExportOptions): Exported {
  const curves = strokes.map(lineOf);
  const { texture } = o;
  const fit = placement(inkBounds(strokes), o);
  // noise is fixed to the origin, so a textured file
  // keeps the drawing's and a group moves the ink
  const place = texture == null ? fit : { ...fit, dx: 0, dy: 0 };
  const t = timing(strokes, o);
  const method = o.play === "none" ? null : o.method;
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
      const points = keys.map(
        (k) =>
          `${fixed(k.s, drawnDecimals)} ${fixed((100 * k.t) / t.cycle, Math.max(0, timeDecimals - 2))}%`,
      );
      return [[`style="animation-timing-function: linear(${dedupe(points).join(", ")})"`], []];
    }
    // the dash covers the path, the gap is twice that
    // offset by the dash hides it, offset 0 shows it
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
  // strokes that share a filter, or plain ink
  // a still has a filter for neighbors of one size,
  // as on the canvas; when animated, a change redraws
  // all a filter covers, so each stroke has one
  // `size`: null for plain ink
  const sets: { size: number | null; members: number[] }[] = [];
  strokes.forEach((s, i) => {
    const textured = texture != null && texture.shift * s.size * place.scale >= MIN_SHIFT_PX;
    const size = textured ? s.size : null;
    const last = sets[sets.length - 1];
    const shares = size == null || method == null;
    if (last != null && last.size === size && shares) last.members.push(i);
    else sets.push({ size, members: [i] });
  });
  const filters = sets.map(({ size, members }) => {
    if (texture == null || size == null) return null;
    const ink = union(members.map((i) => inkBox(curves[i], cut[i], size)));
    return textureFilter(texture, size, ink, place.scale);
  });
  // ids differ between drawings on one page
  const prefix = `m${hash([...lines.map((l) => l?.d), ...outlines.flat(), ...filters.flat(2)].join(""))}-`;
  let ids = 0;
  const ghost = method != null && o.ghost > 0;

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
  // pen strokes with a ghost are uses
  const drawing = ghost ? "mask path, use:not([mask])" : "path";

  const backdrop =
    o.background != null || (o.dark != null && o.dark.background != null)
      ? [element("rect", [`width="100%"`, `height="100%"`, `fill="${o.background ?? "none"}"`])]
      : [];
  const dark = o.dark == null ? [] : darkRules(strokes, o, o.dark);
  const content = element(
    "g",
    [
      `fill="none"`,
      `stroke-linecap="round"`,
      `stroke-linejoin="round"`,
      ...(texture == null ? [] : [`transform="translate(${num(fit.dx)} ${num(fit.dy)})"`]),
    ],
    [...(defs.length > 0 ? [element("defs", [], defs)] : []), ...ghostGroup, ...body],
  );

  // `still`: with the reduced motion rules
  // `scheme`: "auto" follows the viewer's
  function head(still: boolean, scheme: "auto" | "light" | "dark"): string[] {
    const rules = [
      ...(method === "css" ? cssAnimation(t, o, drawing) : []),
      ...(method && still && o.respectReducedMotion ? reducedMotion(method, drawing) : []),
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
      ...backdrop.map((e) => e.replace(/^/gm, "  ")),
      content.replace(/^/gm, "  "),
      "</svg>",
      "",
    ].join("\n");
  return {
    svg: page(true, "auto"),
    preview: page(false, "light"),
    previewDark: page(false, "dark"),
    width: o.width,
    height: o.height,
    finest: Math.max(0, ...natural),
    duration: method ? t.playTime : 0,
    timeline: method ? timeline(t, o.speed) : null,
  };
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

export type Box = { left: number; top: number; width: number; height: number };

// drawing px, the ink as drawn
export function inkBounds(strokes: Stroke[]): Box {
  const b = union(strokes.map((s) => inkBox(lineOf(s), outlineOf(s), s.size)));
  if (b.x0 > b.x1) return { left: 0, top: 0, width: 0, height: 0 };
  return { left: b.x0, top: b.y0, width: b.x1 - b.x0, height: b.y1 - b.y0 };
}

// drawing px to output px: x * scale + dx
type Placement = { scale: number; dx: number; dy: number };

// largest that fits inside the margin, centered
export function placement(
  ink: Box,
  o: Pick<ExportOptions, "width" | "height" | "margin">,
): Placement {
  const margin = Math.max(o.margin, MIN_MARGIN);

  const scale = Math.min(
    Math.max(1, o.width - 2 * margin) / Math.max(1, ink.width),
    Math.max(1, o.height - 2 * margin) / Math.max(1, ink.height),
  );
  return {
    scale,
    dx: (o.width - ink.width * scale) / 2 - ink.left * scale,
    dy: (o.height - ink.height * scale) / 2 - ink.top * scale,
  };
}

// ms of drawing time, except `playTime`
// `delay`: before the first stroke
// `starts`, `durations`: long pauses capped
// starts include the delay
// `keys`: ms from a stroke's start, fraction drawn
// `drawn`: when the last stroke ends
// `hold`: 0 without a loop
// `reset`: backwards play, 0 without one
// `backwards`: when the reset passes a time
// `cycle`: one play-through
// `playTime`: `cycle` in real ms
type Timing = {
  delay: number;
  starts: number[];
  durations: number[];
  keys: ArcKey[][];
  drawn: number;
  hold: number;
  reset: number;
  backwards: (ms: number) => number;
  cycle: number;
  playTime: number;
};

export function timing(
  strokes: Stroke[],
  o: Pick<
    ExportOptions,
    "maxPause" | "play" | "delay" | "speed" | "hold" | "reset" | "timingTolerance"
  >,
): Timing {
  // real ms to drawing time
  const offsets = pauseOffsets(strokes, o.maxPause * o.speed);
  // SMIL has no backwards fill, so a delay
  // before `begin` would show the paths
  const delay = Math.round(o.delay * o.speed);
  const starts = strokes.map((s, i) => delay + Math.round(strokeStart(s) - offsets[i]));
  const durations = strokes.map((s) => Math.max(1, Math.round(strokeEnd(s) - strokeStart(s))));
  const tolerance = o.timingTolerance === "constant" ? Infinity : o.timingTolerance * o.speed;
  const keys = strokes.map((s, i) =>
    strokeKeys(lineOf(s).nodes, strokeStart(s), durations[i], tolerance),
  );
  const drawn = Math.max(delay + 1, ...starts.map((start, i) => start + durations[i]));
  const loop = o.play === "loop";
  const hold = loop ? Math.round(o.hold * o.speed) : 0;
  const reset = loop ? Math.round(o.reset * o.speed) : 0;
  const cycle = drawn + hold + reset;
  return {
    delay,
    starts,
    durations,
    keys,
    drawn,
    hold,
    reset,
    backwards: (ms) => cycle - (reset * (ms - delay)) / (drawn - delay),
    cycle,
    playTime: Math.round(cycle / o.speed),
  };
}

// `t`: ms of drawing time
// `s`: fraction of stroke `i` drawn
// a reset retracts it at constant speed
export function cycleKeys(t: Timing, i: number): ArcKey[] {
  const start = t.starts[i];
  const end = start + t.durations[i];
  return [
    { t: 0, s: 0 },
    ...t.keys[i].map((k) => ({ t: start + k.t, s: k.s })),
    ...(t.reset > 0
      ? [
          { t: t.backwards(end), s: 1 },
          { t: t.backwards(start), s: 0 },
          { t: t.cycle, s: 0 },
        ]
      : [{ t: t.cycle, s: 1 }]),
  ];
}

// the phases in real ms
export const timeline = (t: Timing, speed: number): Timeline => ({
  delay: t.delay / speed,
  drawing: (t.drawn - t.delay) / speed,
  hold: t.hold / speed,
  reset: t.reset / speed,
});

// constant speed keeps the stroke's duration
// a dot has no length, so it draws in one step
function strokeKeys(nodes: CubicNode[], start: number, duration: number, tolerance: number) {
  const keys = arcKeys(nodes);
  const length = keys.length > 0 ? keys[keys.length - 1].s : 0;
  if (length === 0) {
    return [
      { t: 0, s: 0 },
      { t: duration, s: 1 },
    ];
  }
  const scaled = keys.map((k) => ({
    t: clamp(k.t - start, 0, duration),
    s: k.s / length,
  }));
  scaled[0] = { t: 0, s: 0 };
  scaled[scaled.length - 1] = { t: duration, s: 1 };
  return simplifyArcKeys(scaled, tolerance);
}

type P = [number, number];

// a piece's share of a stroke's keys
// `a`, `b`: where it starts and ends, as fractions
// of the stroke, from nodeFractions
function pieceKeys(keys: ArcKey[], a: number, b: number): ArcKey[] {
  const share = (s: number) => (b > a ? clamp((s - a) / (b - a), 0, 1) : s > a ? 1 : 0);
  const out: ArcKey[] = [];
  keys.forEach((k, i) => {
    const prev = keys[i - 1];
    // a key where the stroke passes each end
    if (prev != null && prev.s !== k.s) {
      const passed = [a, b]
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
// in output px, for strokes of `size` in `ink`,
// both drawing px
function textureFilter(
  texture: Displacement,
  size: number,
  ink: ReturnType<typeof inkBox>,
  scale: number,
): [string[], string[]] {
  const noiseSize = texture.size * size * scale;
  const shift = texture.shift * size * scale;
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
        `baseFrequency="${Number((1 / noiseSize).toPrecision(6))}"`,
        `numOctaves="${octavesAt(noiseSize, texture.octaves, 1)}"`,
        `seed="${SEED}"`,
      ]),
      element("feDisplacementMap", [
        `in="SourceGraphic"`,
        `scale="${num(2 * shift)}"`,
        `xChannelSelector="${texture.x}"`,
        `yChannelSelector="${texture.y}"`,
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
  const at = (x: number, y: number): P => [
    Math.round((x * scale + dx) * k) / k,
    Math.round((y * scale + dy) * k) / k,
  ];
  // animates like other paths
  // round caps draw the dot
  if (nodes.length === 1) {
    const [x, y] = at(nodes[0].x, nodes[0].y);
    return { d: `M${x} ${y}h.01`, length: 0.01 };
  }
  let length = 0;
  for (let j = 1; j < nodes.length; j++) {
    const a = nodes[j - 1];
    const b = nodes[j];
    length += cubicLength(at(a.x, a.y), at(a.c1x, a.c1y), at(a.c2x, a.c2y), at(b.x, b.y));
  }
  const placed = { nodes: nodes.map(placeNode(place)), tolerance: tolerance * scale };
  return { d: writeCurve(placed, decimals), length };
}

// lines that `selector` picks play the same keyframes
// linear() easing sets the timing
// pathLength="1", offset 1 hides, offset 0 shows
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
    .replace(/\.$/, "");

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
