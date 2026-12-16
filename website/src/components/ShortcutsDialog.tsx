import type { ComponentChildren } from "preact";
import { Fragment } from "preact";
import { tray } from "../brushes";
import { useNarrow } from "../hooks/useNarrow";
import { IS_MAC, MOD, SHIFT } from "../keys";
import { prefs } from "../prefs";
import { Dialog } from "./Drawer";
import { Icon } from "./Icon";
import "./shortcutsDialog.css";

// the keys, then what they do
type Row = [ComponentChildren, string];

// each a key cap, with "or" between
const keys = (...ks: string[]) =>
  ks.map((k, i) => (
    <Fragment key={k}>
      {i > 0 && " or "}
      <kbd>{k}</kbd>
    </Fragment>
  ));

// 1 to 9 for the tray's, and E for the eraser
const toolRows = () =>
  tray.value.tools.flatMap(({ id, name }, i): Row[] => {
    const ks = [...(i < 9 ? [`${i + 1}`] : []), ...(id === "eraser" ? ["E"] : [])];
    return ks.length > 0 ? [[keys(...ks), name]] : [];
  });

function groups(): { title: string; rows: Row[] }[] {
  const mouse = prefs.value.scroll === "mouse";
  return [
    {
      title: "Tools",
      rows: [
        [keys("V"), "Select"],
        [keys("H"), "Hand, to pan"],
        ...toolRows(),
        ["Hold a tool key", "Use it while held, then go back"],
        [
          <>
            <kbd>[</kbd> <kbd>]</kbd>
          </>,
          "Smaller, bigger",
        ],
      ],
    },
    {
      title: "View",
      rows: [
        [<>{keys("Space")} drag</>, "Pan; or middle-drag"],
        [mouse ? "Scroll" : "Pinch or Ctrl+scroll", "Zoom"],
        [<>{keys(`${MOD}Space`)} drag</>, "Zoom"],
        [
          <>
            <kbd>{MOD}=</kbd> <kbd>{MOD}-</kbd>
          </>,
          "Zoom in, out",
        ],
        [keys(`${SHIFT}0`), "Zoom to 100%"],
        [keys(`${SHIFT}1`), "Zoom to fit"],
        [keys(`${SHIFT}2`), "Zoom to selection"],
        ["Two fingers", "Pan and zoom, on touch"],
      ],
    },
    {
      title: "Edit",
      rows: [
        [keys(`${MOD}Z`), "Undo"],
        [IS_MAC ? keys(`${MOD}${SHIFT}Z`) : keys("Ctrl+Y", `Ctrl+${SHIFT}Z`), "Redo"],
        ["Two-finger tap", "Undo, on touch"],
        ["Three-finger tap", "Redo, on touch"],
        [keys(`${MOD}A`), "Select all"],
        ["Arrows", "Nudge the selection, further with Shift"],
        [keys("Delete"), "Delete the selection"],
        [<>{keys("Enter")} or double-click</>, "Edit the stroke's nodes"],
        [keys("Esc"), "Unpick, stop editing, then deselect"],
      ],
    },
    {
      title: "Editing nodes",
      rows: [
        [keys(`${MOD}A`), "Pick every node"],
        ["Shift-click or drag a box", "Pick more"],
        ["Arrows", "Nudge the picked nodes, further with Shift"],
        [keys("Delete"), "Delete the picked nodes"],
        ["Double-click a node", "Switch it to a corner"],
        ["Double-click the curve", "Add a node"],
      ],
    },
  ];
}

export function ShortcutsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const narrow = useNarrow();
  return (
    <Dialog id="shortcuts" title="Shortcuts" open={open} onClose={onClose}>
      <div class="shortcuts-content">
        {!narrow && (
          <>
            <h2>Shortcuts</h2>
            <button class="close ghost" onClick={onClose} aria-label="Close">
              <Icon>
                <path d="M6 6l12 12M18 6 6 18" />
              </Icon>
            </button>
          </>
        )}
        <div class="groups">
          {groups().map((g) => (
            <section key={g.title}>
              <h3>{g.title}</h3>
              <dl>
                {g.rows.map(([k, does], i) => (
                  <Fragment key={i}>
                    <dt>{k}</dt>
                    <dd>{does}</dd>
                  </Fragment>
                ))}
              </dl>
            </section>
          ))}
        </div>
        <p class="hint">Press ? to open this again.</p>
      </div>
    </Dialog>
  );
}
