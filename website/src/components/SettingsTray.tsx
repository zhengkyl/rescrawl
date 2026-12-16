import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import {
  addBrush,
  type Brush,
  brushOf,
  presetBrush,
  PRESET_NAMES,
  removeBrush,
  removed,
  tray,
  trayBrushes,
  type TrayTool,
  undoRemove,
} from "../brushes";
import { useApp } from "../context";
import { usePopoverMenu } from "../hooks/usePopoverMenu";
import { clamp } from "../math";
import type { Preset } from "../stroke";
import { Icon } from "./Icon";
import { colorName } from "./Swatches";
import { ToolArt } from "./ToolArt";
import { ToolRack, useRack } from "./ToolRack";
import { isSlot, SLIDERS, SLOT, slot } from "./Tools";
import "./settingsTray.css";

// px before a press carries the tool
const CARRY_PX = 6;
// the rack scrolls with a tool held this near its ends,
// px from them and a frame
const EDGE_PX = 16;
const EDGE_STEP = 4;
// px past the trash and the plus that still count
const GHOST_PX = 2;
// a tool standing up, or going from the hand to its place
const MOVE_MS = 240;
// px, more than any of one shows
const HIDDEN_PX = 180;
const EASING = "cubic-bezier(0.2, 0.8, 0.3, 1)";

// `x, y`: of the press
// `dx, dy`: from the tip of the tool to it
type Press = {
  tool: TrayTool;
  x: number;
  y: number;
  dx: number;
  dy: number;
  now: { x: number; y: number };
  carrying: boolean;
};
// `x, y`: of the tool's tip, from the tray's corner
// `at`: its place if let go
type Carried = { tool: TrayTool; x: number; y: number; at: number; over: "trash" | "plus" | null };

// "Pen", or "Pen 2" when there is one
function freeName(name: string): string {
  const names = trayBrushes().map((b) => b.name);
  if (!names.includes(name)) return name;
  const base = name.replace(/ \d+$/, "");
  let n = 2;
  while (names.includes(`${base} ${n}`)) n++;
  return `${base} ${n}`;
}

// how far down the dialog has its tray over the page's
export function meetTray(dialog: HTMLElement): number {
  const under = document.querySelector("#tray-wrap > .tray")!.getBoundingClientRect().bottom;
  const own = dialog.querySelector<HTMLElement>(".tray")!;
  const stand = own.parentElement!;
  return under - (dialog.offsetTop + stand.offsetTop + own.offsetTop + own.offsetHeight);
}

// The tray as brush settings has it: the tools stand up
// to show their names. They're picked, carried to another
// place, dropped on the trash, or on the plus for a copy.
// `onPick`: a tool was picked, or a brush added
export function SettingsTray({ onPick, onClose }: { onPick: () => void; onClose: () => void }) {
  const { tool, setTool } = useApp();
  const { tools } = tray.value;
  const { pitch, scrolls } = useRack();
  const held = brushOf(tool);
  const trayRef = useRef<HTMLDivElement>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const trashRef = useRef<HTMLButtonElement>(null);
  const plusRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  usePopoverMenu(menuRef, plusRef);

  const press = useRef<Press | null>(null);
  const [carried, setCarried] = useState<Carried | null>(null);
  const frame = useRef(0);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  const strip = () => scrollerRef.current!.firstElementChild!;
  const placeOf = (id: TrayTool["id"]) => tools.findIndex((t) => t.id === id);
  function moveFrom(id: TrayTool["id"], x: number, y: number) {
    const from = { transform: `translate(${x}px, ${y}px)` };
    const button = strip().children[placeOf(id)];
    button.animate([from, { transform: "none" }], { duration: MOVE_MS, easing: EASING });
  }
  const standUp = (id: TrayTool["id"]) => moveFrom(id, 0, HIDDEN_PX);
  // one let go of goes to its place, `x, y` on the screen,
  // and others added stand up
  const landing = useRef<{ id: TrayTool["id"]; x: number; y: number } | null>(null);
  const known = useRef(new Set(tools.map((t) => t.id)));
  useLayoutEffect(() => {
    const from = landing.current;
    landing.current = null;
    if (from != null) {
      const { left, top, width } = strip().children[placeOf(from.id)].getBoundingClientRect();
      moveFrom(from.id, from.x - left - width / 2, from.y - top);
    }
    for (const { id } of tools) {
      if (!known.current.has(id) && id !== from?.id) standUp(id);
    }
    known.current = new Set(tools.map((t) => t.id));
  }, [tools, carried == null]);
  // the one carried is a copy over the plus, and the first
  // is back in its place
  const copies = carried?.over === "plus";
  useLayoutEffect(() => {
    if (copies) standUp(carried!.tool.id);
  }, [copies]);

  function place(): Carried {
    const { tool, now, dx, dy } = press.current!;
    const { left, top } = trayRef.current!.getBoundingClientRect();
    let over: Carried["over"] = null;
    // above the tray, and there's one eraser
    if (now.y < top && tool.id !== "eraser") {
      if (now.x < trashRef.current!.getBoundingClientRect().right + GHOST_PX) over = "trash";
      else if (now.x > plusRef.current!.getBoundingClientRect().left - GHOST_PX) over = "plus";
    }
    const x = now.x - dx;
    const nearest = Math.floor((x - strip().getBoundingClientRect().left) / pitch);
    // over either the others go back to their places
    const at = over != null ? placeOf(tool.id) : clamp(nearest, 0, tools.length - 1);
    return { tool, x: x - left, y: now.y - dy - top, at, over };
  }
  function follow() {
    frame.current = requestAnimationFrame(follow);
    const scroller = scrollerRef.current!;
    const { left, right } = scroller.getBoundingClientRect();
    const { x } = press.current!.now;
    const next = place();
    setCarried(next);
    if (next.over != null) return;
    if (x > right - EDGE_PX) scroller.scrollLeft += EDGE_STEP;
    else if (x < left + EDGE_PX) scroller.scrollLeft -= EDGE_STEP;
  }
  function endPress() {
    cancelAnimationFrame(frame.current);
    press.current = null;
    setCarried(null);
  }
  const carries = (tool: TrayTool) => ({
    onPointerDown: (e: PointerEvent) => {
      if (e.button !== 0 || press.current != null) return;
      const button = e.currentTarget as HTMLElement;
      button.setPointerCapture(e.pointerId);
      const { left, top, width } = button.getBoundingClientRect();
      const { clientX: x, clientY: y } = e;
      const tip = { dx: x - (left + width / 2), dy: y - top };
      press.current = { tool, x, y, ...tip, now: { x, y }, carrying: false };
    },
    onPointerMove: (e: PointerEvent) => {
      const p = press.current;
      if (p?.tool.id !== tool.id) return;
      p.now = { x: e.clientX, y: e.clientY };
      const dx = Math.abs(p.now.x - p.x);
      const dy = Math.abs(p.now.y - p.y);
      if (p.carrying || Math.hypot(dx, dy) < CARRY_PX) return;
      // the browser scrolls, but not for a mouse
      if (scrolls && dx > dy && e.pointerType !== "mouse") {
        press.current = null;
        return;
      }
      p.carrying = true;
      follow();
    },
    onPointerUp: () => {
      const p = press.current;
      if (p?.tool.id !== tool.id) return;
      if (p.carrying) drop(p);
      else pick(tool);
      endPress();
    },
    onPointerCancel: endPress,
  });
  function drop({ tool, now, dx, dy }: Press) {
    const { at, over } = place();
    const brush = brushOf(tool.id);
    if (brush != null && over === "trash") {
      remove(brush);
      return;
    }
    let { id } = tool;
    if (brush != null && over === "plus") id = add(brush, tools.length);
    else {
      const rest = tools.filter((t) => t.id !== tool.id);
      rest.splice(at, 0, tool);
      tray.value = { ...tray.value, tools: rest };
    }
    landing.current = { id, x: now.x - dx, y: now.y - dy };
  }

  function pick(tool: TrayTool) {
    removed.value = null;
    setTool(tool.id);
    onPick();
  }
  // the next one is held in its place
  function remove(brush: Brush) {
    const next = removeBrush(brush.id, tool);
    if (tool === brush.id) setTool(next?.id ?? "select");
  }
  function add(brush: Omit<Brush, "id">, at: number): number {
    menuRef.current?.hidePopover();
    const id = addBrush({ ...brush, name: freeName(brush.name) }, at);
    setTool(id);
    onPick();
    return id;
  }

  // where each stands, with one carried
  const order = tools.filter((t) => t.id !== carried?.tool.id);
  if (carried != null) order.splice(carried.at, 0, carried.tool);
  // the trash and the plus take the one carried
  const takes = carried != null && carried.tool.id !== "eraser";
  const trashLabel = held ? `Remove ${held.name}` : "Drag a brush here to remove it";
  return (
    <div class="tray-stand">
      <div class="tray" ref={trayRef}>
        <button class={`slot${isSlot(tool) ? " on" : ""}`} inert>
          <Icon>{SLOT[slot.value].icon}</Icon>
        </button>
        <span class="tray-sep" />
        <ToolRack
          order={order}
          shown
          scrollerRef={scrollerRef}
          carrying={() => press.current?.carrying === true}
          button={(t) => {
            const brush = brushOf(t.id);
            return {
              class: t.id === carried?.tool.id && !copies ? "gone" : "",
              "aria-label": brush
                ? `${brush.name}. Size ${brush.size}, ${colorName(brush.color)}`
                : t.name,
              ...carries(t),
              // from the keyboard, with no press
              onClick: (e) => {
                if (e.detail === 0) pick(t);
              },
            };
          }}
          before={
            <button
              ref={trashRef}
              class={`ghost-tool trash${takes ? " ready" : ""}${carried?.over === "trash" ? " over" : ""}`}
              disabled={carried != null ? !takes : held == null}
              title={trashLabel}
              aria-label={trashLabel}
              onClick={() => remove(held!)}
            >
              <Icon>
                <path class="lid" d="M4 7h16M9 7V4h6v3" />
                <path d="M6 7l1 13h10l1-13M10 11v5M14 11v5" />
              </Icon>
            </button>
          }
          after={
            <>
              <button
                ref={plusRef}
                class={`ghost-tool plus${takes ? " ready" : ""}${copies ? " over" : ""}`}
                disabled={carried != null && !takes}
                popovertarget="add-brush"
                title="Add a brush, or drag one here to copy it"
                aria-label="Add a brush"
              >
                <Icon>
                  {takes ? (
                    <>
                      <rect x="9" y="9" width="11" height="11" rx="2" />
                      <path d="M5 15H4a1 1 0 0 1-1-1V5a2 2 0 0 1 2-2h9a1 1 0 0 1 1 1v1" />
                    </>
                  ) : (
                    <path d="M12 5v14M5 12h14" />
                  )}
                </Icon>
              </button>
              <div id="add-brush" class="format-menu" popover="auto" ref={menuRef}>
                <div class="menu-items">
                  {(Object.keys(PRESET_NAMES) as Preset[]).map((preset) => (
                    <button
                      key={preset}
                      class="ghost"
                      onClick={() => add(presetBrush(preset), tools.length)}
                    >
                      {PRESET_NAMES[preset]}
                    </button>
                  ))}
                  {held && (
                    <button class="ghost" onClick={() => add(held, placeOf(held.id) + 1)}>
                      Copy of {held.name}
                    </button>
                  )}
                </div>
              </div>
            </>
          }
        />
        <button
          class="settings-toggle"
          title="Close brush settings"
          aria-label="Close brush settings"
          onClick={onClose}
        >
          <Icon>{SLIDERS}</Icon>
          <Icon>
            <path d="M6 6l12 12M18 6 6 18" />
          </Icon>
        </button>
        {carried && (
          <div class="carried" style={{ translate: `${carried.x}px ${carried.y}px` }}>
            <div class={carried.over === "trash" ? "over" : ""}>
              <ToolArt
                tool={
                  copies ? { ...carried.tool, name: freeName(carried.tool.name) } : carried.tool
                }
              />
            </div>
          </div>
        )}
      </div>
      <div class="tray-foot" />
    </div>
  );
}

// the last brush removed, and a way back
export function Removed() {
  const { setTool } = useApp();
  if (removed.value == null) return null;
  const { brush, tool } = removed.value;
  return (
    <div class="toast" role="status">
      <span>{brush.name} removed</span>
      <button
        onClick={() => {
          undoRemove();
          setTool(tool);
        }}
      >
        Undo
      </button>
    </div>
  );
}
