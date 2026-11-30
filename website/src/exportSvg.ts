import { type CubicNode, fitPath, gridDigits } from "rescrawl";
import { type InkOptions, StrokeInk } from "./ink";
import { type Stroke, replayTimes, strokeEnd, strokeStart } from "./stroke";

// Clock for the CSS method: ms into the drawing. The initial value is huge so the drawing
// shows finished where the animation doesn't run.
export const CLOCK = { name: "--t", syntax: "<number>", inherits: true, initialValue: "1e9" };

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
// `method`: "smil" uses measured path lengths and plays in older browsers; "css" needs
// @property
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
  const t = timing(strokes, o);
  const method = o.play === "off" ? null : o.method;
  // Natural decimals: the fit tolerance in output px decides how fine the grid needs to be.
  // A larger output needs fewer decimals.
  const natural = fitted.map((f) => gridDigits(f.tolerance * place.scale));
  const digits = natural.map((n) => Math.min(o.precision ?? n, n));

  // `own`: stroke and width attributes, empty when the path's group sets them
  function path(i: number, own: string[]): string {
    const { d, length } = pathData(fitted[i], digits[i], place);
    const attributes = [`d="${d}"`, ...own];
    if (method === "css") {
      attributes.push(
        `pathLength="1"`,
        `style="--start: ${t.starts[i]}; --duration: ${t.durations[i]}"`,
      );
    }
    if (method !== "smil") return element("path", attributes);
    // The dash length rounds the path length up by 0.1 so the dash covers the path, and the
    // gap is twice as long. An offset of the dash length hides the path; offset 0 shows it.
    const dash = Math.ceil(length * 10) / 10 + 0.1;
    attributes.push(`stroke-dasharray="${num(dash)} ${num(2 * dash)}"`);
    // keyTimes are fractions of the cycle
    const at = (ms: number) => String(Math.round((1e5 * ms) / t.cycle) / 1e5);
    const end = t.starts[i] + t.durations[i];
    const hidden = num(dash);
    // A reset plays the drawing backwards, so the path retracts from its end to its start
    // over the reset's span of its drawing time.
    const values =
      t.reset > 0 ? [hidden, hidden, "0", "0", hidden, hidden] : [hidden, hidden, "0", "0"];
    const keyTimes =
      t.reset > 0
        ? ["0", at(t.starts[i]), at(end), at(t.backwards(end)), at(t.backwards(t.starts[i])), "1"]
        : ["0", at(t.starts[i]), at(end), "1"];
    const animate = element("animate", [
      `attributeName="stroke-dashoffset"`,
      `values="${values.join(";")}"`,
      `keyTimes="${keyTimes.join(";")}"`,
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
      ...(method === "css" ? cssClock(t, o) : []),
      ...(method && still && o.respectReducedMotion
        ? reducedMotion(method, delayed, t.reset > 0)
        : []),
      ...(scheme === "auto" ? media("prefers-color-scheme: dark", dark) : []),
      ...(scheme === "dark" ? dark : []),
    ];
    if (rules.length === 0) return [];
    const lines = rules.map((r) => `    ${r}`);
    // CDATA because XML parsers read the "<" in "<number>" as a tag. It wraps the full style
    // because SVGO rewrites a style element as one text node.
    if (method === "css") return ["  <style><![CDATA[", ...lines, "  ]]></style>"];
    return ["  <style>", ...lines, "  </style>"];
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
// `drawn`: drawing time when the last stroke ends
// `reset`: drawing time of the backwards play at the end of a loop; 0 without one
// `backwards`: maps a drawing time to when the reset passes it, from `drawn` at the reset's
// start back to 0 at the cycle's end
// `cycle`: drawing time of one play-through, including the hold and reset when looping
// `playTime`: `cycle` in real ms at the chosen speed
type Timing = {
  starts: number[];
  durations: number[];
  drawn: number;
  reset: number;
  backwards: (ms: number) => number;
  cycle: number;
  playTime: number;
};

function timing(strokes: Stroke[], o: ExportOptions): Timing {
  // maxPause is in real ms like the delay and hold, so the cap in drawing time scales with
  // the speed
  const { offsets } = replayTimes(strokes, o.maxPause * o.speed);
  const starts = strokes.map((s, i) => Math.round(strokeStart(s) - offsets[i]));
  const durations = strokes.map((s) => Math.max(1, Math.round(strokeEnd(s) - strokeStart(s))));
  const drawn = Math.max(1, ...starts.map((start, i) => start + durations[i]));
  // the hold and reset are in real ms, so scale them into drawing time
  const loop = o.play === "loop";
  const hold = loop ? Math.round(o.hold * o.speed) : 0;
  const reset = loop ? Math.round(o.reset * o.speed) : 0;
  const cycle = drawn + hold + reset;
  return {
    starts,
    durations,
    drawn,
    reset,
    backwards: (ms) => drawn + hold + reset * (1 - ms / drawn),
    cycle,
    playTime: Math.round(cycle / o.speed),
  };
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

const dist = (a: P, b: P) => Math.hypot(b[0] - a[0], b[1] - a[1]);
const mid = (a: P, b: P): P => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

// Cubic arc length: the true length lies between the chord and the control polygon. Split in
// half until they agree within 0.01, then take their mean.
function cubicLength(a: P, b: P, c: P, d: P, depth = 0): number {
  const chord = dist(a, d);
  const polygon = dist(a, b) + dist(b, c) + dist(c, d);
  if (polygon - chord < 0.01 || depth > 16) return (chord + polygon) / 2;
  const ab = mid(a, b);
  const bc = mid(b, c);
  const cd = mid(c, d);
  const abc = mid(ab, bc);
  const bcd = mid(bc, cd);
  const m = mid(abc, bcd);
  return cubicLength(a, ab, abc, m, depth + 1) + cubicLength(m, bcd, cd, d, depth + 1);
}

// CSS method: one animation on <svg> runs --t from 0 to the cycle length, once or on loop,
// and holds it at 0 during the delay. Each path computes its dash offset from the playhead
// --p, --start and --duration. pathLength="1" makes a dash of 1 and a gap of 2 cover the
// path: offset 1 hides it, offset 0 shows it.
// Without a reset --p is --t. With one, --p follows --t until the reset starts and then runs
// back from the drawing's end to 0; the min() picks whichever is smaller.
function cssClock(t: Timing, o: ExportOptions): string[] {
  const resetStart = t.cycle - t.reset;
  const playhead =
    t.reset > 0
      ? `min(var(${CLOCK.name}), ${t.drawn} * (1 - (var(${CLOCK.name}) - ${resetStart}) / ${t.reset}))`
      : `var(${CLOCK.name})`;
  return [
    `@property ${CLOCK.name} {`,
    `  syntax: "${CLOCK.syntax}";`,
    `  inherits: ${CLOCK.inherits};`,
    `  initial-value: ${CLOCK.initialValue};`,
    "}",
    "@keyframes clock {",
    "  from {",
    `    ${CLOCK.name}: 0;`,
    "  }",
    "  to {",
    `    ${CLOCK.name}: ${t.cycle};`,
    "  }",
    "}",
    "svg {",
    `  animation: clock ${t.playTime}ms linear ${o.delay}ms ${o.play === "loop" ? "infinite both" : "both"};`,
    `  --p: ${playhead};`,
    "}",
    "path {",
    "  stroke-dasharray: 1 2;",
    "  stroke-dashoffset: clamp(0px, (1 - (var(--p) - var(--start)) / var(--duration)) * 1px, 1px);",
    "}",
  ];
}

// Shows the drawing finished when the viewer asks for reduced motion. For CSS, animation: none
// leaves --t at its huge initial value. With a reset, --p would run backwards from there, so
// it is set to --t. For SMIL, !important declarations override the animated values, so the
// paths show drawn and the delay's <set> is overridden.
function reducedMotion(method: "smil" | "css", delayed: boolean, reset: boolean): string[] {
  const rules =
    method === "css"
      ? ["svg {", "  animation: none;", ...(reset ? [`  --p: var(${CLOCK.name});`] : []), "}"]
      : [
          "path {",
          "  stroke-dashoffset: 0 !important;",
          "}",
          ...(delayed ? ["g {", "  visibility: visible !important;", "}"] : []),
        ];
  return media("prefers-reduced-motion: reduce", rules);
}

const num = (n: number) => String(Math.round(n * 100) / 100);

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
