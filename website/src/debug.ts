import { signal } from "@preact/signals";
import type { Layer } from "./prefs";

// what's to press, hover and pick, and the selection
export const ACCENT = "#2563eb";
// lines that matter less: segments while editing them,
// handle lines
export const ACCENT_LINE = "#93c5fd";

// debug mode's layers over selected strokes,
// in pipeline order
// `line`: a lighter tint for the lines between dots,
// so the dots stand out
export const LAYERS: Record<Layer, { label: string; color: string; line?: string }> = {
  points: { label: "Points", color: "#ef4444" },
  samples: { label: "Samples", color: "#eab308" },
  nodes: { label: "Nodes", color: ACCENT },
  handles: { label: "Handles", color: ACCENT, line: ACCENT_LINE },
  outlineNodes: { label: "Nodes", color: "#0d9488" },
  outlineHandles: { label: "Handles", color: "#14b8a6", line: "#99f6e4" },
};

// the panel's rows of toggles
export const LAYER_GROUPS: { label: string; layers: Layer[] }[] = [
  { label: "Input", layers: ["points", "samples"] },
  { label: "Centerline", layers: ["nodes", "handles"] },
  { label: "Outline", layers: ["outlineNodes", "outlineHandles"] },
];

// for strokes with their input in memory
export const INPUT_LAYERS: Layer[] = ["points", "samples"];

// a point and a sample within SAME_PX of each other,
// when both are shown: the mix of their red and yellow
export const SAME_COLOR = "#f97316";
export const SAME_PX = 1;

// ms into the selected strokes' playback, set by the
// panel; null shows them finished
export const scrub = signal<number | null>(null);
export const MAX_PAUSE = 500; // ms between strokes in it

// the layers node editing draws itself
export const EDIT_LAYERS: Layer[] = ["nodes", "handles"];
