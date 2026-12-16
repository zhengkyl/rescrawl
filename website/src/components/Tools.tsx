import { signal } from "@preact/signals";
import type { ComponentChildren } from "preact";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "preact/hooks";
import { brushOf, lastBrush, type Tool, tray, type TrayTool } from "../brushes";
import { useApp } from "../context";
import { useOutsidePress } from "../hooks/useOutsidePress";
import { BrushControls } from "./BrushControls";
import { Icon } from "./Icon";
import { colorName } from "./Swatches";
import { ToolRack } from "./ToolRack";
import "./tools.css";

type SlotTool = "select" | "hand";

// icon tools share one button, showing the last used
export const SLOT: Record<
  SlotTool,
  { name: string; key: string; title: string; icon: ComponentChildren }
> = {
  select: {
    name: "Select",
    key: "V",
    title: "Select (V): click or drag to select strokes, shift to add",
    icon: <path d="M6 3.5v15.2l4.1-3.9 2.7 6 2.6-1.2-2.7-5.9 5.6-.3z" />,
  },
  hand: {
    name: "Hand",
    key: "H",
    title: "Hand (H): drag to pan",
    icon: (
      <path d="M8 13V6.5a1.5 1.5 0 0 1 3 0V12m0-1V5a1.5 1.5 0 0 1 3 0v6m0-.5V6.5a1.5 1.5 0 0 1 3 0V12m0-2a1.5 1.5 0 0 1 3 0v4a7 7 0 0 1-7 7h-1a6 6 0 0 1-4.6-2.2L4.3 15.4a1.5 1.5 0 0 1 2.3-1.9L8 15.2" />
    ),
  },
};
const SLOT_TOOLS = Object.keys(SLOT) as SlotTool[];
export const isSlot = (tool: Tool): tool is SlotTool => tool in SLOT;
export const slot = signal<SlotTool>("select");

// brush settings turns it into an X
export const SLIDERS = (
  <>
    <path d="M4 7h9M17 7h3M4 17h3M11 17h9" />
    <circle cx="15" cy="7" r="2" />
    <circle cx="9" cy="17" r="2" />
  </>
);

type Panel = "ink" | "slot";

// `settingsOpen`: its tray is in this one's place
// `children`: a drawer under the tray, on a phone
export function Tools({
  settingsOpen,
  onSettings,
  children,
}: {
  settingsOpen: boolean;
  onSettings: () => void;
  children?: ComponentChildren;
}) {
  const { tool, setTool } = useApp();
  const [panel, setPanel] = useState<Panel | null>(null);
  // opened from the keyboard
  const [keyed, setKeyed] = useState(false);
  // the slot's tool was, as it was pressed
  const wasHeld = useRef(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const slotRef = useRef<HTMLButtonElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const inkId = useId();
  const slotId = useId();

  useEffect(() => {
    if (isSlot(tool)) slot.value = tool;
    // a panel is about the tool in hand, but the size and
    // color bar stays for the next brush
    setPanel((open) => (open === "ink" && typeof tool === "number" ? open : null));
  }, [tool]);

  function toggle(p: Panel, fromKeys: boolean) {
    setKeyed(fromKeys);
    setPanel((open) => (open === p ? null : p));
  }
  // focus stays put, so a key pressed next doesn't ring
  // the button; Tab still reaches it
  const onMouseDown = (e: MouseEvent) => e.preventDefault();
  const heldTool = () => scrollerRef.current?.querySelector<HTMLElement>(".tool.on") ?? null;
  const close = () => setPanel(null);
  // the bar fades out with the last one's
  const ink = brushOf(tool) ?? lastBrush();
  const { title, icon } = SLOT[slot.value];
  const slotOn = tool === slot.value;

  function toolButton(t: TrayTool, i: number) {
    const on = tool === t.id;
    const brush = brushOf(t.id);
    const presses = {
      onMouseDown,
      // from the keyboard, with no press
      onClick: (e: MouseEvent) => {
        if (e.detail !== 0) return;
        if (on && brush != null) toggle("ink", true);
        else setTool(t.id);
      },
    };
    if (brush == null) {
      const keys = i < 9 ? `${i + 1} or E` : "E";
      const title = `${t.name} (${keys}): drag over strokes to erase them`;
      return { ...presses, title, "aria-label": title };
    }
    const title = i < 9 ? `${t.name} (${i + 1})` : t.name;
    return {
      ...presses,
      title: on ? `${title}. Click again for size and color` : title,
      "aria-label": `${title}. Size ${brush.size}, ${colorName(brush.color)}`,
      "aria-expanded": on ? panel === "ink" : undefined,
      "aria-controls": on ? inkId : undefined,
    };
  }

  useOutsidePress([wrapRef], () => panel != null, close);
  useLayoutEffect(() => {
    if (panel == null) return;
    const el = (panel === "ink" ? barRef : menuRef).current!;
    if (keyed) el.querySelector<HTMLElement>("input, button")!.focus();
    const escape = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      // back to the button that opened it
      const button = panel === "ink" ? heldTool() : slotRef.current;
      if (el.contains(document.activeElement)) button?.focus();
      close();
    };
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  }, [panel]);

  return (
    <div id="tray-wrap" ref={wrapRef}>
      <div class="tray">
        <button
          ref={slotRef}
          class={`slot${slotOn ? " on" : ""}`}
          onMouseDown={onMouseDown}
          // a press picks it on the way down, and a click
          // on it once held opens the menu
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            wasHeld.current = slotOn;
            setTool(slot.value);
          }}
          onClick={(e) => {
            // keyboard clicks have no press
            const fromKeys = e.detail === 0;
            if (fromKeys ? slotOn : wasHeld.current) toggle("slot", fromKeys);
            else setTool(slot.value);
          }}
          title={slotOn ? `${title}. Click again for more tools` : title}
          aria-label={title}
          aria-pressed={slotOn}
          aria-expanded={panel === "slot"}
          aria-controls={slotId}
        >
          <Icon>{icon}</Icon>
        </button>
        <span class="tray-sep" />
        <ToolRack
          order={tray.value.tools}
          shown={!settingsOpen}
          scrollerRef={scrollerRef}
          button={toolButton}
          onPick={(t) => setTool(t.id)}
          // the eraser has no size or color
          onTap={(t, held) => {
            if (held && t.id !== "eraser") toggle("ink", false);
          }}
        />
        <button
          class="settings-toggle"
          title="Brush settings"
          aria-label="Brush settings"
          onClick={() => {
            close();
            onSettings();
          }}
        >
          <Icon>{SLIDERS}</Icon>
        </button>
      </div>
      {ink != null && (
        <div id={inkId} class={`tray-bar${panel === "ink" ? " open" : ""}`} ref={barRef}>
          <BrushControls brush={ink} />
        </div>
      )}
      {panel === "slot" && (
        <div
          id={slotId}
          class="menu tray-menu menu-items"
          role="dialog"
          aria-label="Tools"
          ref={menuRef}
        >
          {SLOT_TOOLS.map((t) => (
            <button
              key={t}
              class="ghost"
              aria-pressed={tool === t}
              onClick={() => {
                setTool(t);
                close();
              }}
            >
              <span class="item">
                <Icon>{SLOT[t].icon}</Icon>
                {SLOT[t].name}
              </span>
              <span class="hint">{SLOT[t].key}</span>
            </button>
          ))}
        </div>
      )}
      {children}
      <div class="tray-foot" />
    </div>
  );
}
