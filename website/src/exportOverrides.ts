import { savedSignal } from "./storage";

// belong to the drawing
export type ExportOverrides = {
  // null fits the ink, margin doesn't change it
  // `ratio`: exact, so locked edits don't drift
  size: { width: number; height: number; ratio: number } | null;
  margin: number;
  // null means each stroke's natural decimals
  precision: number | null;
  background: string | null;
  darkMode: boolean;
  // keyed by drawn color
  // missing light uses drawn, missing dark uses light
  light: Record<string, string>;
  dark: Record<string, string>;
  // undefined uses background
  darkBackground: string | null | undefined;
  // names the drawing and its .scrawl
  // empty uses DEFAULT_TITLE
  title: string;
  // empty uses the title
  fileName: string;
};
export const NO_OVERRIDES: ExportOverrides = {
  size: null,
  margin: 0,
  precision: null,
  background: null,
  darkMode: false,
  light: {},
  dark: {},
  darkBackground: undefined,
  title: "",
  fileName: "",
};
export const DEFAULT_TITLE = "untitled drawing";

// a file name without its extension
// a typed format extension or .scrawl isn't doubled
export const stem = (name: string, fallback: string) =>
  name.trim().replace(/\.(svg|png|gif|mp4|scrawl)$/i, "") || fallback;

export const overrides = savedSignal<ExportOverrides>("rescrawl-overrides-1", NO_OVERRIDES);
