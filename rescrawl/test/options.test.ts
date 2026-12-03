import assert from "node:assert/strict";
import { test } from "node:test";
import { resolveOptions } from "../src/options.ts";

test("an option given as undefined takes its default", () => {
  const unset = { zoom: undefined, tolerance: undefined };
  assert.deepEqual(resolveOptions(unset), resolveOptions({}));
});

test("zero tolerance and zoom are refused", () => {
  assert.throws(() => resolveOptions({ tolerance: 0 }), RangeError);
  assert.throws(() => resolveOptions({ zoom: 0 }), RangeError);
});
