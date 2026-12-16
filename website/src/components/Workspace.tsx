import { useSignal } from "@preact/signals";
import { useEffect, useRef, useState } from "preact/hooks";
import { brushOf, lastBrush, stepSize, tray } from "../brushes";
import { AppContext, type NodeEdit, type Tool } from "../context";
import { moveNodes, moveStrokes, remove } from "../edit";
import { useCanvasView } from "../hooks/useCanvasView";
import { useNarrow } from "../hooks/useNarrow";
import { letterOf, TYPING } from "../keys";
import type { Stroke } from "../stroke";
import { useStrokes } from "../strokeStore";
import { Actions } from "./Actions";
import { previewSize } from "./BrushControls";
import { BrushSettings } from "./BrushSettings";
import { Canvas } from "./Canvas";
import { ExportDialog } from "./ExportDialog";
import { Selection } from "./Selection";
import { ShortcutsDialog } from "./ShortcutsDialog";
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
// without modifiers, as are 1 to 9 for the tray's
const TOOL_KEYS: Record<string, Tool> = { v: "select", h: "hand", e: "eraser" };
// by where they are on the keyboard, as some layouts take
// Shift for digits
const digitOf = (e: KeyboardEvent) => /^Digit([1-9])$/.exec(e.code)?.[1];
const keyOf = (e: KeyboardEvent) => digitOf(e) ?? letterOf(e);
function toolOf(e: KeyboardEvent): Tool | undefined {
  const digit = digitOf(e);
  return digit == null ? TOOL_KEYS[letterOf(e)] : tray.value.tools[+digit - 1]?.id;
}
// each zoom in or out key press
const ZOOM_STEP = 1.5;

// a tool key held down while the canvas is pressed
// goes back to the tool before it on release
type Spring = { key: string; back: Tool; used: boolean };

export function Workspace() {
  const store = useStrokes();
  const view = useCanvasView();
  const narrow = useNarrow();
  const sizePreview = useSignal<number | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [brushSettingsOpen, setBrushSettingsOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const spring = useRef<Spring | null>(null);
  const [tool, setToolState] = useState<Tool>(() => lastBrush()?.id ?? "select");
  const [selected, setSelectedState] = useState<number[]>([]);
  const nodeEdit = useSignal<NodeEdit | null>(null);
  const closingPress = useRef<PointerEvent | null>(null);
  function setSelected(indices: number[]) {
    setSelectedState(indices);
    nodeEdit.value = null;
  }
  // the hand only looks, so the selection stays
  function setTool(next: Tool) {
    setToolState(next);
    if (typeof next === "number") tray.value = { ...tray.value, held: next };
    if (next !== "select" && next !== "hand") setSelected([]);
  }
  // for the one selected stroke
  function editNodes(nodes: number[] | null) {
    nodeEdit.value = nodes == null ? null : { nodes, segment: null };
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
    if (edit == null) return;
    const n = after[selected[0]].nodes.length;
    const { segment } = edit;
    nodeEdit.value = {
      nodes: edit.nodes.filter((k) => k < n),
      segment: segment != null && segment.k + 1 < n ? segment : null,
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
  function editStroke(op: (stroke: Stroke) => Stroke) {
    if (selected.length !== 1) return;
    const i = selected[0];
    const all = store.strokes.value;
    const edited = op(all[i]);
    if (edited === all[i]) return;
    store.replace(all.map((s, j) => (j === i ? edited : s)));
  }

  // [ and ] size the brush in hand
  function sizeKey(dir: 1 | -1) {
    const brush = brushOf(tool);
    if (brush == null) return;
    stepSize(brush, dir);
    previewSize(sizePreview, brush.id);
  }
  // about the middle of the canvas
  function zoomBy(factor: number) {
    const r = view.svgRef.current!.getBoundingClientRect();
    view.zoomAt(r.left + r.width / 2, r.top + r.height / 2, factor);
  }

  function onKeyDown(e: KeyboardEvent) {
    const target = e.target as Element;
    // a press on what takes no focus, like the pad, leaves
    // it on the body
    if (document.querySelector("dialog[open]") != null) return;
    const edit = nodeEdit.peek();
    const picks = edit?.nodes ?? [];
    // Escape blurs the focused control, else unpicks the
    // nodes, else stops editing them, else deselects.
    // An open menu takes it to close
    if (e.key === "Escape" && document.querySelector(":popover-open") == null) {
      if (target !== document.body) (target as HTMLElement).blur();
      else if (picks.length > 0 || edit?.segment != null) editNodes([]);
      else if (edit != null) editNodes(null);
      else setSelected([]);
      return;
    }
    if (e.key === "Enter" && target === document.body && selected.length === 1) {
      e.preventDefault();
      editNodes(edit == null ? [] : null);
      return;
    }
    if (target.closest?.(TYPING)) return;
    if ((e.key === "Delete" || e.key === "Backspace") && !(e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      if (edit == null) deleteSelected();
      else if (picks.length > 0) {
        editStroke((s) => remove(s, picks));
        editNodes([]);
      }
      return;
    }
    const arrow = ARROWS[e.key];
    // sliders and swatches take the arrows
    const taken = e.defaultPrevented || target.closest?.("input") != null;
    if (arrow != null && picks.length > 0 && !taken) {
      e.preventDefault();
      const step = (e.shiftKey ? NUDGE_SHIFT_PX : NUDGE_PX) / view.zoom.peek();
      editStroke((s) => ({
        ...s,
        nodes: moveNodes(s.nodes, picks, arrow[0] * step, arrow[1] * step),
      }));
      return;
    }
    // with no nodes being edited, the selected strokes move
    if (arrow != null && edit == null && selected.length > 0 && !taken) {
      e.preventDefault();
      const step = (e.shiftKey ? NUDGE_SHIFT_PX : NUDGE_PX) / view.zoom.peek();
      store.replace(moveStrokes(store.strokes.value, selected, arrow[0] * step, arrow[1] * step));
      return;
    }
    const plain = !(e.ctrlKey || e.metaKey || e.altKey);
    if (plain && e.key === "?") {
      e.preventDefault();
      setShortcutsOpen(true);
      return;
    }
    const next = plain && !e.shiftKey ? toolOf(e) : undefined;
    if (next != null) {
      if (!e.repeat && next !== tool) {
        spring.current = { key: keyOf(e), back: tool, used: false };
        setTool(next);
      }
      return;
    }
    // AltGr, which some layouts need for brackets, is Ctrl+Alt on Windows
    if ((e.key === "[" || e.key === "]") && !e.metaKey && (!e.ctrlKey || e.altKey)) {
      e.preventDefault();
      sizeKey(e.key === "]" ? 1 : -1);
      return;
    }
    // as in Figma: Shift+0 100%, Shift+1 fit, Shift+2 selection
    if (plain && e.shiftKey && /^Digit[012]$/.test(e.code)) {
      e.preventDefault();
      const strokes = store.strokes.value;
      if (e.code === "Digit0") view.zoomTo(1);
      else if (e.code === "Digit1") view.fitToView();
      else if (selected.length > 0) view.fitStrokes(selected.map((i) => strokes[i]));
      return;
    }
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    // caps lock or shift makes it "Z"
    const key = e.key.toLowerCase();
    if (key === "a" && !e.shiftKey) {
      e.preventDefault();
      if (edit != null) {
        const n = store.strokes.value[selected[0]].nodes.length;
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
    } else if (key === "=" || key === "+") {
      e.preventDefault();
      zoomBy(ZOOM_STEP);
    } else if (key === "-" || key === "_") {
      e.preventDefault();
      zoomBy(1 / ZOOM_STEP);
    } else if (key === "0") {
      e.preventDefault();
      view.zoomTo(1);
    }
  }
  function onKeyUp(e: KeyboardEvent) {
    const s = spring.current;
    if (s == null || keyOf(e) !== s.key) return;
    spring.current = null;
    if (s.used) setTool(s.back);
  }
  // registered once, calling this render's
  const keyRef = useRef({ down: onKeyDown, up: onKeyUp });
  keyRef.current = { down: onKeyDown, up: onKeyUp };
  useEffect(() => {
    const down = (e: KeyboardEvent) => keyRef.current.down(e);
    const up = (e: KeyboardEvent) => keyRef.current.up(e);
    const press = (e: PointerEvent) => {
      const s = spring.current;
      if (s != null && (e.target as Element).closest?.("#canvas-svg")) s.used = true;
    };
    // its keyup may never come
    const blur = () => (spring.current = null);
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("pointerdown", press, true);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("pointerdown", press, true);
      window.removeEventListener("blur", blur);
    };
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
        editStroke,
        undo,
        redo,
        closingPress,
      }}
    >
      <div id="canvas-wrapper">
        <Actions onExport={() => setExportOpen(true)} onShortcuts={() => setShortcutsOpen(true)} />
        <Canvas />
        <Tools settingsOpen={brushSettingsOpen} onSettings={() => setBrushSettingsOpen(true)}>
          {narrow && <Selection />}
        </Tools>
        {!narrow && <Selection />}
        <ExportDialog open={exportOpen} onClose={() => setExportOpen(false)} />
        <BrushSettings open={brushSettingsOpen} onClose={() => setBrushSettingsOpen(false)} />
        <ShortcutsDialog open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
      </div>
    </AppContext.Provider>
  );
}
