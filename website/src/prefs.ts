import { savedSignal } from "./storage";

// for the pen, brush and eraser
export type CursorStyle = "crosshair" | "circle" | "both";

// on the page, under the drawing
export type Pattern = "none" | "dots" | "lines";

// trackpad scrolling pans, mouse wheel zooms
// pinches and Ctrl+scroll zoom with either
export type ScrollDevice = "trackpad" | "mouse";

export type BrushScaling = "canvas" | "screen";

// what debug mode draws over selected strokes
export type Layer = "points" | "samples" | "nodes" | "handles" | "outlineNodes" | "outlineHandles";

export type Prefs = {
  cursor: CursorStyle;
  pattern: Pattern;
  spacing: number; // of the middle layer, drawing px
  scroll: ScrollDevice;
  brushScaling: BrushScaling;
  debug: boolean;
  layers: Layer[];
};
export const prefs = savedSignal<Prefs>("rescrawl-prefs-1", {
  cursor: "crosshair",
  pattern: "none",
  spacing: 48,
  scroll: "trackpad",
  brushScaling: "canvas",
  debug: false,
  layers: ["nodes", "handles"],
});
