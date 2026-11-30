// Apple devices use Cmd where others use Ctrl.
export const IS_MAC = /Mac|iPhone|iPad|iPod/.test(navigator.userAgent);
// prefix for shortcuts shown in tooltips, such as "⌘Z" or "Ctrl+Z"
export const MOD = IS_MAC ? "⌘" : "Ctrl+";

// Fields that take typed keys, so Space and undo shortcuts are left to them. Range, checkbox
// and color inputs take no text.
export const TYPING =
  'input:not([type="range"], [type="checkbox"], [type="color"]), textarea, [contenteditable]';
