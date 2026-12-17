import type { WidthPoint } from "rescrawl";
import { cached } from "./cached.ts";
import { type InkTexture, newId, type Stroke, type StrokeNode } from "./stroke.ts";

// .scrawl files, see ../scrawl-format.md
//
//   # scrawl 2
//   # size=16 color=#000000 zoom=1[ texture=size,shift,octaves][ layer=-1]
//   x,y,t,inX,inY,outX,outY[,dur][,c];…
//   ~place,width[,ms,width]…;…

const FORMAT = "# scrawl 2";

// 1 / precision of places
const PLACE = 1000;

// 1 / precision, a power of 10 at most `step`
const gridOf = (step: number) => 10 ** Math.max(0, Math.ceil(Math.log10(1 / step)));

// screen px
const XY_STEP = 0.02;
const WIDTH_STEP = 0.04;

// a stroke's lines after its "#" line
const linesOf = cached((s: Stroke) => {
  const nodes = `${writeNodes(s)}\n`;
  return s.widths == null ? nodes : `${nodes}~${writeWidths(s.widths, s.size * s.zoom)}\n`;
});

export function toScrawl(strokes: Stroke[]): string {
  let out = `${FORMAT}\n`;
  let style = "";
  for (const s of strokes) {
    let next = `# size=${s.size} color=${s.color} zoom=${s.zoom}`;
    if (s.texture != null) {
      const { size, shift, octaves } = s.texture;
      next += ` texture=${size},${shift},${octaves}`;
    }
    if (s.behind) next += " layer=-1";
    next += "\n";
    if (next !== style) out += next;
    style = next;
    out += linesOf(s);
  }
  return out;
}

// whole grid steps from the last value, so rounding
// doesn't add up
function stepper(grid: number) {
  let last = 0;
  return (v: number) => {
    const at = Math.round(v * grid);
    const step = at - last;
    last = at;
    return step / grid;
  };
}

function writeNodes({ nodes, zoom }: Stroke): string {
  const grid = gridOf(XY_STEP / zoom);
  const x = stepper(grid);
  const y = stepper(grid);
  const t = stepper(1);
  const off = (v: number, from: number) => (Math.round(v * grid) - Math.round(from * grid)) / grid;
  return nodes
    .map((n) => {
      const values: (number | string)[] = [x(n.x), y(n.y), t(n.t)];
      values.push(off(n.ix, n.x), off(n.iy, n.y), off(n.ox, n.x), off(n.oy, n.y));
      const dur = Math.round(n.t + n.dur) - Math.round(n.t);
      if (dur > 0) values.push(dur);
      if (n.corner) values.push("c");
      return values.join(",");
    })
    .join(";");
}

// `px`: the size on screen
function writeWidths(widths: WidthPoint[], px: number): string {
  const at = stepper(PLACE);
  const w = stepper(gridOf(WIDTH_STEP / px));
  return widths
    .map((p) => {
      const values = [at(p.at), w(p.w)];
      const t = stepper(1);
      for (const g of p.grow ?? []) values.push(t(g.t), w(g.w));
      return values.join(",");
    })
    .join(";");
}

type Fail = (why: string) => never;

function numbers(token: string, fail: Fail): number[] {
  return token.split(",").map((value) => {
    const n = Number(value);
    if (value.trim() === "" || !Number.isFinite(n)) fail(`"${token}" isn't all numbers`);
    return n;
  });
}

function readNodes(line: string, fail: Fail): StrokeNode[] {
  let x = 0;
  let y = 0;
  let t = 0;
  return line.split(";").map((token, i) => {
    const corner = token.endsWith(",c");
    const values = numbers(corner ? token.slice(0, -2) : token, fail);
    if (values.length !== 7 && values.length !== 8) {
      fail(`node "${token}" isn't x,y,t and 4 handle numbers`);
    }
    const [dx, dy, dt, ix, iy, ox, oy, dur = 0] = values;
    // playback follows the nodes in time
    if ((i > 0 && dt < 0) || dur < 0) fail(`node "${token}" goes back in time`);
    x += dx;
    y += dy;
    t += dt;
    return { x, y, t, dur, ix: x + ix, iy: y + iy, ox: x + ox, oy: y + oy, corner };
  });
}

function readTexture(token: string, fail: Fail): InkTexture {
  const [size, shift, octaves, ...more] = numbers(token, fail);
  // noise takes longer to draw with each octave
  const ok = size > 0 && shift >= 0 && Number.isInteger(octaves) && octaves >= 1 && octaves <= 8;
  if (!ok || more.length > 0) fail(`texture "${token}" isn't size,shift,octaves, at most 8`);
  return { size, shift, octaves };
}

// `last`: the last node's index
function readWidths(line: string, last: number, fail: Fail): WidthPoint[] {
  let at = 0;
  let w = 0;
  return line.split(";").map((token) => {
    const [step, dw, ...rest] = numbers(token, fail);
    if (dw == null || rest.length % 2 > 0) fail(`width "${token}" isn't in pairs`);
    if (step < 0) fail(`width "${token}" goes back along the line`);
    // a sum of fractions falls just off the node
    at = Math.round((at + step) * PLACE) / PLACE;
    if (at > last) fail(`width "${token}" is past the last node`);
    const widen = (by: number) => {
      w += by;
      // outlines could come out thousands wide
      if (w < -1e-6 || w > 1 + 1e-6) fail(`width ${w} isn't from 0 to 1`);
      return w;
    };
    const point: WidthPoint = { at, w: widen(dw) };
    let t = 0;
    for (let i = 0; i < rest.length; i += 2) {
      if (rest[i] < 0) fail(`width "${token}" goes back in time`);
      t += rest[i];
      (point.grow ??= []).push({ t, w: widen(rest[i + 1]) });
    }
    return point;
  });
}

export function fromScrawl(text: string): Stroke[] {
  const strokes: Stroke[] = [];
  let style: Pick<Stroke, "size" | "color" | "zoom" | "texture" | "behind"> | null = null;
  let first = true;
  for (const [i, raw] of text.split("\n").entries()) {
    const line = raw.trim();
    if (line === "") continue;

    const fail: Fail = (why) => {
      throw new Error(`line ${i + 1}: ${why}`);
    };
    if (first) {
      if (line !== FORMAT) fail(`a drawing starts with "${FORMAT}"`);
      first = false;
      continue;
    }
    if (line.startsWith("#")) {
      // a comment sets nothing
      if (!/\w=/.test(line)) continue;
      const values = new Map(
        line.split(/\s+/).map((token) => token.split("=", 2) as [string, string]),
      );
      const positive = (key: string) => {
        const n = Number(values.get(key));
        if (!(Number.isFinite(n) && n > 0)) fail(`${key} must be a positive number`);
        return n;
      };
      const color = values.get("color") ?? "";
      // exports write color unescaped
      if (!/^#[0-9a-f]{6}$/i.test(color)) fail(`color "${color}" isn't #rrggbb`);
      style = { size: positive("size"), color, zoom: positive("zoom") };
      const texture = values.get("texture");
      if (texture != null) style.texture = readTexture(texture, fail);
      const layer = values.get("layer");
      if (layer != null) {
        if (layer !== "-1") fail(`layer "${layer}" isn't -1`);
        style.behind = true;
      }
      continue;
    }
    if (line.startsWith("~")) {
      const above = strokes[strokes.length - 1];
      if (above == null || above.widths != null) fail("widths need a stroke above");
      above.widths = readWidths(line.slice(1), above.nodes.length - 1, fail);
      continue;
    }
    if (style == null) fail("a stroke needs a size, color and zoom above");
    strokes.push({ id: newId(), nodes: readNodes(line, fail), ...style! });
  }
  return strokes;
}
