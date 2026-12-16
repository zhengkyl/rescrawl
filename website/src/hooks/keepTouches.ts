// Keeps the touches on an element from the browser, which
// leaves them to its pointer events. On iOS it takes more
// than touch-action: none, which lets a drag swipe the page
// back, and a held press select text, user-select: none
// or not (WebKit bug 296492).
// `when`: not for now, so that a tap clicks
export function keepTouches(
  element: Element,
  { signal, when = () => true }: { signal: AbortSignal; when?: () => boolean },
) {
  const onStart = (e: Event) => {
    if (!when()) return;
    e.preventDefault();
    // the prevented touch doesn't blur a focused input
    (document.activeElement as HTMLElement | null)?.blur();
  };
  const onMove = (e: Event) => e.preventDefault();
  element.addEventListener("touchstart", onStart, { passive: false, signal });
  element.addEventListener("touchmove", onMove, { passive: false, signal });
}
