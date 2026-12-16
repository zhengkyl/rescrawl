// `make`, once for each object. It's kept on the object,
// where a spread copy doesn't take it: a WeakMap slows
// down garbage collection while drawing, as each frame
// makes a stroke
export function cached<K extends object, V>(make: (key: K) => V): (key: K) => V {
  const made = Symbol();
  return (key: K & { [made]?: V }) => {
    if (!(made in key)) Object.defineProperty(key, made, { value: make(key) });
    return key[made]!;
  };
}
