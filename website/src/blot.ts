const FRAMES = 30;
const POINTS = 192;
const DURATION = 800;
// `n` waves around the edge, drifting by
// `drift` radians over the animation
const WAVES = [
  { n: 3, weight: 0.55, drift: 2 },
  { n: 5, weight: 0.3, drift: -3 },
  { n: 9, weight: 0.15, drift: 4 },
];

// an ink blot at `t` of its spread
// the waves push the edge out to 1.2 `r`,
// so `r` alone covers what it must
function blot(x: number, y: number, r: number, t: number, phases: number[]): string {
  const points: string[] = [];
  for (let i = 0; i < POINTS; i++) {
    const a = (i / POINTS) * 2 * Math.PI;
    let w = 0;
    WAVES.forEach(({ n, weight, drift }, j) => {
      w += weight * Math.sin(n * a + phases[j] + drift * t);
    });
    const e = r * (1.1 + 0.1 * w);
    points.push(`${(x + e * Math.cos(a)).toFixed(1)}px ${(y + e * Math.sin(a)).toFixed(1)}px`);
  }
  return `polygon(${points.join(", ")})`;
}

// the page after `update` spreads as a blot
// from `button` to the dialog's corners
export function blotTransition(button: HTMLElement, update: () => void) {
  if (
    document.startViewTransition === undefined ||
    matchMedia("(prefers-reduced-motion: reduce)").matches
  ) {
    update();
    return;
  }
  const b = button.getBoundingClientRect();
  const x = b.left + b.width / 2;
  const y = b.top + b.height / 2;
  const d = button.closest("dialog")!.getBoundingClientRect();
  const radius = Math.hypot(Math.max(x - d.left, d.right - x), Math.max(y - d.top, d.bottom - y));
  const phases = WAVES.map(() => Math.random() * 2 * Math.PI);
  const frames = Array.from({ length: FRAMES + 1 }, (_, i) => {
    const t = i / FRAMES;
    return { clipPath: blot(x, y, radius * (1 - (1 - t) ** 2), t, phases) };
  });
  // resolves after Preact renders
  const transition = document.startViewTransition(() => {
    update();
    return new Promise((resolve) => setTimeout(resolve));
  });
  transition.ready.then(() =>
    document.documentElement.animate(frames, {
      duration: DURATION,
      pseudoElement: "::view-transition-new(root)",
    }),
  );
}
