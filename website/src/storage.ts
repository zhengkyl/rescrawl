import { effect, type Signal, signal } from "@preact/signals";

// loaded once, saved on every change
export function savedSignal<T extends object>(key: string, defaults: T): Signal<T> {
  let value = defaults;
  try {
    const saved = JSON.parse(localStorage.getItem(key)!);
    if (saved !== null && typeof saved === "object") value = { ...defaults, ...saved };
  } catch {}
  const s = signal(value);
  effect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(s.value));
    } catch {}
  });
  return s;
}
