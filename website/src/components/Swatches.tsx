import { useId, useRef } from "preact/hooks";
import { usePopoverMenu } from "../hooks/usePopoverMenu";
import { savedSignal } from "../storage";
import "./swatches.css";

// grays, then colors, five a row
// the colors read on white and on black
const COLORS = [
  { hex: "#000000", name: "Black" },
  { hex: "#1d1a17", name: "Off-black" },
  { hex: "#8a8580", name: "Gray" },
  { hex: "#f6f3ed", name: "Off-white" },
  { hex: "#ffffff", name: "White" },
  { hex: "#d24f39", name: "Red" },
  { hex: "#e48233", name: "Orange" },
  { hex: "#f3c443", name: "Yellow" },
  { hex: "#558a49", name: "Green" },
  { hex: "#3a55b1", name: "Blue" },
];

const ROW = 5;

// the palette's name, else the hex
export function colorName(color: string | null): string {
  if (color == null) return "Transparent";
  return COLORS.find((c) => c.hex === color)?.name ?? color;
}

// custom colors, newest first, as many
// as fit beside the picker
const recent = savedSignal("rescrawl-recent-colors-1", { colors: [] as string[] });

function remember(color: string) {
  if (COLORS.some((c) => c.hex === color)) return;
  const colors = recent.value.colors.filter((c) => c !== color);
  recent.value = { colors: [color, ...colors].slice(0, ROW - 1) };
}

// null is transparent, offered with `onClear`
type Choice = {
  value: string | null;
  onPick: (color: string) => void;
  onClear?: () => void;
};

// arrow keys move to the next radio and pick it
function onArrow(e: KeyboardEvent) {
  const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
  if (step == null) return;
  const group = e.currentTarget as HTMLElement;
  const radios = [...group.querySelectorAll<HTMLElement>('[role="radio"]')];
  const i = radios.indexOf(document.activeElement as HTMLElement);
  if (i === -1) return;
  e.preventDefault();
  const next = radios[(i + step + radios.length) % radios.length];
  next.focus();
  next.click();
}

// `recents`: how many custom colors, by default what
// fills the row
export function Swatches({
  label,
  value,
  onPick,
  onClear,
  recents: count = ROW - (onClear ? 2 : 1),
}: Choice & { label: string; recents?: number }) {
  const recents = recent.value.colors.slice(0, count);
  const custom = value != null && !COLORS.some((c) => c.hex === value) && !recents.includes(value);
  // one tab stop: the picked radio, else the first
  const radio = (color: string | null, first = false) => ({
    role: "radio" as const,
    "aria-checked": color === value,
    tabIndex: color === value || (first && custom) ? 0 : -1,
  });
  return (
    <div role="radiogroup" aria-label={label} onKeyDown={onArrow}>
      <div class="swatches palette">
        {COLORS.map((c, i) => (
          <button
            key={c.hex}
            {...radio(c.hex, i === 0)}
            class={`swatch${c.hex === value ? " on" : ""}`}
            style={{ background: c.hex }}
            title={c.name}
            aria-label={c.name}
            onClick={() => onPick(c.hex)}
          />
        ))}
      </div>
      <div class="swatches palette custom-color">
        {onClear && (
          <button
            {...radio(null)}
            class={`swatch transparent${value == null ? " on" : ""}`}
            title="Transparent"
            aria-label="Transparent"
            onClick={onClear}
          />
        )}
        <label
          class={`swatch custom${custom ? " on" : ""}`}
          title="Custom color"
          style={custom ? { background: value } : {}}
        >
          <input
            type="color"
            value={value ?? "#ffffff"}
            onInput={(e) => onPick(e.currentTarget.value)}
            // once the picker closes, not while dragging
            onChange={(e) => remember(e.currentTarget.value)}
            aria-label={custom ? `Custom color ${value}` : "Custom color"}
          />
        </label>
        {recents.map((c) => (
          <button
            key={c}
            {...radio(c)}
            class={`swatch${c === value ? " on" : ""}`}
            style={{ background: c }}
            title={`Recent color ${c}`}
            aria-label={`Recent color ${c}`}
            onClick={() => onPick(c)}
          />
        ))}
      </div>
    </div>
  );
}

// one choice, picked from a menu
// the button names the picked color
export function SwatchMenu({ label, ...choice }: Choice & { label: string }) {
  const id = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  usePopoverMenu(menuRef, buttonRef);
  const named = `${label}: ${colorName(choice.value)}`;
  return (
    <>
      <button
        ref={buttonRef}
        class="swatch"
        style={{ background: choice.value ?? "var(--checker)" }}
        title={named}
        aria-label={named}
        popovertarget={id}
      />
      <div class="menu raised color-menu" id={id} popover="auto" ref={menuRef}>
        <Swatches label={label} {...choice} />
      </div>
    </>
  );
}
