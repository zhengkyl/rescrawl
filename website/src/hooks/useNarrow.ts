import { signal } from "@preact/signals";

const query = matchMedia("(max-width: 700px)");
const narrow = signal(query.matches);
query.addEventListener("change", () => (narrow.value = query.matches));

// a phone, or a window as narrow, where dialogs and
// menus are drawers
export const useNarrow = () => narrow.value;
