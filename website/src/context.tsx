import type { Signal } from "@preact/signals";
import { createContext } from "preact";
import type { MutableRef } from "preact/hooks";
import { useContext, useMemo } from "preact/hooks";
import type { useCanvasView } from "./hooks/useCanvasView";
import type { Stroke } from "./stroke";
import { useStrokes } from "./strokeStore";

// a number is a brush's id
export type Tool = number | "select" | "eraser" | "hand";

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
  // by id
  selected: Signal<ReadonlySet<number>>;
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

// the selected strokes, in drawing order
export function useSelection(): Stroke[] {
  const ids = useApp().selected.value;
  const strokes = useStrokes().strokes.value;
  return useMemo(() => strokes.filter((s) => ids.has(s.id)), [ids, strokes]);
}
