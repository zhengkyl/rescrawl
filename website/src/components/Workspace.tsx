import { batch, useComputed, useSignal, useSignalEffect } from "@preact/signals";
import { useEffect, useRef, useState } from "preact/hooks";
import { AppContext, type Tool } from "../context";
import { useCanvasView } from "../hooks/useCanvasView";
import { usePlayhead } from "../hooks/usePlayhead";
import type { InkOptions } from "../ink";
import { INK_DEFAULTS, INK_STORAGE_KEY } from "../ink";
import { TYPING } from "../keys";
import { type Prefs, PREFS_DEFAULTS, PREFS_STORAGE_KEY } from "../prefs";
import { loadObj, saveObj } from "../storage";
import {
  type Brush,
  BRUSH_DEFAULTS,
  BRUSHES_STORAGE_KEY,
  type BrushSettings,
  REPLAY_DEFAULTS,
  REPLAY_STORAGE_KEY,
  type ReplayOptions,
  replayTimes,
} from "../stroke";
import { applyStrokeOp, useStrokes } from "../strokeStore";
import { Actions } from "./Actions";
import { Canvas } from "./Canvas";
import { ExportDialog } from "./ExportDialog";
import { Selection } from "./Selection";
import { Tools } from "./Tools";

export function Workspace() {
  const store = useStrokes();
  const prefs = useSignal<Prefs>(loadObj(PREFS_STORAGE_KEY, PREFS_DEFAULTS));
  useSignalEffect(() => saveObj(PREFS_STORAGE_KEY, prefs.value));
  const view = useCanvasView(prefs);
  const replay = useSignal<ReplayOptions>(loadObj(REPLAY_STORAGE_KEY, REPLAY_DEFAULTS));
  const timing = useComputed(() => replayTimes(store.strokes.value, replay.value.maxPause));
  const clock = usePlayhead(useComputed(() => timing.value.duration));
  useSignalEffect(() => saveObj(REPLAY_STORAGE_KEY, replay.value));

  const [inkOptions, setInkOptions] = useState<InkOptions>(() =>
    loadObj(INK_STORAGE_KEY, INK_DEFAULTS),
  );
  const [brushes, setBrushes] = useState<Record<Brush, BrushSettings>>(() => {
    const saved = loadObj(BRUSHES_STORAGE_KEY, BRUSH_DEFAULTS);
    return {
      pen: { ...BRUSH_DEFAULTS.pen, ...saved.pen },
      brush: { ...BRUSH_DEFAULTS.brush, ...saved.brush },
    };
  });
  const sizePreview = useSignal<Brush | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [tool, setToolState] = useState<Tool>("brush");
  const [selected, setSelected] = useState<number[]>([]);
  const closingPress = useRef<number | null>(null);
  function setTool(next: Tool) {
    setToolState(next);
    setSelected([]);
    // replay opens on the whole drawing
    if (next === "replay") clock.seek(clock.duration.peek());
    else clock.pause();
  }

  useEffect(() => saveObj(INK_STORAGE_KEY, inkOptions), [inkOptions]);
  useEffect(() => saveObj(BRUSHES_STORAGE_KEY, brushes), [brushes]);

  function undo() {
    if (store.historyIndex.value < 0) return;
    const op = store.historyStack.value[store.historyIndex.value];
    batch(() => {
      store.strokes.value = applyStrokeOp(store.strokes.value, op, "undo");
      store.historyIndex.value--;
    });
    // `selected` holds positions, which a replace shifts
    if (op.type === "replace") setSelected([]);
  }
  function redo() {
    if (store.historyIndex.value >= store.historyStack.value.length - 1) return;
    const op = store.historyStack.value[store.historyIndex.value + 1];
    batch(() => {
      store.strokes.value = applyStrokeOp(store.strokes.value, op, "redo");
      store.historyIndex.value++;
    });
    if (op.type === "replace") setSelected([]);
  }
  function deleteSelected() {
    if (tool !== "select" || selected.length === 0) return;
    const gone = new Set(selected);
    store.replace(store.strokes.value.filter((_, i) => !gone.has(i)));
    setSelected([]);
  }
  // the key handler is added once, so it calls the latest deleteSelected through a ref
  const deleteRef = useRef(deleteSelected);
  deleteRef.current = deleteSelected;

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      // text fields and open dialogs handle these keys
      const target = e.target as Element;
      if (target.closest?.(TYPING) || target.closest?.("dialog")) return;
      if ((e.key === "Delete" || e.key === "Backspace") && !(e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        deleteRef.current();
        return;
      }
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      // caps lock or shift makes it "Z"
      const key = e.key.toLowerCase();
      if (key === "z" && !e.shiftKey) {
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
        clock,
        replay,
        prefs,
        timing,
        inkOptions,
        setInkOptions,
        brushes,
        setBrushes,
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
        <Actions onUndo={undo} onRedo={redo} onExport={() => setExportOpen(true)} />
        <Canvas />
        <Tools />
        <Selection />
        <ExportDialog open={exportOpen} onClose={() => setExportOpen(false)} />
      </div>
    </AppContext.Provider>
  );
}
