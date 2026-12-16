import type { ReadonlySignal, Signal } from "@preact/signals";
import { createContext } from "preact";
import type { MutableRef } from "preact/hooks";
import { useContext } from "preact/hooks";
import type { Tool } from "./brushes";
import type { useCanvasView } from "./hooks/useCanvasView";
import type { Stroke } from "./stroke";

// editing the one selected stroke's nodes
// `nodes`: the picked ones
// `segment`: the picked one, `u` where it was clicked
export type NodeEdit = { nodes: number[]; segment: { k: number; u: number } | null };

type AppContextValue = {
  view: ReturnType<typeof useCanvasView>;
  // the brush, by id, whose size the canvas shows
  sizePreview: Signal<number | null>;
  tool: Tool;
  setTool: (tool: Tool) => void;
  // the strokes selected, in drawing order
  selection: ReadonlySignal<Stroke[]>;
  // also stops editing nodes
  select: (ids: Iterable<number>) => void;
  deleteSelected: () => void;
  // null when not editing
  nodeEdit: Signal<NodeEdit | null>;
  // edits with these nodes picked, or stops with null
  editNodes: (nodes: number[] | null) => void;
  // for the one selected stroke
  editStroke: (op: (stroke: Stroke) => Stroke) => void;
  undo: () => void;
  redo: () => void;
  // press that closed something
  // a tap does nothing more
  closingPress: MutableRef<PointerEvent | null>;
};

export const AppContext = createContext<AppContextValue>(null as unknown as AppContextValue);

export const useApp = () => useContext(AppContext);
