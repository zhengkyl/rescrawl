import {
  type ArcKey,
  arcKeys,
  type CubicNode,
  cubicLength,
  fitPath,
  gridDigits,
  simplifyArcKeys,
} from "rescrawl";
import { type InkOptions, StrokeInk } from "./ink";
import { type Stroke, replayTimes, strokeEnd, strokeStart } from "./stroke";

// `maxPause`: longest gap between strokes in real ms; longer gaps in the recording are cut
// to it
// `width`, `height`: output size in px. The view box matches them, so SVG units are output
// px. The drawing is centered and scaled to the largest size that leaves the margin.
// `margin`: minimum output px between the ink and the edges
// `play`: "off" exports the finished drawing, "once" draws the strokes on, and "loop" draws
// them on again after `hold` ms
// `delay`: ms before the first stroke starts
// `speed`: playback speed relative to how the drawing was drawn
// `reset`: ms a loop takes to play the drawing backwards before it restarts; 0 restarts at
// once
// `timingTolerance`: ms a stroke's animation may stray from when the pen reached each fitted
// node. "constant" plays each stroke at constant speed.
// `method`: "smil" uses measured path lengths and plays in older browsers; "css" needs the
// linear() easing function
// `respectReducedMotion`: add a prefers-reduced-motion rule that shows the drawing finished
// `background`: fill under the strokes; null means transparent
// `colors`: export color per drawn stroke color; missing means keep the drawn color
// `dark`: colors for a prefers-color-scheme: dark rule, keyed like `colors`; null means no
// rule
// `precision`: max decimals in the path data; null means each stroke's natural decimals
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

// `preview`, `previewDark`: the SVG without its reduced-motion rules, so the dialog can play
// it, and with the dark-mode rules left out or applied
// `width`, `height`: output size in px
// `finest`: largest natural decimals among the strokes at this output size
// `duration`: ms for the delay plus one cycle, including the hold and reset when looping; 0
// when the export isn't animated
export type Exported = {
  svg: string;
  preview: string;
  previewDark: string;
  width: number;
  height: number;
  finest: number;
  duration: number;
};

// Fitted centerline of a stroke and the fit tolerance in drawing px, which is finer for
// strokes drawn zoomed in. Fitting takes most of the time, so the dialog fits once and
// exports many times.
export type FittedStroke = { nodes: CubicNode[]; tolerance: number };

export function fitStrokes(strokes: Stroke[], inkOptions: InkOptions): FittedStroke[] {
  return strokes.map((stroke) => {
    const ink = new StrokeInk(stroke, inkOptions);
    ink.whole();
    return { nodes: ink.fit.nodes, tolerance: inkOptions.tolerance / stroke.zoom };
  });
}

// Strokes export at their max width; brush thinning isn't exported yet.
export function exportSvg(strokes: Stroke[], fitted: FittedStroke[], o: ExportOptions): Exported {
  const place = placement(strokes, fitted, o);
  const t = timing(strokes, fitted, o);
  const method = o.play === "off" ? null : o.method;
  // Natural decimals: the fit tolerance in output px decides how fine the grid needs to be.
  // A larger output needs fewer decimals.
  const natural = fitted.map((f) => gridDigits(f.tolerance * place.scale));
  const digits = natural.map((n) => Math.min(o.precision ?? n, n));
  const timeDigits = keyTimeDigits(t.playTime, o.timingTolerance);

  // `own`: stroke and width attributes, empty when the path's group sets them
  function path(i: number, own: string[]): string {
    const { d, length } = pathData(fitted[i], digits[i], place);
    const attributes = [`d="${d}"`, ...own];
    if (method === null) return element("path", attributes);
    // Keys over the cycle: `t` in ms of drawing time, `s` as the fraction of the path drawn.
    // A reset retracts the path at constant speed over the reset's span of the stroke's
    // drawing time.
    const start = t.starts[i];
    const end = start + t.durations[i];
    const keys: ArcKey[] = [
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
    // positions are as fine as the path data
    const grid = 10 ** digits[i];
    if (method === "css") {
      // decimals of a fraction of the path that step by at most one grid step
      const drawnDigits = decimals(length * grid);
      const points = keys.map(
        (k) =>
          `${fixed(k.s, drawnDigits)} ${fixed((100 * k.t) / t.cycle, Math.max(0, timeDigits - 2))}%`,
      );
      attributes.push(
        `pathLength="1"`,
        `style="animation-timing-function: linear(${dedupe(points).join(", ")})"`,
      );
      return element("path", attributes);
    }
    // The dash is at least 0.1 longer than the path so it covers the path, and the gap is
    // twice as long. An offset of the dash length hides the path; offset 0 shows it. The dash
    // length is on the positions' grid, because a hidden offset rounded below it would show a
    // dot at the start of the path.
    const dash = Math.ceil((length + 0.1) * grid) / grid;
    attributes.push(`stroke-dasharray="${fixed(dash, digits[i])} ${fixed(2 * dash, digits[i])}"`);
    const pairs = dedupe(
      keys.map((k) => `${fixed(dash * (1 - k.s), digits[i])};${fixed(k.t / t.cycle, timeDigits)}`),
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

  // Consecutive strokes with the same color and width share a <g> that sets them. Grouping
  // non-adjacent strokes would change the paint order, so a stroke whose neighbors differ keeps
  // its attributes.
  const color = (s: Stroke) => o.colors[s.color] ?? s.color;
  const paint = (s: Stroke) => [
    `stroke="${color(s)}"`,
    `stroke-width="${num(s.size * place.scale)}"`,
  ];
  const runs: number[][] = [];
  strokes.forEach((stroke, i) => {
    const run = runs[runs.length - 1];
    if (run !== undefined && paint(strokes[run[0]]).join() === paint(stroke).join()) run.push(i);
    else runs.push([i]);
  });
  const body = runs.map((run) =>
    run.length === 1
      ? path(run[0], paint(strokes[run[0]]))
      : element(
          "g",
          paint(strokes[run[0]]),
          run.map((i) => path(i, [])),
        ),
  );

  // SMIL has no backwards fill, so paths show fully drawn before their animations begin. A
  // <set> hides the group for the delay.
  const delayed = method === "smil" && o.delay > 0;
  const hide = delayed
    ? [element("set", [`attributeName="visibility"`, `to="hidden"`, `dur="${o.delay}ms"`])]
    : [];

  // The SVG gets a background rect when either scheme has a background color. Its fill is
  // none in light mode when the light background is transparent.
  const backdrop =
    o.background !== null || (o.dark !== null && o.dark.background !== null)
      ? [element("rect", [`width="100%"`, `height="100%"`, `fill="${o.background ?? "none"}"`])]
      : [];
  const dark = o.dark === null ? [] : darkRules(strokes, o, o.dark);

  // `still`: include the reduced-motion rules that show the drawing finished
  // `scheme`: "auto" wraps the dark-mode rules in prefers-color-scheme; the preview leaves them
  // out for "light" and applies them for "dark"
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
      ...[...hide, ...body].map((e) => e.replace(/^/gm, "    ")),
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

// Dark-mode rules. Attribute selectors match the stroke attributes of the exported colors,
// and CSS properties override presentation attributes. A rect selector matches the
// background. Two drawn colors exported as one color share a rule, from the first of them.
function darkRules(strokes: Stroke[], o: ExportOptions, dark: DarkColors): string[] {
  const rules: string[] = [];
  if (dark.background !== o.background)
    rules.push("rect {", `  fill: ${dark.background ?? "none"};`, "}");
  const done = new Set<string>();
  for (const drawn of new Set(strokes.map((s) => s.color))) {
    const lightColor = o.colors[drawn] ?? drawn;
    const darkColor = dark.colors[drawn] ?? lightColor;
    if (done.has(lightColor) || darkColor === lightColor) continue;
    done.add(lightColor);
    rules.push(`[stroke="${lightColor}"] {`, `  stroke: ${darkColor};`, "}");
  }
  return rules;
}

// Default dark-mode stroke color: colors darker than 40% lightness get their HSL lightness
// flipped, so black turns white, and keep their hue and saturation. Lighter colors stay,
// because flipping a color above 50% darkens it.
export function darkStroke(color: string): string {
  const rgb = parseHex(color);
  // 1 - max - min is 1 - 2L
  if (rgb === null || 1 - Math.max(...rgb) - Math.min(...rgb) <= 0.2) return color;
  return flipLightness(rgb);
}

// Default dark-mode background color: the HSL lightness flipped, so white turns black.
export function darkBackground(color: string): string {
  const rgb = parseHex(color);
  return rgb === null ? color : flipLightness(rgb);
}

// Returns channels from 0 to 1 for #rgb or #rrggbb, otherwise null.
function parseHex(color: string): number[] | null {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color);
  if (m === null) return null;
  const hex = m[1].length === 3 ? [...m[1]].map((c) => c + c).join("") : m[1];
  return [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
}

// Flipping HSL lightness L to 1 - L keeps hue and saturation and shifts each RGB channel by
// 1 - max - min. Returns #rrggbb.
function flipLightness(rgb: number[]): string {
  const shift = 1 - Math.max(...rgb) - Math.min(...rgb);
  const out = rgb.map((c) => Math.round(Math.max(0, Math.min(1, c + shift)) * 255));
  return `#${out.map((c) => c.toString(16).padStart(2, "0")).join("")}`;
}

// wraps rules in a media query, or returns no lines when there are no rules
const media = (query: string, rules: string[]) =>
  rules.length === 0 ? [] : [`@media (${query}) {`, ...rules.map((r) => `  ${r}`), "}"];

export type Box = { left: number; top: number; width: number; height: number };

// Returns the bounds of the ink in drawing px, including half the stroke width. An empty
// drawing returns a box of size 0 at 0 0.
export function inkBounds(strokes: Stroke[], fitted: FittedStroke[]): Box {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  fitted.forEach(({ nodes }, i) => {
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

// Maps drawing px to output px: x * scale + dx, y * scale + dy.
type Placement = { scale: number; dx: number; dy: number };

// Scales the ink to the largest size that fits inside the margin on both axes and centers it,
// so one axis can get a larger margin.
function placement(strokes: Stroke[], fitted: FittedStroke[], o: ExportOptions): Placement {
  const ink = inkBounds(strokes, fitted);
  // At least 1 px of room and 1 drawing px of ink, so a margin wider than the output or an
  // empty drawing doesn't divide by 0.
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

// `starts`, `durations`: per stroke, in ms of drawing time, long pauses capped as replay
// caps them
// `keys`: per stroke, ms from its start and the fraction of its path drawn, simplified to
// the timing tolerance. They run from 0 at 0 to 1 at the stroke's duration.
// `drawn`: drawing time when the last stroke ends
// `reset`: drawing time of the backwards play at the end of a loop; 0 without one
// `backwards`: maps a drawing time to when the reset passes it, from `drawn` at the reset's
// start back to 0 at the cycle's end
// `cycle`: drawing time of one play-through, including the hold and reset when looping
// `playTime`: `cycle` in real ms at the chosen speed
type Timing = {
  starts: number[];
  durations: number[];
  keys: ArcKey[][];
  drawn: number;
  reset: number;
  backwards: (ms: number) => number;
  cycle: number;
  playTime: number;
};

function timing(strokes: Stroke[], fitted: FittedStroke[], o: ExportOptions): Timing {
  // maxPause is in real ms like the delay and hold, so the cap in drawing time scales with
  // the speed
  const { offsets } = replayTimes(strokes, o.maxPause * o.speed);
  const starts = strokes.map((s, i) => Math.round(strokeStart(s) - offsets[i]));
  const durations = strokes.map((s) => Math.max(1, Math.round(strokeEnd(s) - strokeStart(s))));
  // the tolerance is in real ms, so scale it into drawing time
  const tolerance = o.timingTolerance === "constant" ? Infinity : o.timingTolerance * o.speed;
  const keys = fitted.map((f, i) =>
    strokeKeys(f.nodes, strokeStart(strokes[i]), durations[i], tolerance),
  );
  const drawn = Math.max(1, ...starts.map((start, i) => start + durations[i]));
  // the hold and reset are in real ms, so scale them into drawing time
  const loop = o.play === "loop";
  const hold = loop ? Math.round(o.hold * o.speed) : 0;
  const reset = loop ? Math.round(o.reset * o.speed) : 0;
  const cycle = drawn + hold + reset;
  return {
    starts,
    durations,
    keys,
    drawn,
    reset,
    backwards: (ms) => drawn + hold + reset * (1 - ms / drawn),
    cycle,
    playTime: Math.round(cycle / o.speed),
  };
}

// The keys run from the stroke's first raw point to its last, so a constant-speed stroke
// keeps the stroke's duration. A dot has no length to divide by and draws in one step.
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

// Returns the path data in output px, and the path length measured on the same rounded
// coordinates the data uses.
function pathData({ nodes }: FittedStroke, digits: number, place: Placement) {
  const { scale, dx, dy } = place;
  const k = Math.pow(10, digits);
  const at = (x: number, y: number): P => [
    Math.round((x * scale + dx) * k) / k,
    Math.round((y * scale + dy) * k) / k,
  ];
  // Dots get a 0.01 px segment so they animate like other paths; the round caps draw the full
  // dot as soon as the dash starts.
  if (nodes.length === 1) {
    const [x, y] = at(nodes[0].x, nodes[0].y);
    return { d: `m${x} ${y}h.01`, length: 0.01 };
  }
  let length = 0;
  for (let j = 1; j < nodes.length; j++) {
    const a = nodes[j - 1];
    const b = nodes[j];
    length += cubicLength(at(a.x, a.y), at(a.c1x, a.c1y), at(a.c2x, a.c2y), at(b.x, b.y));
  }
  const placed = nodes.map((n) => ({
    ...n,
    x: n.x * scale + dx,
    y: n.y * scale + dy,
    c1x: n.c1x * scale + dx,
    c1y: n.c1y * scale + dy,
    c2x: n.c2x * scale + dx,
    c2y: n.c2y * scale + dy,
  }));
  return { d: fitPath(placed, digits), length };
}

// CSS method: each path plays the same keyframes, from hidden to drawn, over the cycle. A
// linear() easing per path lists the fraction drawn at each key's share of the cycle.
// pathLength="1" makes a dash of 1 and a gap of 2 cover the path: offset 1 hides it, offset 0
// shows it. Paths without the animation show drawn.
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

// Shows the drawing finished when the viewer asks for reduced motion. For CSS, animation:
// none leaves the paths drawn. For SMIL, !important declarations override the animated
// values, so the paths show drawn and the delay's <set> is overridden.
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

// fixed decimals with trailing zeros dropped and no exponent
const fixed = (n: number, d: number) =>
  n
    .toFixed(d)
    .replace(/(\.\d*?)0+$/, "$1")
    .replace(/\.$/, "");

// Chromium and Firefox read SMIL key times as f32, which holds about 7 decimals near 1.
const MAX_DIGITS = 7;
const TIME_GRID = 0.2; // multiple of the timing tolerance
const FINEST_TIME = 1; // ms, when the tolerance is 0 or "constant"

// decimals of a fraction that split 1 into at least `steps` steps
const decimals = (steps: number) => Math.min(MAX_DIGITS, Math.max(0, Math.ceil(Math.log10(steps))));

// Decimals of a key time, which is a fraction of a cycle of `playTime` real ms. The CSS
// method writes the same fraction as a percentage.
function keyTimeDigits(playTime: number, tolerance: number | "constant"): number {
  const coarse = tolerance !== "constant" && tolerance > 0;
  return decimals(playTime / (coarse ? TIME_GRID * tolerance : FINEST_TIME));
}

// drops a key that rounded to the same text as the one before it
const dedupe = (keys: string[]) => keys.filter((k, i) => k !== keys[i - 1]);

// Formats an element on one line if it fits in 80 columns, otherwise one attribute per line.
// Children are indented two spaces.
function element(name: string, attributes: string[], children: string[] = []): string {
  const inline = [`<${name}`, ...attributes].join(" ");
  const fits = inline.length + 3 <= 80;
  const open = fits ? inline : [`<${name}`, ...attributes.map((a) => `  ${a}`)].join("\n");
  if (children.length === 0) return open + (fits ? " />" : "\n/>");
  const inner = children.map((c) => c.replace(/^/gm, "  ")).join("\n");
  return `${open}${fits ? ">" : "\n>"}\n${inner}\n</${name}>`;
}
