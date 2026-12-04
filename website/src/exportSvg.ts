import {
  type CubicNode,
  type Curve,
  decimalsFor,
  type OutlineNode,
  writeCurve,
  writeOutline,
} from "rescrawl";
import { type ArcKey, arcKeys, cubicLength, nodeArcs, simplifyArcKeys } from "./arcKeys";
import { buildStrokeOutline, type OutlineKnobs } from "./ink";
import { type Stroke, pauseOffsets, strokeEnd, strokeStart } from "./stroke";

// `maxPause`: real ms, longer gaps are cut to it
// `width`, `height`: output px, also the view box
// `margin`: minimum output px around the ink
// `delay`: ms before the first stroke
// `speed`: relative to how it was drawn
// `hold`: ms a loop shows the finished drawing
// `reset`: ms a loop takes to play backwards
// `timingTolerance`: ms a stroke may stray from its timing
// "constant" plays each stroke at constant speed
// `method`: "smil" plays in older browsers
// "css" needs the linear() easing function
// `background`: null is transparent
// `colors`: keyed by drawn color, missing keeps it
// `dark`: for prefers-color-scheme, null adds no rule
// `precision`: max decimals, null is natural
export type ExportOptions = {
  maxPause: number;
  width: number;
  height: number;
  margin: number;
  play: "off" | "once" | "loop";
  delay: number;
  speed: number;
  hold: number;
  reset: number;
  timingTolerance: number | "constant";
  method: "smil" | "css";
  respectReducedMotion: boolean;
  background: string | null;
  colors: Record<string, string>;
  dark: DarkColors | null;
  precision: number | null;
};
export type DarkColors = { background: string | null; colors: Record<string, string> };

// `preview`, `previewDark`: without reduced motion
// and with dark rules left out or applied
// `width`, `height`: output px
// `finest`: most natural decimals of any stroke
// `duration`: ms of delay and one cycle, 0 when still
export type Exported = {
  svg: string;
  preview: string;
  previewDark: string;
  width: number;
  height: number;
  finest: number;
  duration: number;
};

// output px, the mask's soft edge past the outline
const MASK_PAD = 2;

export function exportSvg(
  strokes: Stroke[],
  curves: Curve[],
  outlineOptions: OutlineKnobs,
  o: ExportOptions,
): Exported {
  const place = placement(strokes, curves, o);
  const t = timing(strokes, curves, o);
  const method = o.play === "off" ? null : o.method;
  // a coarser tolerance in output px needs a coarser grid
  const natural = curves.map((c) => decimalsFor(c.tolerance * place.scale));
  const decimals = natural.map((n) => Math.min(o.precision ?? n, n));
  const timeDecimals = keyTimeDecimals(t.playTime, o.timingTolerance);

  // `t`: ms of drawing time
  // `s`: fraction of the stroke drawn
  // a reset retracts it at constant speed
  function cycleKeys(i: number): ArcKey[] {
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

  // a stroked line, drawn along as `keys` say
  // `own`: attributes not set by a group
  function line(i: number, nodes: CubicNode[], keys: ArcKey[], own: string[]): string {
    const { d, length } = pathData({ nodes, tolerance: curves[i].tolerance }, decimals[i], place);
    const attributes = [`d="${d}"`, ...own];
    if (method === null) return element("path", attributes);
    const grid = 10 ** decimals[i];
    if (method === "css") {
      // steps of at most one grid step
      const drawnDecimals = splitDecimals(length * grid);
      const points = keys.map(
        (k) =>
          `${fixed(k.s, drawnDecimals)} ${fixed((100 * k.t) / t.cycle, Math.max(0, timeDecimals - 2))}%`,
      );
      attributes.push(
        `pathLength="1"`,
        `style="animation-timing-function: linear(${dedupe(points).join(", ")})"`,
      );
      return element("path", attributes);
    }
    // the dash covers the path, the gap is twice that
    // offset by the dash hides it, offset 0 shows it
    // on the grid, or rounding down would show a dot
    const dash = Math.ceil((length + 0.1) * grid) / grid;
    attributes.push(
      `stroke-dasharray="${fixed(dash, decimals[i])} ${fixed(2 * dash, decimals[i])}"`,
    );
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
      `begin="${o.delay}ms"`,
      ...(o.play === "loop" ? [`repeatCount="indefinite"`] : []),
      `fill="freeze"`,
    ]);
    return element("path", attributes, [animate]);
  }

  // a brush fills pieces, each uncovered by a mask
  // drawn along the piece's centerline
  // cut where a mask, reaching past the stroke by
  // MASK_PAD / 2, would touch a later stretch
  const pieces = strokes.map((s, i) => {
    const cutWidth = s.size + MASK_PAD / (2 * place.scale);
    return buildStrokeOutline(s, curves[i], outlineOptions, cutWidth).shapes;
  });
  const masks: string[] = [];
  const outlines = pieces.map((ps, i) =>
    ps.map((p) => {
      const shapes = [{ ...p, nodes: p.nodes.map(placeNode(place)) }];
      return writeOutline({ shapes, tolerance: curves[i].tolerance * place.scale }, decimals[i]);
    }),
  );
  // ids differ between drawings on one page
  const prefix = `m${hash(outlines.flat().join(""))}-`;
  function brush(i: number, own: string[]): string[] {
    const curve = curves[i];
    const ends = nodeFractions(curve.nodes);
    const keys = cycleKeys(i);
    const maskPaint = [
      `stroke="white"`,
      `stroke-width="${num(strokes[i].size * place.scale + MASK_PAD)}"`,
    ];
    return pieces[i].map((p, j) => {
      const d = outlines[i][j];
      if (method === null) return element("path", [`d="${d}"`, ...own]);
      const id = prefix + masks.length;
      // one piece draws as the stroke does
      const share = pieces[i].length === 1 ? keys : pieceKeys(keys, ends[p.from], ends[p.to]);
      const nodes = curve.nodes.slice(p.from, p.to + 1);
      masks.push(element("mask", [`id="${id}"`], [line(i, nodes, share, maskPaint)]));
      return element("path", [`d="${d}"`, ...own, `mask="url(#${id})"`]);
    });
  }

  const draw = (i: number, own: string[]) =>
    strokes[i].brush === "pen" ? [line(i, curves[i].nodes, cycleKeys(i), own)] : brush(i, own);

  // group neighbors painted alike
  // others would change the paint order
  const color = (s: Stroke) => o.colors[s.color] ?? s.color;
  const paint = (s: Stroke) =>
    s.brush === "pen"
      ? [`stroke="${color(s)}"`, `stroke-width="${num(s.size * place.scale)}"`]
      : [`fill="${color(s)}"`];
  const runs: number[][] = [];
  strokes.forEach((stroke, i) => {
    const run = runs[runs.length - 1];
    if (run !== undefined && paint(strokes[run[0]]).join() === paint(stroke).join()) run.push(i);
    else runs.push([i]);
  });
  const body = runs.flatMap((run) => {
    const own = paint(strokes[run[0]]);
    if (run.length === 1 && pieces[run[0]].length <= 1) return draw(run[0], own);
    return [
      element(
        "g",
        own,
        run.flatMap((i) => draw(i, [])),
      ),
    ];
  });
  const defs = masks.length > 0 ? [element("defs", [], masks)] : [];

  // SMIL has no backwards fill
  // so paths would show during the delay
  const delayed = method === "smil" && o.delay > 0;
  const hide = delayed
    ? [element("set", [`attributeName="visibility"`, `to="hidden"`, `dur="${o.delay}ms"`])]
    : [];

  const backdrop =
    o.background !== null || (o.dark !== null && o.dark.background !== null)
      ? [element("rect", [`width="100%"`, `height="100%"`, `fill="${o.background ?? "none"}"`])]
      : [];
  const dark = o.dark === null ? [] : darkRules(strokes, o, o.dark);

  // `still`: with the reduced motion rules
  // `scheme`: "auto" follows the viewer's
  function head(still: boolean, scheme: "auto" | "light" | "dark"): string[] {
    const rules = [
      ...(method === "css" ? cssAnimation(t, o) : []),
      ...(method && still && o.respectReducedMotion ? reducedMotion(method, delayed) : []),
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
      `  <g fill="none" stroke-linecap="round" stroke-linejoin="round">`,
      ...[...hide, ...defs, ...body].map((e) => e.replace(/^/gm, "    ")),
      "  </g>",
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
    duration: method ? o.delay + t.playTime : 0,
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
  for (const { brush, color } of strokes) {
    const paint = brush === "pen" ? "stroke" : "fill";
    const lightColor = o.colors[color] ?? color;
    const darkColor = dark.colors[color] ?? lightColor;
    const key = `${paint} ${lightColor}`;
    if (done.has(key) || darkColor === lightColor) continue;
    done.add(key);
    rules.push(`[${paint}="${lightColor}"] {`, `  ${paint}: ${darkColor};`, "}");
  }
  return rules;
}

// flips dark colors, so black turns white
// above 50% lightness a flip would darken
export function darkStroke(color: string): string {
  const rgb = parseHex(color);
  // darker than 40%, 1 - max - min is 1 - 2L
  if (rgb === null || 1 - Math.max(...rgb) - Math.min(...rgb) <= 0.2) return color;
  return flipLightness(rgb);
}

export function darkBackground(color: string): string {
  const rgb = parseHex(color);
  return rgb === null ? color : flipLightness(rgb);
}

// channels from 0 to 1
function parseHex(color: string): number[] | null {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color);
  if (m === null) return null;
  const hex = m[1].length === 3 ? [...m[1]].map((c) => c + c).join("") : m[1];
  return [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
}

// HSL lightness L to 1 - L, same hue and saturation
// shifts each channel by 1 - max - min
function flipLightness(rgb: number[]): string {
  const shift = 1 - Math.max(...rgb) - Math.min(...rgb);
  const out = rgb.map((c) => Math.round(Math.max(0, Math.min(1, c + shift)) * 255));
  return `#${out.map((c) => c.toString(16).padStart(2, "0")).join("")}`;
}

const media = (query: string, rules: string[]) =>
  rules.length === 0 ? [] : [`@media (${query}) {`, ...rules.map((r) => `  ${r}`), "}"];

export type Box = { left: number; top: number; width: number; height: number };

// drawing px, with the stroke width
export function inkBounds(strokes: Stroke[], curves: Curve[]): Box {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  curves.forEach(({ nodes }, i) => {
    const half = strokes[i].size / 2;
    // a curve stays within its control points
    for (const n of nodes) {
      for (const [x, y] of [
        [n.x, n.y],
        [n.c1x, n.c1y],
        [n.c2x, n.c2y],
      ]) {
        minX = Math.min(minX, x - half);
        minY = Math.min(minY, y - half);
        maxX = Math.max(maxX, x + half);
        maxY = Math.max(maxY, y + half);
      }
    }
  });
  if (minX > maxX) return { left: 0, top: 0, width: 0, height: 0 };
  return { left: minX, top: minY, width: maxX - minX, height: maxY - minY };
}

// drawing px to output px: x * scale + dx
type Placement = { scale: number; dx: number; dy: number };

// largest that fits inside the margin, centered
function placement(strokes: Stroke[], curves: Curve[], o: ExportOptions): Placement {
  const ink = inkBounds(strokes, curves);
  // a wide margin or empty drawing
  // would divide by 0
  const scale = Math.min(
    Math.max(1, o.width - 2 * o.margin) / Math.max(1, ink.width),
    Math.max(1, o.height - 2 * o.margin) / Math.max(1, ink.height),
  );
  return {
    scale,
    dx: (o.width - ink.width * scale) / 2 - ink.left * scale,
    dy: (o.height - ink.height * scale) / 2 - ink.top * scale,
  };
}

// ms of drawing time, except `playTime`
// `starts`, `durations`: long pauses capped
// `keys`: ms from a stroke's start, fraction drawn
// `reset`: backwards play, 0 without one
// `backwards`: when the reset passes a time
// `cycle`: one play-through
// `playTime`: `cycle` in real ms
type Timing = {
  starts: number[];
  durations: number[];
  keys: ArcKey[][];
  reset: number;
  backwards: (ms: number) => number;
  cycle: number;
  playTime: number;
};

function timing(strokes: Stroke[], curves: Curve[], o: ExportOptions): Timing {
  // real ms to drawing time
  const offsets = pauseOffsets(strokes, o.maxPause * o.speed);
  const starts = strokes.map((s, i) => Math.round(strokeStart(s) - offsets[i]));
  const durations = strokes.map((s) => Math.max(1, Math.round(strokeEnd(s) - strokeStart(s))));
  const tolerance = o.timingTolerance === "constant" ? Infinity : o.timingTolerance * o.speed;
  const keys = curves.map((c, i) =>
    strokeKeys(c.nodes, strokeStart(strokes[i]), durations[i], tolerance),
  );
  const drawn = Math.max(1, ...starts.map((start, i) => start + durations[i]));
  const loop = o.play === "loop";
  const hold = loop ? Math.round(o.hold * o.speed) : 0;
  const reset = loop ? Math.round(o.reset * o.speed) : 0;
  const cycle = drawn + hold + reset;
  return {
    starts,
    durations,
    keys,
    reset,
    backwards: (ms) => drawn + hold + reset * (1 - ms / drawn),
    cycle,
    playTime: Math.round(cycle / o.speed),
  };
}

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
    t: Math.min(duration, Math.max(0, k.t - start)),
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
  const share = (s: number) =>
    b > a ? Math.min(1, Math.max(0, (s - a) / (b - a))) : s > a ? 1 : 0;
  const out: ArcKey[] = [];
  keys.forEach((k, i) => {
    const prev = keys[i - 1];
    // a key where the stroke passes each end
    if (prev !== undefined && prev.s !== k.s) {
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

// every path plays the same keyframes
// linear() easing sets the timing
// pathLength="1", offset 1 hides, offset 0 shows
function cssAnimation(t: Timing, o: ExportOptions): string[] {
  return [
    "@keyframes draw {",
    "  from {",
    "    stroke-dashoffset: 1px;",
    "  }",
    "  to {",
    "    stroke-dashoffset: 0px;",
    "  }",
    "}",
    "path {",
    "  stroke-dasharray: 1 2;",
    `  animation: draw ${t.playTime}ms linear ${o.delay}ms ${o.play === "loop" ? "infinite both" : "both"};`,
    "}",
  ];
}

// shows the drawing finished
// !important beats SMIL's animated values
function reducedMotion(method: "smil" | "css", delayed: boolean): string[] {
  const rules =
    method === "css"
      ? ["path {", "  animation: none;", "}"]
      : [
          "path {",
          "  stroke-dashoffset: 0 !important;",
          "}",
          ...(delayed ? ["g {", "  visibility: visible !important;", "}"] : []),
        ];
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
const splitDecimals = (steps: number) =>
  Math.min(MAX_DECIMALS, Math.max(0, Math.ceil(Math.log10(steps))));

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
