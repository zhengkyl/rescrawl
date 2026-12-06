import type { Signal } from "@preact/signals";
import { createContext } from "preact";
import type { MutableRef } from "preact/hooks";
import { useContext } from "preact/hooks";
import type { useCanvasView } from "./hooks/useCanvasView";
import type { Brush } from "./stroke";

export type Tool = Brush | "select" | "eraser";

type AppContextValue = {
  view: ReturnType<typeof useCanvasView>;
  sizePreview: Signal<Brush | "eraser" | null>;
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
