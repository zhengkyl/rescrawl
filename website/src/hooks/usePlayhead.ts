import type { ReadonlySignal } from "@preact/signals";
import { useSignal } from "@preact/signals";
import { useEffect, useRef, useState } from "preact/hooks";

// replay time in ms; stops at `duration`, or wraps to 0 when `loop` is set
export function usePlayhead(duration: ReadonlySignal<number>, loop = false) {
  const [playing, setPlaying] = useState(false);
  const loopRef = useRef(loop);
  loopRef.current = loop;
  const elapsed = useSignal(0);
  const rafRef = useRef<number | null>(null);

  function pause() {
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    setPlaying(false);
  }

  function seek(ms: number) {
    pause();
    elapsed.value = ms;
  }

  function startPlayback() {
    pause();
    const from = elapsed.value >= duration.value ? 0 : elapsed.value;
    let origin = performance.now() - from;
    elapsed.value = from;
    setPlaying(true);
    const frame = () => {
      const t = performance.now() - origin;
      if (t < duration.value) {
        elapsed.value = t;
        rafRef.current = requestAnimationFrame(frame);
      } else if (loopRef.current && duration.value > 0) {
        origin += duration.value * Math.floor(t / duration.value);
        elapsed.value = performance.now() - origin;
        rafRef.current = requestAnimationFrame(frame);
      } else {
        seek(duration.value);
      }
    };
    rafRef.current = requestAnimationFrame(frame);
  }

  useEffect(() => pause, []);

  return { elapsed, duration, isPlaying: playing, seek, pause, startPlayback };
}

export type Playhead = ReturnType<typeof usePlayhead>;
