import { type Preset, PRESET_LOOKS } from "./stroke.ts";

export type Point = { x: number; y: number; t: number; p?: number };

// a stroke's input, for tests and tuning the settings
export type Recording = {
  points: Point[];
  zoom: number;
  brush: Preset; // what its brush started as
  size: number;
  color: string;
  // missing when unknown
  pointer?: string; // PointerEvent.pointerType
  dpr?: number; // window.devicePixelRatio
  knobs?: Record<string, unknown>; // the app's settings
  // the curve wanted, edited by hand
  nodes?: EditNode[];
};

// `t`: the input's time at the node
// `ix, iy`, `ox, oy`: the handles in and out,
// on the node at the ends
// `edited`: changed by hand, where tests compare the fit
export type EditNode = {
  x: number;
  y: number;
  t: number;
  ix: number;
  iy: number;
  ox: number;
  oy: number;
  corner: boolean;
  edited: boolean;
};

// .rawscrawl files: one stroke per line, made of points separated by ";".
// a point is x,y,t followed by optional fields (pressure, tiltX, tiltY)
// first point of stroke is absolute, rest are relative
// "#" starts a comment/directive line like "# brush=… size=… color=… zoom=…"
// pointer and dpr say what input drew the strokes.
// they hold until the next directive line,
// so a directive line without them means unknown
// "~" starts the curve of the stroke above, edited by
// hand: nodes separated by ";", each x,y,t, then the
// handles in and out relative to it, then flags,
// "c" for a corner and "e" for edited.
// x,y,t are relative to the last node's,
// the first t to the stroke's first point
// "# knobs" sets the app's settings the strokes after it
// were drawn with, as JSON
//
//   # rawscrawl 1
//   # brush=brush size=16 color=#000000 zoom=1 pointer=mouse dpr=1.25
//   12.5,40.25,1764301234567.8;2.5,1.75,16.7;3,1.5,16.6
//   ~12.5,40.25,0,0,0,1.5,0.5;5.5,3.5,33.3,-1,-1,0,0,ce

const FORMAT = "# rawscrawl 1";
const KNOBS = "# knobs ";

// 1 / precision
const XY = 100;
const T = 10;
const P = 1000;

type Style = Pick<Recording, "brush" | "size" | "color" | "zoom" | "pointer" | "dpr">;

// `notes`: comments after the first line
export function writeRecordings(strokes: Recording[], notes: string[] = []): string {
  let out = `${FORMAT}\n`;
  // an "=" would read as a directive
  for (const note of notes) out += `# ${note.replaceAll("=", " ")}\n`;
  let knobs = "";
  let style = "";
  for (const s of strokes) {
    const set = s.knobs == null ? "" : `${KNOBS}${JSON.stringify(s.knobs)}\n`;
    if (set !== knobs) out += set;
    knobs = set;
    let next = `# brush=${s.brush} size=${s.size} color=${s.color} zoom=${s.zoom}`;
    // pointerType is "" when the browser can't tell
    if (s.pointer) next += ` pointer=${s.pointer}`;
    if (s.dpr != null) next += ` dpr=${s.dpr}`;
    next += "\n";
    if (next !== style) out += next;
    style = next;
    out += `${writePoints(s.points)}\n`;
    if (s.nodes != null) out += `~${writeNodes(s.nodes, s.points[0].t)}\n`;
  }
  return out;
}

function writePoints(points: Point[]): string {
  const withP = points.every((p) => p.p != null);
  let prevX = 0;
  let prevY = 0;
  let prevT = 0;
  let prevP = 0;
  return points
    .map((pt) => {
      const x = Math.round(pt.x * XY);
      const y = Math.round(pt.y * XY);
      const t = Math.round(pt.t * T);
      let values = (x - prevX) / XY + "," + (y - prevY) / XY + "," + (t - prevT) / T;
      prevX = x;
      prevY = y;
      prevT = t;
      if (withP) {
        const p = Math.round(pt.p! * P);
        values += "," + (p - prevP) / P;
        prevP = p;
      }
      return values;
    })
    .join(";");
}

function writeNodes(nodes: EditNode[], start: number): string {
  let prevX = 0;
  let prevY = 0;
  let prevT = Math.round(start * T);
  return nodes
    .map((n) => {
      const x = Math.round(n.x * XY);
      const y = Math.round(n.y * XY);
      const t = Math.round(n.t * T);
      const values = [
        (x - prevX) / XY,
        (y - prevY) / XY,
        (t - prevT) / T,
        (Math.round(n.ix * XY) - x) / XY,
        (Math.round(n.iy * XY) - y) / XY,
        (Math.round(n.ox * XY) - x) / XY,
        (Math.round(n.oy * XY) - y) / XY,
      ];
      prevX = x;
      prevY = y;
      prevT = t;
      const flags = (n.corner ? "c" : "") + (n.edited ? "e" : "");
      return values.join(",") + (flags === "" ? "" : `,${flags}`);
    })
    .join(";");
}

function readNodes(line: string, start: number, fail: (why: string) => never): EditNode[] {
  const nodes: EditNode[] = [];
  let x = 0;
  let y = 0;
  let t = start;
  for (const token of line.split(";")) {
    const values = token.split(",");
    const flags = values.length === 8 ? values.pop()! : "";
    const [dx, dy, dt, ix, iy, ox, oy] = values.map(Number);
    if (values.length !== 7 || !values.every((v) => v !== "" && Number.isFinite(Number(v)))) {
      fail(`node "${token}" isn't x,y,t and 4 handle numbers`);
    }
    if (!/^c?e?$/.test(flags)) fail(`node flags "${flags}" aren't "c", "e" or "ce"`);
    // widths are looked up in time order
    if (dt < 0) fail(`node "${token}" goes back in time`);
    x += dx;
    y += dy;
    t += dt;
    nodes.push({
      x,
      y,
      t,
      ix: x + ix,
      iy: y + iy,
      ox: x + ox,
      oy: y + oy,
      corner: flags.includes("c"),
      edited: flags.includes("e"),
    });
  }
  return nodes;
}

export function readRecordings(text: string): Recording[] {
  const style: Style = { brush: "pen", ...PRESET_LOOKS.pen, zoom: 1 };
  const strokes: Recording[] = [];
  let knobs: Recording["knobs"];
  let first = true;
  for (const [i, raw] of text.split("\n").entries()) {
    const line = raw.trim();
    if (line === "") continue;

    const fail = (why: string): never => {
      throw new Error(`line ${i + 1}: ${why}`);
    };
    if (first) {
      if (line !== FORMAT) fail(`a recording starts with "${FORMAT}"`);
      first = false;
      continue;
    }
    if (line.startsWith(KNOBS)) {
      try {
        knobs = JSON.parse(line.slice(KNOBS.length));
      } catch {
        fail("knobs aren't JSON");
      }
      continue;
    }
    if (line.startsWith("#")) {
      const tokens = line
        .slice(1)
        .trim()
        .split(/\s+/)
        .map((token) => token.split("="));
      // a directive line restates the input
      if (tokens.some(([, value]) => value != null)) {
        delete style.pointer;
        delete style.dpr;
      }
      for (const [key, value] of tokens) {
        if (value == null) continue;

        if (key === "brush") {
          if (value !== "pen" && value !== "brush") fail(`unknown brush "${value}"`);
          style.brush = value as Style["brush"];
        } else if (key === "size" || key === "zoom" || key === "dpr") {
          const n = Number(value);
          if (!(Number.isFinite(n) && n > 0)) fail(`${key} must be a positive number`);
          style[key] = n;
        } else if (key === "color") {
          // exports write color unescaped
          if (!/^#[0-9a-f]{6}$/i.test(value)) fail(`color "${value}" isn't #rrggbb`);
          style.color = value;
        } else if (key === "pointer" && value !== "") {
          style.pointer = value;
        }
      }
      continue;
    }
    if (line.startsWith("~")) {
      const above = strokes[strokes.length - 1];
      if (above == null || above.nodes != null) {
        fail("a curve line needs a stroke above");
      }
      above.nodes = readNodes(line.slice(1), above.points[0].t, fail);
      continue;
    }

    const points: Point[] = [];
    let x = 0;
    let y = 0;
    let t = 0;
    let p = 0;
    for (const token of line.split(";")) {
      const values = token.split(",");
      const withP = values.length >= 4;
      const dx = Number(values[0]);
      const dy = Number(values[1]);
      const dt = Number(values[2]);
      const dp = withP ? Number(values[3]) : 0;
      if (
        !Number.isFinite(dx) ||
        !Number.isFinite(dy) ||
        !Number.isFinite(dt) ||
        !Number.isFinite(dp)
      ) {
        fail(`"${token}" isn't at least x,y,t and all numeric`);
      }
      x += dx;
      y += dy;
      t += dt;
      p += dp;
      // PointerEvent.pressure, where the old app stored
      // 0 to 8192 and outlines came out thousands wide
      if (withP && (p < -0.001 || p > 1.001)) fail(`pressure ${p} isn't from 0 to 1`);
      points.push(withP ? { x, y, t, p } : { x, y, t });
    }
    strokes.push({ points, ...style, ...(knobs && { knobs }) });
  }
  return strokes;
}
