import { useId, useRef } from "preact/hooks";
import { usePopoverMenu } from "../hooks/usePopoverMenu";

const COLORS = [
  { hex: "#000000", name: "Black" },
  { hex: "#8b8d98", name: "Gray" },
  { hex: "#e5484d", name: "Red" },
  { hex: "#f76b15", name: "Orange" },
  { hex: "#ffc53d", name: "Yellow" },
  { hex: "#30a46c", name: "Green" },
  { hex: "#0090ff", name: "Blue" },
  { hex: "#8e4ec6", name: "Purple" },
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
    <div class="swatches" role="group" aria-label={label}>
      {onClear && (
        <button
          class={`swatch transparent${value === null ? " on" : ""}`}
          title="Transparent"
          aria-label="Transparent"
          aria-pressed={value === null}
          onClick={onClear}
        />
      )}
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
    </div>
  );
}

// half light, half dark
export function SplitSwatch({
  label,
  light,
  dark,
}: {
  label: string;
  light: Choice;
  dark: Choice | null;
}) {
  const id = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  usePopoverMenu(menuRef, buttonRef);
  const a = light.value ?? "transparent";
  const b = (dark ?? light).value ?? "transparent";
  return (
    <>
      <button
        ref={buttonRef}
        class="swatch"
        style={{ background: `linear-gradient(135deg, ${a} 50%, ${b} 50%), var(--checker)` }}
        title={label}
        aria-label={label}
        popovertarget={id}
      />
      <div class="color-menu" id={id} popover="auto" ref={menuRef}>
        {dark && <span>Light</span>}
        <Swatches label={`${label}, light`} {...light} />
        {dark && <span>Dark</span>}
        {dark && <Swatches label={`${label}, dark`} {...dark} />}
      </div>
    </>
  );
}
