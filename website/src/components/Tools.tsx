import type { ComponentChildren } from "preact";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "preact/hooks";
import { type Tool, useApp } from "../context";
import type { Brush } from "../stroke";
import { BrushControls, brushes, eraser, screenSize, SizeSlider, sizeOf } from "./Brushes";
import { Icon } from "./Icon";
import { colorName } from "./Swatches";
import { hasSettings, ToolSettings } from "./ToolSettings";

// room for the nib's keyline, iOS Safari clips overflow
// style.css lifts include it
const HEADROOM = 6;
const ART_HEIGHT = 120 + HEADROOM;

// filled in order; the keyline is each part
// again, wider, in the tray's color, so the
// nib stands clear of the ink dot behind it
type Part = { d: string; fill: string };

function Art({
  width,
  parts,
  children,
}: {
  width: number;
  parts: Part[];
  children?: ComponentChildren;
}) {
  return (
    <svg
      viewBox={`0 ${-HEADROOM} ${width} ${ART_HEIGHT}`}
      width={width}
      height={ART_HEIGHT}
      aria-hidden="true"
    >
      <g class="keyline">
        {parts.map((p) => (
          <path key={p.d} d={p.d} />
        ))}
      </g>
      <g class="parts">
        {parts.map((p) => (
          <path key={p.d} d={p.d} fill={p.fill} />
        ))}
      </g>
      {children}
    </svg>
  );
}

const METAL = "#b3b8be";
const GRIP = "#8d939a";
const BAND = "#c9cdd2";
// a flat shadow down the right side
const FACET = "#000";
const FACET_OPACITY = 0.12;

// the art doesn't change with size; the ink dot shows it
function PenArt({ color }: { color: string }) {
  return (
    <Art
      width={40}
      parts={[
        { d: "M18.8 1.2a1.2 1.2 0 0 1 2.4 0V9h-2.4z", fill: color },
        { d: "M18.2 8h3.6l.7 6.5h-5z", fill: METAL },
        { d: "M17.3 14h5.4L28 29H12z", fill: GRIP },
        { d: "M12 29h16v3H12z", fill: BAND },
        { d: "M12 32h16v88H12z", fill: color },
      ]}
    >
      <path d="M21 14h1.7L28 29h-4zM23 32h5v88h-5z" fill={FACET} opacity={FACET_OPACITY} />
    </Art>
  );
}

const HAIR =
  "M14 24C13.2 20 12.8 17 13 13.5C13.4 8 18.6 2.5 20 0C21.4 2.5 26.6 8 27 13.5C27.2 17 26.8 20 26 24Z";
// dry hair below the dipped tip
const HAIR_DRY = "#a89f92";

function BrushArt({ color }: { color: string }) {
  const id = useId();
  return (
    <Art
      width={40}
      parts={[
        { d: HAIR, fill: `url(#${id})` },
        { d: "M14 23h12v13.5H14z", fill: METAL },
        { d: "M14 36h12c1 8 2 16 2 24l-1.5 60h-13L12 60c0-8 1-16 2-24z", fill: color },
      ]}
    >
      <defs>
        <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0.55" stop-color={color} />
          <stop offset="0.55" stop-color={HAIR_DRY} />
        </linearGradient>
      </defs>
      <path d="M14 27h12M14 32.5h12" stroke="#000" stroke-opacity="0.18" />
      <path d="M22.5 36H26c1 8 2 16 2 24l-1.5 60h-3.5z" fill={FACET} opacity={FACET_OPACITY} />
    </Art>
  );
}

function EraserArt() {
  return (
    <Art
      width={56}
      parts={[
        { d: "M10 30V8q0-6 6-6h24q6 0 6 6v22z", fill: "#f4f4f2" },
        { d: "M8 28h40v92H8z", fill: GRIP },
      ]}
    >
      <path d="M8 33h40" stroke={BAND} stroke-width="1.5" />
      <path d="M38 2.3q8 0 8 5.7V30h-8zM40 28h8v92h-8z" fill={FACET} opacity={FACET_OPACITY / 2} />
    </Art>
  );
}

// px from the button's top to the tip
const TIP_Y: Record<Brush | "eraser", number> = { pen: HEADROOM, brush: HEADROOM, eraser: 8 };
// the chip's top sits this far above the tip
// whatever its size, so a bigger one grows down
// behind the tool and the tray
const DOT_RISE = 14;
const CHIP_MIN = 20;
// the chip's rim around a big dot
const CHIP_RIM = 3;

// the size as drawn at this zoom, in the tool's color
// part of the held tool's button, so a press on
// it is a press on the tool
function InkDot({ tool }: { tool: Brush | "eraser" }) {
  const { view } = useApp();
  const size = screenSize(tool, view.zoom.value);
  const chip = Math.max(CHIP_MIN, size + 2 * CHIP_RIM);
  return (
    <span
      class="ink-dot"
      style={{ width: chip, height: chip, top: TIP_Y[tool] - DOT_RISE, marginLeft: -chip / 2 }}
    >
      <span
        class={tool === "eraser" ? "eraser" : undefined}
        style={{
          width: size,
          height: size,
          background: tool === "eraser" ? undefined : brushes.value[tool].color,
        }}
      />
    </span>
  );
}

const TOOLS: { id: Brush | "eraser"; title: string }[] = [
  { id: "pen", title: "Pen (P): draws centerlines" },
  { id: "brush", title: "Brush (B): draws smooth outlines" },
  { id: "eraser", title: "Eraser (E): drag over strokes to erase them" },
];

type SlotTool = "select" | "hand";

// icon tools share one button, showing the last used
const SLOT: Record<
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
const isSlot = (tool: Tool): tool is SlotTool => tool in SLOT;

// px to the screen's edges, and from what it sits above
const EDGE = 8;
const GAP = 8;

type Panel = "ink" | "settings" | "slot";

// Shown above `anchor`, and above the held tool and its
// dot. Manual, since a press on the held tool, which
// isn't its popovertarget, toggles it: an auto popover
// would close on that press, then reopen.
// Closes on a press elsewhere, before a stroke starts,
// and on Escape, back to the anchor
function TrayPopover({
  id,
  kind,
  label,
  open,
  focus,
  anchor,
  onClose,
  children,
}: {
  id: string;
  // a class, for its size
  kind: string;
  label: string;
  open: boolean;
  // opened from the keyboard
  focus: boolean;
  anchor: () => HTMLElement | null;
  onClose: () => void;
  children: ComponentChildren;
}) {
  const { closingPress } = useApp();
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useLayoutEffect(() => {
    const menu = ref.current!;
    if (!open) {
      if (menu.matches(":popover-open")) menu.hidePopover();
      return;
    }
    menu.showPopover();
    const place = () => {
      const a = anchor();
      if (a == null) return;
      const r = a.getBoundingClientRect();
      let top = r.top;
      for (const el of document.querySelectorAll("#tray .tool.on, #tray .ink-dot")) {
        top = Math.min(top, el.getBoundingClientRect().top);
      }
      const bottom = top - GAP;
      menu.style.maxHeight = `min(${bottom - EDGE}px, var(--max-height, 100dvh))`;
      const left = r.left + r.width / 2 - menu.offsetWidth / 2;
      menu.style.left = `${Math.max(EDGE, Math.min(left, innerWidth - menu.offsetWidth - EDGE))}px`;
      menu.style.top = `${Math.max(EDGE, bottom - menu.offsetHeight)}px`;
    };
    place();
    if (focus) menu.querySelector<HTMLElement>("input, button")?.focus();
    const dismiss = (e: PointerEvent) => {
      const target = e.target as Node;
      if (menu.contains(target) || anchor()?.contains(target)) return;
      close.current();
      closingPress.current = e;
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      if (menu.contains(document.activeElement)) anchor()?.focus();
      close.current();
    };
    document.addEventListener("pointerdown", dismiss, true);
    document.addEventListener("keydown", escape);
    window.addEventListener("resize", place);
    return () => {
      document.removeEventListener("pointerdown", dismiss, true);
      document.removeEventListener("keydown", escape);
      window.removeEventListener("resize", place);
    };
  }, [open]);
  return (
    <div
      id={id}
      class={`tray-menu ${kind}`}
      popover="manual"
      role="dialog"
      aria-label={label}
      ref={ref}
    >
      {open && children}
    </div>
  );
}

export function Tools() {
  const { tool, setTool } = useApp();
  const [panel, setPanel] = useState<Panel | null>(null);
  // opened from the keyboard
  const [keyed, setKeyed] = useState(false);
  const [slot, setSlot] = useState<SlotTool>(isSlot(tool) ? tool : "select");
  // the pressed button's tool was held already
  const wasHeld = useRef(false);
  const trayRef = useRef<HTMLDivElement>(null);
  const slotRef = useRef<HTMLButtonElement>(null);
  const settingsRef = useRef<HTMLButtonElement>(null);
  const inkId = useId();
  const slotId = useId();
  const settingsId = useId();

  useEffect(() => {
    if (isSlot(tool)) setSlot(tool);
    // a panel is about the tool in hand
    setPanel(null);
  }, [tool]);

  function toggle(p: Panel, e: MouseEvent) {
    setKeyed(e.detail === 0);
    setPanel((open) => (open === p ? null : p));
  }
  // a press picks the tool on the way down, so it
  // lifts at once; a click on it once held opens `p`
  const picks = (id: Tool, p: Panel) => ({
    // focus stays put, so a key pressed next
    // doesn't ring the button; Tab still reaches it
    onMouseDown: (e: MouseEvent) => e.preventDefault(),
    onPointerDown: (e: PointerEvent) => {
      if (e.button !== 0) return;
      wasHeld.current = tool === id;
      if (tool !== id) setTool(id);
    },
    onClick: (e: MouseEvent) => {
      // keyboard clicks have no press
      const held = e.detail === 0 ? tool === id : wasHeld.current;
      wasHeld.current = false;
      if (held) toggle(p, e);
      else if (e.detail === 0) setTool(id);
    },
  });
  const heldTool = () => trayRef.current?.querySelector<HTMLElement>(".tool.on") ?? null;
  const close = () => setPanel(null);
  const sized = isSlot(tool) ? null : tool;
  const slotOn = tool === slot;

  return (
    <div id="tray-wrap">
      <div id="dock">
        <div id="tray" ref={trayRef}>
          <button
            ref={slotRef}
            class={`slot${slotOn ? " on" : ""}`}
            {...picks(slot, "slot")}
            title={slotOn ? `${SLOT[slot].title}. Click again for more tools` : SLOT[slot].title}
            aria-label={SLOT[slot].title}
            aria-pressed={slotOn}
            aria-expanded={panel === "slot"}
            aria-controls={slotId}
          >
            <Icon>{SLOT[slot].icon}</Icon>
          </button>
          <span class="tray-sep" />
          {TOOLS.map(({ id, title }) => {
            const on = tool === id;
            const size = sizeOf(id);
            const label =
              id === "eraser"
                ? `${title}. Size ${size}`
                : `${title}. Size ${size}, ${colorName(brushes.value[id].color)}`;
            return (
              <button
                key={id}
                class={`tool${on ? " on" : ""}`}
                {...picks(id, "ink")}
                title={
                  on
                    ? `${title}. Click again for size${id === "eraser" ? "" : " and color"}`
                    : title
                }
                aria-label={label}
                aria-pressed={on}
                aria-expanded={on ? panel === "ink" : undefined}
                aria-controls={on ? inkId : undefined}
              >
                {on && <InkDot tool={id} />}
                {id === "eraser" ? (
                  <EraserArt />
                ) : id === "pen" ? (
                  <PenArt color={brushes.value.pen.color} />
                ) : (
                  <BrushArt color={brushes.value.brush.color} />
                )}
              </button>
            );
          })}
        </div>
        <button
          id="settings-toggle"
          ref={settingsRef}
          disabled={!hasSettings(tool)}
          title={hasSettings(tool) ? "Tool settings" : "No settings for this tool"}
          aria-label="Tool settings"
          aria-expanded={panel === "settings"}
          aria-controls={settingsId}
          onClick={(e) => toggle("settings", e)}
        >
          <Icon>
            <path d="M4 7h9M17 7h3M4 17h3M11 17h9" />
            <circle cx="15" cy="7" r="2" />
            <circle cx="9" cy="17" r="2" />
          </Icon>
        </button>
      </div>
      <div id="tray-foot" />
      <TrayPopover
        id={slotId}
        kind="tools"
        label="Tools"
        open={panel === "slot"}
        focus={keyed}
        anchor={() => slotRef.current}
        onClose={close}
      >
        <div class="menu-items">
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
      </TrayPopover>
      <TrayPopover
        id={inkId}
        kind="ink"
        label={sized === "eraser" ? "Eraser size" : "Size and color"}
        open={panel === "ink" && sized != null}
        focus={keyed}
        anchor={heldTool}
        onClose={close}
      >
        {sized === "eraser" ? (
          <SizeSlider
            tool="eraser"
            value={eraser.value.size}
            onInput={(size) => (eraser.value = { size })}
          />
        ) : (
          sized != null && <BrushControls brush={sized} />
        )}
      </TrayPopover>
      <TrayPopover
        id={settingsId}
        kind="knobs"
        label="Tool settings"
        open={panel === "settings"}
        focus={keyed}
        anchor={() => settingsRef.current}
        onClose={close}
      >
        <ToolSettings tool={tool} />
      </TrayPopover>
    </div>
  );
}
