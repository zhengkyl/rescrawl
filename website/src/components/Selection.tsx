import { useSignal, useSignalEffect } from "@preact/signals";
import { useEffect, useMemo, useState } from "preact/hooks";
import { useApp } from "../context";
import { debugShows, EDIT_LAYERS, LAYER_GROUPS, LAYERS, scrub } from "../debug";
import { remove, setCorner, split, straighten } from "../edit";
import { usePlayhead } from "../hooks/usePlayhead";
import { curveKnobs, fitStroke, nodesOf, outlineKnobs } from "../ink";
import { prefs } from "../prefs";
import { toScrawl } from "../scrawl";
import type { Brush, Stroke } from "../stroke";
import { strokeEnd, strokeStart } from "../stroke";
import { useStrokes } from "../strokeStore";
import { Segmented } from "./Controls";
import { Timeline } from "./Timeline";

const BRUSHES: { value: Brush; label: string }[] = [
  { value: "pen", label: "Pen" },
  { value: "brush", label: "Brush" },
];

type Stats = { points: number; samples: number; nodes: number; corners: number; ms: number };

// undefined where they differ
function common<T>(strokes: Stroke[], f: (s: Stroke) => T): T | undefined {
  const v = f(strokes[0]);
  return strokes.every((s) => f(s) === v) ? v : undefined;
}

// dev server only, see vite.config.ts
function SaveSample({ strokes }: { strokes: Stroke[] }) {
  const [label, setLabel] = useState("");
  const [status, setStatus] = useState("");

  async function save(e: Event) {
    e.preventDefault();
    // the knobs the canvas renders them with
    const knobs = JSON.stringify({ ...curveKnobs.value, ...outlineKnobs.value });
    // comments after the format line
    // an "=" would read as a directive
    const notes = [label, navigator.userAgent, `knobs ${knobs}`]
      .filter((note) => note !== "")
      .map((note) => `# ${note.replaceAll("=", " ")}\n`)
      .join("");
    const text = toScrawl(strokes).replace("\n", `\n${notes}`);
    try {
      const res = await fetch(`/__samples?label=${encodeURIComponent(label)}`, {
        method: "POST",
        body: text,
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
        <label class="field">
          <input
            type="text"
            value={label}
            placeholder="name or issue"
            aria-label="Sample label"
            onInput={(e) => setLabel((e.target as HTMLInputElement).value)}
          />
        </label>
        <button type="submit" title="Write the selected strokes to rescrawl/test/samples">
          Save sample
        </button>
      </form>
      {status !== "" && <p class="sample-status">{status}</p>}
    </>
  );
}

// node editing for the one selected stroke, and the
// picked nodes' or segment's buttons
function CurveEdit({ stroke }: { stroke: Stroke }) {
  const { nodeEdit, editNodes, editCurve } = useApp();
  const edit = nodeEdit.value;
  const reset = stroke.nodes != null && (
    <button
      title="Back to the fitted curve"
      onClick={() => {
        // the fit's nodes can differ
        editCurve(() => undefined);
        if (edit !== null) editNodes([]);
      }}
    >
      Reset curve
    </button>
  );
  if (edit === null) {
    return (
      <div class="curve">
        <button title="Double-click the stroke, or press Enter" onClick={() => editNodes([])}>
          Edit nodes
        </button>
        {reset}
      </div>
    );
  }
  const ns = nodesOf(stroke, curveKnobs.value);
  const picks = edit.nodes.filter((k) => k < ns.length);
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
          onClick={() => editCurve((ns) => inner.reduce((m, k) => setCorner(m, k, !corner), ns))}
        >
          Corner
        </button>
        <button
          disabled={ns.length - picks.length < 2}
          title="Del or Backspace"
          onClick={() => {
            editCurve((ns) => remove(ns, picks));
            editNodes([]);
          }}
        >
          {picks.length === 1 ? "Delete node" : "Delete nodes"}
        </button>
      </>
    );
  } else if (edit.segment !== null && edit.segment.k + 1 < ns.length) {
    const { k, u } = edit.segment;
    buttons = (
      <>
        <button onClick={() => editCurve((ns) => straighten(ns, k))}>Straighten</button>
        <button
          title="Double-click the curve"
          onClick={() => {
            editCurve((ns) => split(ns, k, u));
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
      {buttons !== null ? (
        <div class="pill" role="group" aria-label="Nodes">
          {buttons}
        </div>
      ) : (
        <p class="hint">
          Drag a node or the curve to reshape it. Shift-click or drag a box to pick more nodes.
          Double-click a node to switch it to a corner, or the curve to add a node.
        </p>
      )}
      {reset}
    </div>
  );
}

// what debug mode draws over the selected strokes
// `editing`: node editing draws the nodes and handles
// itself
function LayerToggles({ editing }: { editing: boolean }) {
  const { layers } = prefs.value;
  return (
    <div class="layers">
      {LAYER_GROUPS.map((group) => (
        <div key={group.label} role="group" aria-label={`${group.label} layers`}>
          <h3>{group.label}</h3>
          {group.layers.map((layer) => {
            if (editing && EDIT_LAYERS.includes(layer)) return null;
            const on = layers.includes(layer);
            return (
              <button
                key={layer}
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

const VIEWS: { value: "original" | "edited"; label: string; title: string }[] = [
  { value: "original", label: "Original", title: "The library's fit, under the edits" },
  { value: "edited", label: "Edited", title: "The curve edited by hand" },
];

export function Selection() {
  const { selected, deleteSelected, nodeEdit, editNodes } = useApp();
  const options = curveKnobs.value;
  const store = useStrokes();
  const all = store.strokes.value;
  const fits = useMemo(() => new WeakMap<Stroke, Stats>(), [options]);
  const strokes = selected.map((i) => all[i]);

  // debug mode scrubs the selection from its first start
  // to its last end, where the strokes are finished
  const start = Math.min(...strokes.map(strokeStart));
  const span = strokes.length === 0 ? 0 : Math.max(...strokes.map(strokeEnd)) - start;
  const duration = useSignal(0);
  const clock = usePlayhead(duration, false);
  useEffect(() => {
    duration.value = span;
    clock.seek(span);
  }, [start, span]);
  // node editing edits the finished stroke
  useSignalEffect(() => {
    const t = clock.elapsed.value;
    const on = prefs.value.debug && nodeEdit.value === null;
    scrub.value = on && t < duration.value ? t : null;
  });

  if (selected.length === 0) return null;
  function statsOf(s: Stroke): Stats {
    let stats = fits.get(s);
    if (stats === undefined) {
      const { samples, nodes } = fitStroke(s, options);
      stats = {
        points: s.points.length,
        samples: samples.length,
        nodes: nodes.length,
        corners: nodes.filter((n) => n.corner).length,
        ms: Math.round(strokeEnd(s) - strokeStart(s)),
      };
      fits.set(s, stats);
    }
    return stats;
  }
  const debug = prefs.value.debug;
  const editing = nodeEdit.value !== null;
  let summary = "";
  if (debug) {
    const sum = (key: keyof Stats) => strokes.reduce((n, s) => n + statsOf(s)[key], 0);
    const pressure = strokes.some((s) => s.points.some((p) => p.p !== undefined));
    summary = [
      `${sum("points")} points${pressure ? " with pressure" : ""}`,
      `${sum("samples")} samples`,
      `${sum("nodes")} nodes`,
      `${sum("corners")} corners`,
      `${sum("ms")} ms`,
    ].join(", ");
  }

  function change(patch: Partial<Stroke>) {
    const changing = selected.filter((i) =>
      Object.entries(patch).some(([k, v]) => all[i][k as keyof Stroke] !== v),
    );
    if (changing.length === 0) return;
    store.replace(all.map((s, i) => (changing.includes(i) ? { ...s, ...patch } : s)));
  }
  const size = common(strokes, (s) => s.size);
  // one slice of the swatch for each color
  const colors = [...new Set(strokes.map((s) => s.color))];
  const slices = colors.map((c, k) => `${c} 0 ${((k + 1) * 360) / colors.length}deg`);

  return (
    <div id="selection">
      <h2>{strokes.length === 1 ? "1 stroke" : `${strokes.length} strokes`}</h2>
      <div class="edit">
        <Segmented
          ariaLabel="Brush"
          options={BRUSHES}
          value={common(strokes, (s) => s.brush)}
          onPick={(brush) => change({ brush })}
        />
        <label class="field" title="Size of the selected strokes">
          Size
          <input
            type="number"
            min="1"
            max="60"
            step="1"
            value={size ?? ""}
            placeholder="mixed"
            inputMode="numeric"
            onChange={(e) => {
              // whole sizes, typed ones too
              const v = Math.round(+(e.target as HTMLInputElement).value);
              if (v >= 1) change({ size: v });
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
      {strokes.length === 1 && <CurveEdit stroke={strokes[0]} />}
      {debug && (
        <>
          {strokes.some((s) => s.nodes !== undefined) && (
            <Segmented
              ariaLabel="Debug view"
              options={VIEWS}
              value={editing ? "edited" : debugShows.value}
              onPick={(view) => {
                // the original is read only
                if (view === "original") editNodes(null);
                debugShows.value = view;
              }}
            />
          )}
          {/* the edits are of the finished strokes */}
          {!editing && <Timeline clock={clock} />}
          <LayerToggles editing={editing} />
          <p class="stats">{summary}</p>
        </>
      )}
      <button class="delete" title="Delete (Del or Backspace)" onClick={deleteSelected}>
        Delete
      </button>
      {import.meta.env.DEV && <SaveSample key={selected.join(",")} strokes={strokes} />}
    </div>
  );
}
