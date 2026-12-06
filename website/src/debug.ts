import { signal } from "@preact/signals";
import type { Layer } from "./prefs";

// debug mode's layers over selected strokes,
// in pipeline order
export const LAYERS: Record<Layer, { label: string; color: string }> = {
  points: { label: "Points", color: "#f59e0b" },
  samples: { label: "Samples", color: "#22c55e" },
  nodes: { label: "Nodes", color: "#06b6d4" },
  handles: { label: "Handles", color: "#ec4899" },
  curve: { label: "Curve", color: "#06b6d4" },
  outline: { label: "Path", color: "#8b5cf6" },
  outlineNodes: { label: "Nodes", color: "#8b5cf6" },
  outlineHandles: { label: "Handles", color: "#ef4444" },
};

// the panel's rows of toggles
export const LAYER_GROUPS: { label: string; layers: Layer[] }[] = [
  { label: "Centerline", layers: ["points", "samples", "nodes", "handles", "curve"] },
  { label: "Outline", layers: ["outline", "outlineNodes", "outlineHandles"] },
];

// ms since the selected strokes began, set by the panel
// null shows them finished
export const scrub = signal<number | null>(null);
