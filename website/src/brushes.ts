import { signal } from "@preact/signals";
import { type BrushKnobs, PRESET_KNOBS } from "./ink";
import { clamp } from "./math";
import { prefs } from "./prefs";
import { savedSignal } from "./storage";
import { type Preset, PRESET_LOOKS } from "./stroke";
import type { BrushArt } from "./toolArts";

// a number is a brush's id
export type Tool = number | "select" | "eraser" | "hand";

// A brush in the tray. It draws new strokes, finished
// ones keep what it made.
// `preset`: what it started as, for its size slider and
// its reset
// `art`: how it looks in the tray
export type Brush = {
  id: number;
  name: string;
  preset: Preset;
  art: BrushArt;
  size: number;
  color: string;
  knobs: BrushKnobs;
};

// it has no settings yet
export type Eraser = { id: "eraser"; name: string };
const ERASER: Eraser = { id: "eraser", name: "Eraser" };

export type TrayTool = Brush | Eraser;

export const PRESET_NAMES: Record<Preset, string> = { pen: "Pen", brush: "Brush" };

export const presetBrush = (preset: Preset): Omit<Brush, "id"> => ({
  name: PRESET_NAMES[preset],
  preset,
  art: preset,
  ...PRESET_LOOKS[preset],
  knobs: PRESET_KNOBS[preset],
});

// `tools`: in the tray's order
// `held`: the last brush held, its id
// bump when a knob's meaning, default or range changes
export const tray = savedSignal("rescrawl-tray-3", {
  tools: [
    { id: 1, ...presetBrush("pen") },
    { id: 2, ...presetBrush("brush") },
    ERASER,
  ] as TrayTool[],
  held: 2,
});

const isBrush = (t: TrayTool): t is Brush => t.id !== "eraser";
export const trayBrushes = (): Brush[] => tray.value.tools.filter(isBrush);

// none for the eraser and others
export const brushOf = (tool: Tool): Brush | undefined => trayBrushes().find((b) => b.id === tool);

// the one held, else the one held last
export const lastBrush = (): Brush | undefined => brushOf(tray.value.held) ?? trayBrushes()[0];

export function editBrush(id: number, patch: Partial<Brush>) {
  const tools = tray.value.tools.map((t) => (isBrush(t) && t.id === id ? { ...t, ...patch } : t));
  tray.value = { ...tray.value, tools };
}

// the last brush removed, for Undo
// `tool`: the one held then
export const removed = signal<{ brush: Brush; at: number; tool: Tool } | null>(null);

function insert(brush: Brush, at: number) {
  const { tools } = tray.value;
  tray.value = { ...tray.value, tools: [...tools.slice(0, at), brush, ...tools.slice(at)] };
  removed.value = null;
}

// puts it before the tool at `at`, and returns its id
export function addBrush(brush: Omit<Brush, "id">, at: number): number {
  const id = Math.max(0, ...trayBrushes().map((b) => b.id)) + 1;
  insert({ ...brush, id }, at);
  return id;
}

// returns the brush now nearest to its place, the next
// one first, none when it was the only one
export function removeBrush(id: number, tool: Tool): Brush | undefined {
  const { tools } = tray.value;
  const at = tools.findIndex((t) => t.id === id);
  const before = tools.slice(0, at);
  const after = tools.slice(at + 1);
  removed.value = { brush: brushOf(id)!, at, tool };
  tray.value = { ...tray.value, tools: [...before, ...after] };
  return after.find(isBrush) ?? before.reverse().find(isBrush);
}

export function undoRemove() {
  const { brush, at } = removed.value!;
  insert(brush, at);
}

// a brush's size on screen at this zoom
export const screenSize = (size: number, zoom: number): number =>
  prefs.value.brushScaling === "screen" ? size : size * zoom;

// a new stroke's size in drawing px, rounded for the
// saved file
export const strokeSize = (size: number, zoom: number): number =>
  prefs.peek().brushScaling === "screen" ? Number((size / zoom).toPrecision(3)) : size;

export const SIZE_RANGE: Record<Preset, { min: number; max: number; step: number }> = {
  pen: { min: 1, max: 20, step: 1 },
  brush: { min: 1, max: 60, step: 1 },
};

// each [ or ] press, as a factor
const SIZE_STEP = 1.2;

// to the next whole size up or down, within the
// brush's range
export function stepSize({ id, preset, size }: Brush, dir: 1 | -1) {
  const { min, max } = SIZE_RANGE[preset];
  const next =
    dir > 0
      ? Math.max(size + 1, Math.round(size * SIZE_STEP))
      : Math.min(size - 1, Math.round(size / SIZE_STEP));
  editBrush(id, { size: clamp(next, min, max) });
}
