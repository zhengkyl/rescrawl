// cursor over the canvas for the drawing tools (pen, brush, eraser): hardware crosshair, the
// tool's outline ring, or both
export type CursorStyle = "crosshair" | "both" | "circle";

// canvas texture; `spacing` is the middle layer's dot or line spacing in drawing px
export type Texture = "none" | "dots" | "lines";

// The device that scrolls. With a trackpad, two-finger scrolling pans; with a mouse, the
// wheel zooms and a middle-button drag pans. Pinches and Ctrl+scroll zoom with either.
export type ScrollDevice = "trackpad" | "mouse";

export type Prefs = {
  cursor: CursorStyle;
  texture: Texture;
  spacing: number;
  scroll: ScrollDevice;
};
export const PREFS_DEFAULTS: Prefs = {
  cursor: "crosshair",
  texture: "none",
  spacing: 48,
  scroll: "trackpad",
};
export const PREFS_STORAGE_KEY = "rescrawl-prefs-1";
