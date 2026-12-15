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
  nodes: { label: "Nodes", color: ACCENT },
  handles: { label: "Handles", color: ACCENT, line: ACCENT_LINE },
  outlineNodes: { label: "Nodes", color: "#0d9488" },
  outlineHandles: { label: "Handles", color: "#14b8a6", line: "#99f6e4" },
};

// the panel's rows of toggles
export const LAYER_GROUPS: { label: string; layers: Layer[] }[] = [
  { label: "Centerline", layers: ["nodes", "handles"] },
  { label: "Outline", layers: ["outlineNodes", "outlineHandles"] },
];

// the layers node editing draws itself
export const EDIT_LAYERS: Layer[] = ["nodes", "handles"];
