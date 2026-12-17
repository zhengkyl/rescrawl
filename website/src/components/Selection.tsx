import { useSignal, useSignalEffect } from "@preact/signals";
import { useLayoutEffect, useState } from "preact/hooks";
import { useApp } from "../context";
import { EDIT_LAYERS, INPUT_LAYERS, LAYER_GROUPS, LAYERS, MAX_PAUSE, scrub } from "../debug";
import { remove, setCorner, split, straighten } from "../edit";
import { useNarrow } from "../hooks/useNarrow";
import { usePlayhead } from "../hooks/usePlayhead";
import { prefs } from "../prefs";
import { hasInput, inputOf } from "../recentInput";
import { writeRecordings } from "../recording";
import type { Stroke } from "../stroke";
import { pauseOffsets, strokeEnd, strokeStart } from "../stroke";
import { useStrokes } from "../strokeStore";
import { Switch } from "./Controls";
import { TrayDrawer } from "./Drawer";
import { Timeline } from "./Timeline";
import "./selection.css";

// undefined where they differ
function common<T>(strokes: Stroke[], f: (s: Stroke) => T): T | undefined {
  const v = f(strokes[0]);
  return strokes.every((s) => f(s) === v) ? v : undefined;
}

// dev server only, see vite.config.ts
function SaveSample({ strokes }: { strokes: Stroke[] }) {
  const [label, setLabel] = useState("");
  const [status, setStatus] = useState("");
  const inputs = strokes.flatMap((s) => inputOf(s) ?? []);
  const gone = strokes.length - inputs.length;

  async function save(e: Event) {
    e.preventDefault();
    const notes = [label, navigator.userAgent].filter((note) => note !== "");
    try {
      const res = await fetch(`/__samples?label=${encodeURIComponent(label)}`, {
        method: "POST",
        body: writeRecordings(inputs, notes),
      });
      const reply = await res.text();
      if (!res.ok) throw new Error(reply);
      setStatus(`saved ${reply}`);
      setLabel("");
    } catch (err) {
      setStatus(`not saved: ${err}`);
    }
  }

  return (
    <>
      <form class="sample" onSubmit={save}>
        <label class="field" style={{ minWidth: "120px" }}>
          <input
            type="text"
            value={label}
            placeholder="name or issue"
            aria-label="Sample label"
            onInput={(e) => setLabel((e.target as HTMLInputElement).value)}
          />
        </label>
        <button
          type="submit"
          disabled={inputs.length === 0}
          title="Write the selected strokes' input to rescrawl/test/samples"
        >
          Save sample
        </button>
      </form>
      {gone > 0 && <p class="sample-status">{`${gone} without input`}</p>}
      {status !== "" && <p class="sample-status">{status}</p>}
    </>
  );
}

// node editing for the one selected stroke, and the
// picked nodes' or segment's buttons
function CurveEdit({ stroke }: { stroke: Stroke }) {
  const { nodeEdit, editNodes, editStroke } = useApp();
  const edit = nodeEdit.value;
  if (edit == null) {
    return (
      <div class="curve">
        <button title="Double-click the stroke, or press Enter" onClick={() => editNodes([])}>
          Edit nodes
        </button>
      </div>
    );
  }
  const ns = stroke.nodes;
  const picks = edit.nodes;
  // the ends can't be corners
  const inner = picks.filter((k) => k > 0 && k < ns.length - 1);
  const corner = inner.length > 0 && inner.every((k) => ns[k].corner);
  let buttons = null;
  if (picks.length > 0) {
    buttons = (
      <>
        <button
          class={corner ? "on" : ""}
          aria-pressed={corner}
          disabled={inner.length === 0}
          title="Double-click a node"
          onClick={() =>
            editStroke((s) => ({
              ...s,
              nodes: inner.reduce((ns, k) => setCorner(ns, k, !corner), s.nodes),
            }))
          }
        >
          Corner
        </button>
        <button
          disabled={ns.length - picks.length < 2}
          title="Del or Backspace"
          onClick={() => {
            editStroke((s) => remove(s, picks));
            editNodes([]);
          }}
        >
          {picks.length === 1 ? "Delete node" : "Delete nodes"}
        </button>
      </>
    );
  } else if (edit.segment != null) {
    const { k, u } = edit.segment;
    buttons = (
      <>
        <button onClick={() => editStroke((s) => ({ ...s, nodes: straighten(s.nodes, k) }))}>
          Straighten
        </button>
        <button
          title="Double-click the curve"
          onClick={() => {
            editStroke((s) => split(s, k, u));
            editNodes([k + 1]);
          }}
        >
          Add node
        </button>
      </>
    );
  }
  return (
    <div class="curve">
      <button title="Escape or Enter" onClick={() => editNodes(null)}>
        Done
      </button>
      {buttons != null ? (
        <div class="pill" role="group" aria-label="Nodes">
          {buttons}
        </div>
      ) : (
        <p class="hint">
          Drag a node or the curve to reshape it. Shift-click or drag a box to pick more nodes.
          Double-click a node to switch it to a corner, or the curve to add a node.
        </p>
      )}
    </div>
  );
}

// what debug mode draws over the selected strokes
// `editing`: node editing draws the nodes and handles
// itself
function LayerToggles({ strokes, editing }: { strokes: Stroke[]; editing: boolean }) {
  const { layers } = prefs.value;
  const noInput = !strokes.some(hasInput);
  return (
    <div class="layers">
      {LAYER_GROUPS.map((group) => (
        <div key={group.label} role="group" aria-label={`${group.label} layers`}>
          <h3>{group.label}</h3>
          {group.layers.map((layer) => {
            if (editing && EDIT_LAYERS.includes(layer)) return null;
            const on = layers.includes(layer);
            const gone = noInput && INPUT_LAYERS.includes(layer);
            return (
              <button
                key={layer}
                disabled={gone}
                title={gone ? "The input of these strokes isn't in memory" : undefined}
                class={on ? "on" : ""}
                aria-pressed={on}
                onClick={() => {
                  const next = on ? layers.filter((l) => l !== layer) : [...layers, layer];
                  prefs.value = { ...prefs.value, layers: next };
                }}
              >
                <span class="dot" style={{ background: LAYERS[layer].color }} />
                {LAYERS[layer].label}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}

export function Selection() {
  const { selection, select, deleteSelected, nodeEdit } = useApp();
  const narrow = useNarrow();
  const store = useStrokes();
  const strokes = selection.value;

  // debug mode plays the selected strokes, up to where
  // they're finished
  const offsets = pauseOffsets(strokes, MAX_PAUSE);
  const start = offsets[0];
  const span = Math.max(0, ...strokes.map((s, k) => strokeEnd(s) - offsets[k]));
  const duration = useSignal(0);
  const clock = usePlayhead(duration, false);
  // before paint, so new picks don't flash as played
  useLayoutEffect(() => {
    duration.value = span;
    clock.seek(span);
  }, [start, span]);
  // node editing edits the finished stroke
  useSignalEffect(() => {
    const t = clock.elapsed.value;
    const on = prefs.value.debug && nodeEdit.value == null;
    scrub.value = on && t < duration.value ? t : null;
  });

  const drawer = {
    id: "selection",
    label: "Selection",
    open: strokes.length > 0,
    onClose: () => select([]),
  };
  if (strokes.length === 0) return narrow ? <TrayDrawer {...drawer}>{null}</TrayDrawer> : null;
  const debug = prefs.value.debug;
  const editing = nodeEdit.value != null;
  let summary = "";
  if (debug) {
    const sum = (f: (s: Stroke) => number) => strokes.reduce((n, s) => n + f(s), 0);
    summary = [
      `${sum((s) => s.nodes.length)} nodes`,
      `${sum((s) => s.nodes.filter((n) => n.corner).length)} corners`,
      `${sum((s) => s.widths?.length ?? 0)} widths`,
      `${sum((s) => Math.round(strokeEnd(s) - strokeStart(s)))} ms`,
    ].join(", ");
  }

  function change(patch: Partial<Stroke>) {
    const changing = new Set(
      strokes.filter((s) => Object.entries(patch).some(([k, v]) => s[k as keyof Stroke] !== v)),
    );
    if (changing.size === 0) return;
    store.replace(store.strokes.peek().map((s) => (changing.has(s) ? { ...s, ...patch } : s)));
  }
  // on top of the layer they move to
  function changeLayer(behind: boolean) {
    const moved = new Set(strokes.filter((s) => !s.behind === behind));
    const others = store.strokes.peek().filter((s) => !moved.has(s));
    store.replace([...others, ...[...moved].map((s) => ({ ...s, behind }))]);
  }
  const size = common(strokes, (s) => s.size);
  // one slice of the swatch for each color
  const colors = [...new Set(strokes.map((s) => s.color))];
  const slices = colors.map((c, k) => `${c} 0 ${((k + 1) * 360) / colors.length}deg`);

  const content = (
    <>
      <h2>{strokes.length === 1 ? "1 stroke" : `${strokes.length} strokes`}</h2>
      <div class="edit">
        <label class="field" title="Size of the selected strokes">
          <span aria-hidden="true">Size</span>
          <input
            aria-label="Size"
            type="number"
            min="0"
            step="any"
            value={size ?? ""}
            placeholder="mixed"
            inputMode="decimal"
            onChange={(e) => {
              const v = +(e.target as HTMLInputElement).value;
              if (v > 0) change({ size: v });
            }}
          />
        </label>
        <label
          class="swatch"
          style={{ background: `conic-gradient(${slices.join(", ")})` }}
          title="Color of the selected strokes"
        >
          <input
            type="color"
            aria-label="Color of the selected strokes"
            value={colors[0]}
            onChange={(e) => change({ color: (e.target as HTMLInputElement).value })}
          />
        </label>
      </div>
      <Switch
        label="Behind"
        title="Put the selected strokes under the ones in front"
        on={strokes.every((s) => s.behind)}
        onChange={changeLayer}
      />
      {strokes.length === 1 && <CurveEdit stroke={strokes[0]} />}
      {debug && (
        <>
          {/* the edits are of the finished stroke */}
          {!editing && <Timeline clock={clock} />}
          <LayerToggles strokes={strokes} editing={editing} />
          <p class="stats">{summary}</p>
        </>
      )}
      <button class="delete" title="Delete (Del or Backspace)" onClick={deleteSelected}>
        Delete
      </button>
      {import.meta.env.DEV && (
        <SaveSample key={strokes.map((s) => s.id).join()} strokes={strokes} />
      )}
    </>
  );
  if (narrow) return <TrayDrawer {...drawer}>{content}</TrayDrawer>;
  return <div id="selection">{content}</div>;
}
