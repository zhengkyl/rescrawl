import type { Signal } from "@preact/signals";
import { createContext } from "preact";
import type { MutableRef } from "preact/hooks";
import { useContext } from "preact/hooks";
import type { useCanvasView } from "./hooks/useCanvasView";
import type { Brush, EditNode } from "./stroke";

export type Tool = Brush | "select" | "eraser" | "hand";

// editing the one selected stroke's nodes
// `nodes`: the picked ones
// `segment`: the picked one, `u` where it was clicked
export type NodeEdit = { nodes: number[]; segment: { k: number; u: number } | null };

type AppContextValue = {
  view: ReturnType<typeof useCanvasView>;
  sizePreview: Signal<Brush | "eraser" | null>;
  tool: Tool;
  setTool: (tool: Tool) => void;
  // indices into strokes
  selected: number[];
  setSelected: (indices: number[]) => void;
  deleteSelected: () => void;
  // null when not editing
  nodeEdit: Signal<NodeEdit | null>;
  // edits with these nodes picked, or stops with null
  editNodes: (nodes: number[] | null) => void;
  // sets the one selected stroke's nodes, from the fit's
  // until it's edited, or back to the fit with undefined
  editCurve: (op: (nodes: EditNode[]) => EditNode[] | undefined) => void;
  undo: () => void;
  redo: () => void;
  // press that closed something
  // a tap does nothing more
  closingPress: MutableRef<PointerEvent | null>;
};

export const AppContext = createContext<AppContextValue>(null as unknown as AppContextValue);

export const useApp = () => useContext(AppContext);
