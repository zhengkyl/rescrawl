import { useRef } from "preact/hooks";
import { useApp } from "../context";
import { usePopoverMenu } from "../hooks/usePopoverMenu";
import { MOD } from "../keys";
import { useStrokes } from "../strokeStore";

export function ZoomControl() {
  const { view, tool, selected, prefs } = useApp();
  const strokes = useStrokes().strokes.value;
  const menuRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  usePopoverMenu(menuRef, buttonRef);

  const picked = tool === "select" ? selected.filter((i) => i < strokes.length) : [];
  const then = (f: () => void) => () => {
    f();
    menuRef.current?.hidePopover();
  };

  return (
    <>
      <button
        id="btn-zoom"
        ref={buttonRef}
        popovertarget="zoom-menu"
        title={
          prefs.value.scroll === "mouse"
            ? `Zoom (scroll or ${MOD}Space+drag); middle-drag or Space+drag to pan`
            : `Zoom (pinch, Ctrl+scroll or ${MOD}Space+drag); Space+drag to pan`
        }
        aria-label={`Zoom ${Math.round(view.zoom.value * 100)}%`}
      >
        {Math.round(view.zoom.value * 100)}%
      </button>
      <div id="zoom-menu" popover="auto" ref={menuRef}>
        <div class="menu-items">
          <button
            class="ghost"
            disabled={picked.length === 0}
            title={picked.length === 0 ? "Select strokes with the select tool first" : undefined}
            onClick={then(() => view.fitStrokes(picked.map((i) => strokes[i])))}
          >
            Zoom to selection
          </button>
          <button class="ghost" disabled={strokes.length === 0} onClick={then(view.fitToView)}>
            Zoom to fit
          </button>
          <button class="ghost" onClick={then(() => view.zoomTo(1))}>
            Zoom to 100%
          </button>
        </div>
      </div>
    </>
  );
}
