import { useApp } from "../context";
import { IS_MAC, MOD } from "../keys";
import { useStrokes } from "../strokeStore";
import { Icon } from "./Icon";
import { SettingsMenu } from "./SettingsMenu";
import { ZoomControl } from "./ZoomControl";
import "./actions.css";

export function Actions({
  onExport,
  onShortcuts,
}: {
  onExport: () => void;
  onShortcuts: () => void;
}) {
  const { undo, redo } = useApp();
  const store = useStrokes();
  const canUndo = store.past.value.length > 0;
  const canRedo = store.future.value.length > 0;
  const canExport = store.strokes.value.length > 0;

  return (
    <div id="floating-toolbar">
      <SettingsMenu onShortcuts={onShortcuts} />
      <div class="pill" role="group" aria-label="History">
        <button
          id="btn-undo"
          disabled={!canUndo}
          onClick={undo}
          title={`Undo (${MOD}Z)`}
          aria-label="Undo"
        >
          <Icon>
            <path d="M9 14 4 9l5-5" />
            <path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
          </Icon>
        </button>
        <button
          id="btn-redo"
          disabled={!canRedo}
          onClick={redo}
          title={`Redo (${MOD}${IS_MAC ? "⇧Z" : "Y"})`}
          aria-label="Redo"
        >
          <Icon>
            <path d="m15 14 5-5-5-5" />
            <path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13" />
          </Icon>
        </button>
      </div>
      <ZoomControl />
      <button id="btn-export" disabled={!canExport} onClick={onExport}>
        <Icon>
          <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
          <path d="M14 3v5h5" />
          <path d="M12 18v-7M9 14l3-3 3 3" />
        </Icon>
        Export
      </button>
    </div>
  );
}
