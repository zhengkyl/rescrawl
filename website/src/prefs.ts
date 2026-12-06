import { savedSignal } from "./storage";

// for the pen, brush and eraser
// circle is the tool's outline, always on for the eraser
export type CursorStyle = "crosshair" | "both" | "circle";

export type Texture = "none" | "dots" | "lines";

// trackpad scrolling pans, the mouse wheel zooms
// pinches and Ctrl+scroll zoom with either
export type ScrollDevice = "trackpad" | "mouse";

// what debug mode draws over selected strokes
export type Layer =
  | "points"
  | "samples"
  | "nodes"
  | "handles"
  | "curve"
  | "outline"
  | "outlineNodes"
  | "outlineHandles";

export type Prefs = {
  cursor: CursorStyle;
  texture: Texture;
  spacing: number; // of the middle layer, drawing px
  scroll: ScrollDevice;
  debug: boolean;
  layers: Layer[];
};
export const prefs = savedSignal<Prefs>("rescrawl-prefs-1", {
  cursor: "crosshair",
  texture: "none",
  spacing: 48,
  scroll: "trackpad",
  debug: false,
  layers: ["points", "nodes", "handles", "curve"],
});
