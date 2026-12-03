export function loadObj<T extends object>(key: string, defaults: T): T {
  try {
    const saved = JSON.parse(localStorage.getItem(key)!);
    if (saved !== null && typeof saved === "object") return { ...defaults, ...saved };
  } catch {}
  return { ...defaults };
}

export function saveObj(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}
