import { BRUSH_DEFAULTS, type Point, type Stroke } from "./stroke.ts";

// .scrawl files: one stroke per line, made of points separated by ";".
// a point is x,y,t followed by optional fields (pressure, tiltX, tiltY)
// first point of stroke is absolute, rest are relative
// "#" starts a comment/directive line like "# brush=… size=… color=… zoom=…"
//
//   # scrawl 1
//   # brush=brush size=16 color=#000000 zoom=1
//   12.5,40.25,1764301234567.8;2.5,1.75,16.7;3,1.5,16.6

// 1 / precision
const XY = 100;
const T = 10;
const P = 1000;

type Style = Pick<Stroke, "brush" | "size" | "color" | "zoom">;

// TODO: cache in a WeakMap for perf
export function toScrawl(strokes: Stroke[]): string {
  let out = "# scrawl 1\n";
  let style = "";
  for (const s of strokes) {
    const next = `# brush=${s.brush} size=${s.size} color=${s.color} zoom=${s.zoom}\n`;
    if (next !== style) out += next;
    style = next;
    const withP = s.points.every((p) => p.p !== undefined);
    let prevX = 0;
    let prevY = 0;
    let prevT = 0;
    let prevP = 0;
    let line = "";
    for (const pt of s.points) {
      const x = Math.round(pt.x * XY);
      const y = Math.round(pt.y * XY);
      const t = Math.round(pt.t * T);
      if (line !== "") line += ";";
      line += (x - prevX) / XY + "," + (y - prevY) / XY + "," + (t - prevT) / T;
      prevX = x;
      prevY = y;
      prevT = t;
      if (withP) {
        const p = Math.round(pt.p! * P);
        line += "," + (p - prevP) / P;
        prevP = p;
      }
    }
    out += line;
    out += "\n";
  }
  return out;
}

export function fromScrawl(text: string): Stroke[] {
  const style: Style = { brush: "pen", ...BRUSH_DEFAULTS.pen, zoom: 1 };
  const strokes: Stroke[] = [];
  for (const [i, raw] of text.split("\n").entries()) {
    const line = raw.trim();
    if (line === "") continue;

    const fail = (why: string) => {
      throw new Error(`line ${i + 1}: ${why}`);
    };
    if (line.startsWith("#")) {
      for (const token of line.slice(1).trim().split(/\s+/)) {
        const [key, value] = token.split("=");
        if (value === undefined) continue;

        if (key === "brush") {
          if (value !== "pen" && value !== "brush") fail(`unknown brush "${value}"`);
          style.brush = value as Style["brush"];
        } else if (key === "size" || key === "zoom") {
          const n = Number(value);
          if (!(Number.isFinite(n) && n > 0)) fail(`${key} must be a positive number`);
          style[key] = n;
        } else if (key === "color") {
          // exports write color unescaped
          if (!/^#[0-9a-f]{6}$/i.test(value)) fail(`color "${value}" isn't #rrggbb`);
          style.color = value;
        }
      }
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
      points.push(withP ? { x, y, t, p } : { x, y, t });
    }
    strokes.push({ points, ...style });
  }
  return strokes;
}
