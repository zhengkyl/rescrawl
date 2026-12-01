import type { ReadonlySignal, Signal } from "@preact/signals";
import { createContext } from "preact";
import type { Dispatch, MutableRef, StateUpdater } from "preact/hooks";
import { useContext } from "preact/hooks";
import type { InkOptions } from "./ink";
import type { useCanvasView } from "./hooks/useCanvasView";
import type { Playhead } from "./hooks/usePlayhead";
import type { Prefs } from "./prefs";
import type { BrushSettings, ReplayOptions, ReplayTimes, StrokeStyle } from "./stroke";

// the pen and the brush draw new strokes in their style
export type Tool = StrokeStyle | "select" | "eraser" | "replay";

type AppContextValue = {
  view: ReturnType<typeof useCanvasView>;
  clock: Playhead;
  replay: Signal<ReplayOptions>;
  prefs: Signal<Prefs>;
  timing: ReadonlySignal<ReplayTimes>;
  inkOptions: InkOptions;
  setInkOptions: Dispatch<StateUpdater<InkOptions>>;
  // what the pen and the brush draw new strokes with
  brushes: Record<StrokeStyle, BrushSettings>;
  setBrushes: Dispatch<StateUpdater<Record<StrokeStyle, BrushSettings>>>;
  // tool whose size slider is moving; Canvas shows its size preview
  sizePreview: Signal<StrokeStyle | null>;
  tool: Tool;
  setTool: (tool: Tool) => void;
  // indices of the strokes the select tool picked
  selected: number[];
  setSelected: (indices: number[]) => void;
  // removes the selected strokes as one undo step
  deleteSelected: () => void;
  undo: () => void;
  redo: () => void;
  // the pointer whose press on the canvas closed the drawer; a tap of it only closes
  closingPress: MutableRef<number | null>;
};

export const AppContext = createContext<AppContextValue>(null as unknown as AppContextValue);

export const useApp = () => useContext(AppContext);
