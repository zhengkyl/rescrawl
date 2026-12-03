import { batch, signal, useSignalEffect } from "@preact/signals";
import type { ComponentChildren } from "preact";
import { createContext } from "preact";
import { useContext, useMemo } from "preact/hooks";
import { type ExportOverrides, NO_OVERRIDES } from "./exportOverrides";
import { fromScrawl, toScrawl } from "./scrawl";
import { loadObj, saveObj } from "./storage";
import type { Stroke } from "./stroke";

const STROKES_STORAGE_KEY = "rescrawl-strokes-1";
const OVERRIDES_STORAGE_KEY = "rescrawl-overrides-1";

const MAX_UNDO = 200;

function createStrokeStore(initial: Stroke[]) {
  const strokes = signal(initial);
  const past = signal<Stroke[][]>([]);
  const future = signal<Stroke[][]>([]);
  const overrides = signal<ExportOverrides>(loadObj(OVERRIDES_STORAGE_KEY, NO_OVERRIDES));

  function replace(next: Stroke[]) {
    batch(() => {
      // starting a new drawing
      if (strokes.value.length === 0) overrides.value = NO_OVERRIDES;
      past.value = [...past.value, strokes.value].slice(-MAX_UNDO);
      future.value = [];
      strokes.value = next;
    });
  }

  function append(stroke: Stroke) {
    replace([...strokes.value, stroke]);
  }

  function undo() {
    if (past.value.length === 0) return;
    batch(() => {
      future.value = [...future.value, strokes.value];
      strokes.value = past.value[past.value.length - 1];
      past.value = past.value.slice(0, -1);
    });
  }

  function redo() {
    if (future.value.length === 0) return;
    batch(() => {
      past.value = [...past.value, strokes.value];
      strokes.value = future.value[future.value.length - 1];
      future.value = future.value.slice(0, -1);
    });
  }

  return { strokes, past, future, overrides, append, replace, undo, redo };
}

type StrokeStore = ReturnType<typeof createStrokeStore>;

const StrokeContext = createContext<StrokeStore>(null as unknown as StrokeStore);

export const useStrokes = () => useContext(StrokeContext);

export function StrokeProvider({ children }: { children: ComponentChildren }) {
  const store = useMemo(() => {
    let saved: Stroke[] = [];
    try {
      saved = fromScrawl(localStorage.getItem(STROKES_STORAGE_KEY) ?? "");
    } catch {}
    return createStrokeStore(saved);
  }, []);
  useSignalEffect(() => saveObj(OVERRIDES_STORAGE_KEY, store.overrides.value));
  // autosave during pauses, once the drawing has been changed
  useSignalEffect(() => {
    const strokes = store.strokes.value;
    if (store.past.peek().length + store.future.peek().length === 0) return;
    const timer = setTimeout(() => {
      try {
        localStorage.setItem(STROKES_STORAGE_KEY, toScrawl(strokes));
      } catch {}
    }, 100);
    return () => clearTimeout(timer);
  });
  return <StrokeContext.Provider value={store}>{children}</StrokeContext.Provider>;
}
