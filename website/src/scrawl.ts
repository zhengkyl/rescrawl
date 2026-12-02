import { BRUSH_DEFAULTS, type Point, type Stroke } from "./stroke";

// .scrawl files: one stroke per line, points separated by ";". A point is x,y,t with an
// optional pen pressure p. The first point of a stroke is absolute, and each later one holds
// the differences from the point before it, which keeps wall-clock times short.
// A line starting with "#" is a comment that readers can skip. "# style=… size=… color=…
// zoom=…" sets those fields for the strokes after it; keys it doesn't know are ignored.
//
//   # scrawl 1
//   # style=brush size=16 color=#000000 zoom=1
//   12.5,40.25,1764301234567.8;2.5,1.75,16.7;3,1.5,16.6

// decimals kept for x and y in drawing px, t in ms, and p
const XY = 2;
const T = 1;
const P = 3;

// fixed decimals with trailing zeros dropped; -0 prints as 0
const fmt = (n: number, d: number) => String(Number(n.toFixed(d)));
const round = (n: number, d: number) => Number(n.toFixed(d));

type Style = Pick<Stroke, "style" | "size" | "color" | "zoom">;

const styleLine = (s: Style) => `# style=${s.style} size=${s.size} color=${s.color} zoom=${s.zoom}`;

export function toScrawl(strokes: Stroke[]): string {
  const lines = ["# scrawl 1"];
  let style = "";
  for (const s of strokes) {
    const next = styleLine(s);
    if (next !== style) lines.push(next);
    style = next;
    // pressure is written when each point has it
    const withP = s.points.every((p) => p.p !== undefined);
    // Differences are taken between rounded values, so rounding doesn't build up. Starting
    // from zeros makes the first point's differences its absolute values.
    let prev = { x: 0, y: 0, t: 0, p: 0 };
    const points = s.points.map((pt) => {
      const cur = {
        x: round(pt.x, XY),
        y: round(pt.y, XY),
        t: round(pt.t, T),
        p: round(pt.p ?? 0, P),
      };
      const values = [fmt(cur.x - prev.x, XY), fmt(cur.y - prev.y, XY), fmt(cur.t - prev.t, T)];
      if (withP) values.push(fmt(cur.p - prev.p, P));
      prev = cur;
      return values.join(",");
    });
    lines.push(points.join(";"));
  }
  return lines.join("\n") + "\n";
}

// Reads a .scrawl file. Values after p are ignored. Throws an Error naming the line for a
// point that isn't at least 3 numbers, or a style with an unknown pen or a size or zoom that
// isn't positive.
export function fromScrawl(text: string): Stroke[] {
  const style: Style = { style: "pen", ...BRUSH_DEFAULTS.pen, zoom: 1 };
  const strokes: Stroke[] = [];
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    const fail = (why: string) => {
      throw new Error(`line ${i + 1}: ${why}`);
    };
    if (line === "") return;
    if (line.startsWith("#")) {
      for (const token of line.slice(1).trim().split(/\s+/)) {
        const [key, value] = token.split("=");
        if (value === undefined) continue;
        if (key === "style") {
          if (value !== "pen" && value !== "brush") fail(`unknown style "${value}"`);
          style.style = value as Style["style"];
        } else if (key === "size" || key === "zoom") {
          const n = Number(value);
          if (!(Number.isFinite(n) && n > 0)) fail(`${key} must be a positive number`);
          style[key] = n;
        } else if (key === "color") {
          style.color = value;
        }
      }
      return;
    }
    const points: Point[] = [];
    let x = 0;
    let y = 0;
    let t = 0;
    let p = 0;
    for (const token of line.split(";")) {
      const values = token.split(",").map(Number);
      if (values.length < 3 || values.some((v) => !Number.isFinite(v))) {
        fail(`"${token}" isn't at least x,y,t and all numeric`);
      }
      x += values[0];
      y += values[1];
      t += values[2];
      if (values.length >= 4) p += values[3];
      points.push(values.length >= 4 ? { x, y, t, p } : { x, y, t });
    }
    strokes.push({ points, ...style });
  });
  return strokes;
}
