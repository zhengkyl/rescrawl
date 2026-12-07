import { useSignal } from "@preact/signals";
import { useEffect, useRef, useState } from "preact/hooks";
import { AppContext, type NodeEdit, type Tool } from "../context";
import { moveNodes, remove } from "../edit";
import { useCanvasView } from "../hooks/useCanvasView";
import { curveKnobs, nodesOf } from "../ink";
import { TYPING } from "../keys";
import type { Brush, EditNode } from "../stroke";
import { useStrokes } from "../strokeStore";
import { Actions } from "./Actions";
import { Canvas } from "./Canvas";
import { ExportDialog } from "./ExportDialog";
import { Selection } from "./Selection";
import { Tools } from "./Tools";

// screen px an arrow key moves the picked nodes,
// and with Shift
const NUDGE_PX = 1;
const NUDGE_SHIFT_PX = 10;
const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

export function Workspace() {
  const store = useStrokes();
  const view = useCanvasView();
  const sizePreview = useSignal<Brush | "eraser" | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [tool, setToolState] = useState<Tool>("brush");
  const [selected, setSelectedState] = useState<number[]>([]);
  const nodeEdit = useSignal<NodeEdit | null>(null);
  const closingPress = useRef<PointerEvent | null>(null);
  function setSelected(indices: number[]) {
    setSelectedState(indices);
    nodeEdit.value = null;
  }
  function setTool(next: Tool) {
    setToolState(next);
    setSelected([]);
  }
  // for the one selected stroke
  function editNodes(nodes: number[] | null) {
    nodeEdit.value = nodes === null ? null : { nodes, segment: null };
  }

  // undo and redo can shift selected positions, so the
  // selection stays only where they changed none but it
  function travel(step: () => void) {
    const before = store.strokes.peek();
    step();
    const after = store.strokes.peek();
    if (after === before) return;
    const kept =
      after.length === before.length &&
      after.every((s, i) => s === before[i] || selected.includes(i));
    if (!kept) {
      setSelected([]);
      return;
    }
    const edit = nodeEdit.peek();
    if (edit === null) return;
    const n = nodesOf(after[selected[0]], curveKnobs.peek()).length;
    const { segment } = edit;
    nodeEdit.value = {
      nodes: edit.nodes.filter((k) => k < n),
      segment: segment !== null && segment.k + 1 < n ? segment : null,
    };
  }
  const undo = () => travel(store.undo);
  const redo = () => travel(store.redo);
  function deleteSelected() {
    if (selected.length === 0) return;
    const gone = new Set(selected);
    store.replace(store.strokes.value.filter((_, i) => !gone.has(i)));
    setSelected([]);
  }
  function editCurve(op: (nodes: EditNode[]) => EditNode[] | undefined) {
    if (selected.length !== 1) return;
    const i = selected[0];
    const all = store.strokes.value;
    const before = nodesOf(all[i], curveKnobs.value);
    const nodes = op(before);
    if (nodes === before) return;
    store.replace(all.map((s, j) => (j === i ? { ...s, nodes } : s)));
  }

  function onKeyDown(e: KeyboardEvent) {
    const target = e.target as Element;
    if (target.closest?.("dialog")) return;
    const edit = nodeEdit.peek();
    const picks = edit?.nodes ?? [];
    // Escape blurs the focused control, else unpicks the
    // nodes, else stops editing them, else deselects.
    // An open menu takes it to close
    if (e.key === "Escape" && document.querySelector(":popover-open") === null) {
      if (target !== document.body) (target as HTMLElement).blur();
      else if (picks.length > 0 || edit?.segment != null) editNodes([]);
      else if (edit !== null) editNodes(null);
      else setSelected([]);
      return;
    }
    if (e.key === "Enter" && target === document.body && selected.length === 1) {
      e.preventDefault();
      editNodes(edit === null ? [] : null);
      return;
    }
    if (target.closest?.(TYPING)) return;
    if ((e.key === "Delete" || e.key === "Backspace") && !(e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      if (edit === null) deleteSelected();
      else if (picks.length > 0) {
        editCurve((ns) => remove(ns, picks));
        editNodes([]);
      }
      return;
    }
    const arrow = ARROWS[e.key];
    // sliders and swatches take the arrows
    const taken = e.defaultPrevented || target.closest?.("input") != null;
    if (arrow !== undefined && picks.length > 0 && !taken) {
      e.preventDefault();
      const step = (e.shiftKey ? NUDGE_SHIFT_PX : NUDGE_PX) / view.zoom.peek();
      editCurve((ns) => moveNodes(ns, picks, arrow[0] * step, arrow[1] * step));
      return;
    }
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    // caps lock or shift makes it "Z"
    const key = e.key.toLowerCase();
    if (key === "a" && !e.shiftKey) {
      e.preventDefault();
      if (edit !== null) {
        const n = nodesOf(store.strokes.value[selected[0]], curveKnobs.value).length;
        editNodes([...Array(n).keys()]);
        return;
      }
      setToolState("select");
      setSelected(store.strokes.value.map((_, i) => i));
    } else if (key === "z" && !e.shiftKey) {
      e.preventDefault();
      undo();
    } else if (key === "y" || (key === "z" && e.shiftKey)) {
      e.preventDefault();
      redo();
    }
  }
  // registered once, calling this render's
  const keyRef = useRef(onKeyDown);
  keyRef.current = onKeyDown;
  useEffect(() => {
    const listener = (e: KeyboardEvent) => keyRef.current(e);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);

  return (
    <AppContext.Provider
      value={{
        view,
        sizePreview,
        tool,
        setTool,
        selected,
        setSelected,
        deleteSelected,
        nodeEdit,
        editNodes,
        editCurve,
        undo,
        redo,
        closingPress,
      }}
    >
      <div id="canvas-wrapper">
        <Actions onExport={() => setExportOpen(true)} />
        <Canvas />
        <Tools />
        <Selection />
        <ExportDialog open={exportOpen} onClose={() => setExportOpen(false)} />
      </div>
    </AppContext.Provider>
  );
}
