import { useSignalEffect } from "@preact/signals";
import { useApp } from "../../context";
import { clamp } from "../../math";
import { prefs } from "../../prefs";

// Dots or lines on the page, in LAYERS spacings, each STEP
// times the last. The ones too close on screen fade out.
const LAYERS = 3;
const STEP = 4;
const FADE_FROM_PX = 6;
const FADE_TO_PX = 24;
const DOT_ALPHA = 0.14;
const LINE_ALPHA = 0.05;

// of the middle layer, drawing px
export const SPACING_RANGE = { min: FADE_TO_PX, max: FADE_TO_PX * STEP };

function fadeAt(px: number): number {
  const u = Math.log(px / FADE_FROM_PX) / Math.log(FADE_TO_PX / FADE_FROM_PX);
  const c = clamp(u, 0, 1);
  return c * c * (3 - 2 * c);
}

// CSS background, so panning doesn't re-render
export function usePattern() {
  const { view } = useApp();
  useSignalEffect(() => {
    const { pattern, spacing } = prefs.value;
    const zoom = view.zoom.value;
    const x = view.panX.value;
    const y = view.panY.value;
    const images: string[] = [];
    const sizes: string[] = [];
    const positions: string[] = [];
    for (let i = 0; i < LAYERS && pattern !== "none"; i++) {
      const s = spacing * STEP ** (i - 1) * zoom;
      const fade = fadeAt(s);
      if (fade === 0) continue;
      if (pattern === "dots") {
        const ink = `rgba(0, 0, 0, ${DOT_ALPHA * fade})`;
        images.push(`radial-gradient(circle, ${ink} 1px, transparent 1.5px)`);
        sizes.push(`${s}px ${s}px`);
        positions.push(`${x - s / 2}px ${y - s / 2}px`);
      } else {
        const ink = `rgba(0, 0, 0, ${LINE_ALPHA * fade})`;
        images.push(`linear-gradient(${ink} 1px, transparent 1px)`);
        sizes.push(`100% ${s}px`);
        positions.push(`0 ${y}px`);
      }
    }
    const { style } = view.svgRef.current!;
    style.backgroundImage = images.join(", ");
    style.backgroundSize = sizes.join(", ");
    style.backgroundPosition = positions.join(", ");
  });
}
