// Apple devices use Cmd where others use Ctrl.
export const IS_MAC = /Mac|iPhone|iPad|iPod/.test(navigator.userAgent);
// prefix for shortcuts shown in tooltips, such as "⌘Z" or "Ctrl+Z"
export const MOD = IS_MAC ? "⌘" : "Ctrl+";
export const SHIFT = IS_MAC ? "⇧" : "Shift+";

// the letter of a key, lower case: the one it types where that's
// Latin, else the one at its place on a QWERTY keyboard
export function letterOf(e: KeyboardEvent): string {
  if (/^[a-z]$/i.test(e.key)) return e.key.toLowerCase();
  return e.code.startsWith("Key") ? e.code.slice(3).toLowerCase() : "";
}

// Fields that take typed keys, so Space and undo shortcuts are left to them. Range, checkbox
// and color inputs take no text.
export const TYPING =
  'input:not([type="range"], [type="checkbox"], [type="color"]), textarea, [contenteditable]';
