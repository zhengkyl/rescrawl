// `make`, once for each object
export function cached<K extends object, V>(make: (key: K) => V): (key: K) => V {
  const made = new WeakMap<K, { value: V }>();
  return (key) => {
    let found = made.get(key);
    if (found == null) {
      found = { value: make(key) };
      made.set(key, found);
    }
    return found.value;
  };
}
