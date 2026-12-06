import { useSignal } from "@preact/signals";
import { useEffect, useRef, useState } from "preact/hooks";
import { AppContext, type Tool } from "../context";
import { useCanvasView } from "../hooks/useCanvasView";
import { TYPING } from "../keys";
import type { Brush } from "../stroke";
import { useStrokes } from "../strokeStore";
import { Actions } from "./Actions";
import { Canvas } from "./Canvas";
import { ExportDialog } from "./ExportDialog";
import { Selection } from "./Selection";
import { Tools } from "./Tools";

export function Workspace() {
  const store = useStrokes();
  const view = useCanvasView();
  const sizePreview = useSignal<Brush | "eraser" | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [tool, setToolState] = useState<Tool>("brush");
  const [selected, setSelected] = useState<number[]>([]);
  const closingPress = useRef<PointerEvent | null>(null);
  function setTool(next: Tool) {
    setToolState(next);
    setSelected([]);
  }

  // undo and redo can shift selected positions
  function undo() {
    store.undo();
    setSelected([]);
  }
  function redo() {
    store.redo();
    setSelected([]);
  }
  function deleteSelected() {
    if (selected.length === 0) return;
    const gone = new Set(selected);
    store.replace(store.strokes.value.filter((_, i) => !gone.has(i)));
    setSelected([]);
  }
  const deleteRef = useRef(deleteSelected);
  deleteRef.current = deleteSelected;

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const target = e.target as Element;
      if (target.closest?.("dialog")) return;
      // Escape blurs the focused control, else deselects.
      // An open menu takes it to close
      if (e.key === "Escape" && document.querySelector(":popover-open") === null) {
        if (target === document.body) setSelected([]);
        else (target as HTMLElement).blur();
        return;
      }
      if (target.closest?.(TYPING)) return;
      if ((e.key === "Delete" || e.key === "Backspace") && !(e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        deleteRef.current();
        return;
      }
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      // caps lock or shift makes it "Z"
      const key = e.key.toLowerCase();
      if (key === "a" && !e.shiftKey) {
        e.preventDefault();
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
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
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
