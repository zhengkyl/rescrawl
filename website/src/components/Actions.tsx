import { useStrokes } from "../strokeStore";
import { SettingsMenu } from "./SettingsMenu";
import { ZoomControl } from "./ZoomControl";

const IS_MAC = /Mac|iPhone|iPad|iPod/.test(navigator.userAgent);
const MOD = IS_MAC ? "⌘" : "Ctrl+";

export function Actions({
  onUndo,
  onRedo,
  onExport,
}: {
  onUndo: () => void;
  onRedo: () => void;
  onExport: () => void;
}) {
  const store = useStrokes();
  const canUndo = store.historyIndex.value >= 0;
  const canRedo = store.historyIndex.value < store.historyStack.value.length - 1;
  const canExport = store.strokes.value.length > 0;

  return (
    <div id="floating-toolbar">
      <SettingsMenu />
      <div class="group" role="group" aria-label="History">
        <button
          id="btn-undo"
          disabled={!canUndo}
          onClick={onUndo}
          title={`Undo (${MOD}Z)`}
          aria-label="Undo"
        >
          <svg
            aria-hidden="true"
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.75"
            stroke-linecap="round"
            stroke-linejoin="round"
          >
            <path d="M9 14 4 9l5-5" />
            <path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
          </svg>
        </button>
        <button
          id="btn-redo"
          disabled={!canRedo}
          onClick={onRedo}
          title={`Redo (${MOD}${IS_MAC ? "⇧Z" : "Y"})`}
          aria-label="Redo"
        >
          <svg
            aria-hidden="true"
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.75"
            stroke-linecap="round"
            stroke-linejoin="round"
          >
            <path d="m15 14 5-5-5-5" />
            <path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13" />
          </svg>
        </button>
      </div>
      <ZoomControl />
      <button id="btn-export" disabled={!canExport} onClick={onExport}>
        <svg
          aria-hidden="true"
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.75"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
          <path d="M14 3v5h5" />
          <path d="M12 18v-7M9 14l3-3 3 3" />
        </svg>
        Export SVG
      </button>
    </div>
  );
}
