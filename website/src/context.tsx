import type { ReadonlySignal, Signal } from "@preact/signals";
import { createContext } from "preact";
import type { Dispatch, MutableRef, StateUpdater } from "preact/hooks";
import { useContext } from "preact/hooks";
import type { useCanvasView } from "./hooks/useCanvasView";
import type { Playhead } from "./hooks/usePlayhead";
import type { InkOptions } from "./ink";
import type { Prefs } from "./prefs";
import type { Brush, BrushSettings, ReplayOptions, ReplayTimes } from "./stroke";

export type Tool = Brush | "select" | "eraser" | "replay";

type AppContextValue = {
  view: ReturnType<typeof useCanvasView>;
  clock: Playhead;
  replay: Signal<ReplayOptions>;
  prefs: Signal<Prefs>;
  timing: ReadonlySignal<ReplayTimes>;
  inkOptions: InkOptions;
  setInkOptions: Dispatch<StateUpdater<InkOptions>>;
  brushes: Record<Brush, BrushSettings>;
  setBrushes: Dispatch<StateUpdater<Record<Brush, BrushSettings>>>;
  sizePreview: Signal<Brush | null>;
  tool: Tool;
  setTool: (tool: Tool) => void;
  // indices into strokes
  selected: number[];
  setSelected: (indices: number[]) => void;
  deleteSelected: () => void;
  undo: () => void;
  redo: () => void;
  // press that closed something
  // a tap does nothing more
  closingPress: MutableRef<PointerEvent | null>;
};

export const AppContext = createContext<AppContextValue>(null as unknown as AppContextValue);

export const useApp = () => useContext(AppContext);
