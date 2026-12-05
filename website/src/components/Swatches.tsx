import { useId, useRef } from "preact/hooks";
import { usePopoverMenu } from "../hooks/usePopoverMenu";

// grays, then colors, five a row
// the colors read on white and on black
const COLORS = [
  { hex: "#000000", name: "Black" },
  { hex: "#1d1a17", name: "Almost black" },
  { hex: "#8a8580", name: "Gray" },
  { hex: "#f6f3ed", name: "Almost white" },
  { hex: "#ffffff", name: "White" },
  { hex: "#d24f39", name: "Vermilion" },
  { hex: "#e48233", name: "Orange" },
  { hex: "#f3c443", name: "Yellow" },
  { hex: "#558a49", name: "Sap green" },
  { hex: "#3a55b1", name: "Ultramarine" },
];

// null is transparent, offered with `onClear`
type Choice = {
  value: string | null;
  onPick: (color: string) => void;
  onClear?: () => void;
};

export function Swatches({ label, value, onPick, onClear }: Choice & { label: string }) {
  const custom = value !== null && !COLORS.some((c) => c.hex === value);
  return (
    <div role="group" aria-label={label}>
      <div class="swatches palette">
        {COLORS.map((c) => (
          <button
            key={c.hex}
            class={`swatch${c.hex === value ? " on" : ""}`}
            style={{ background: c.hex }}
            title={c.name}
            aria-label={c.name}
            aria-pressed={c.hex === value}
            onClick={() => onPick(c.hex)}
          />
        ))}
      </div>
      <div class="swatches custom-color">
        {onClear && (
          <button
            class={`swatch transparent${value === null ? " on" : ""}`}
            title="Transparent"
            aria-label="Transparent"
            aria-pressed={value === null}
            onClick={onClear}
          />
        )}
        <label
          class={`swatch custom${custom ? " on" : ""}`}
          title="Any color"
          style={custom ? { background: value } : {}}
        >
          <input
            type="color"
            value={value ?? "#ffffff"}
            onInput={(e) => onPick(e.currentTarget.value)}
            aria-label="Any color"
          />
        </label>
        <span>Custom</span>
        {custom && <code>{value}</code>}
      </div>
    </div>
  );
}

// one choice, picked from a menu
export function SwatchMenu({ label, ...choice }: Choice & { label: string }) {
  const id = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  usePopoverMenu(menuRef, buttonRef);
  return (
    <>
      <button
        ref={buttonRef}
        class="swatch"
        style={{ background: choice.value ?? "var(--checker)" }}
        title={label}
        aria-label={label}
        popovertarget={id}
      />
      <div class="color-menu" id={id} popover="auto" ref={menuRef}>
        <Swatches label={label} {...choice} />
      </div>
    </>
  );
}
