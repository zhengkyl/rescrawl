import assert from "node:assert/strict";
import { test } from "node:test";
import { resolveCurveOptions } from "../src/options.ts";

test("an option given as undefined takes its default", () => {
  const unset = { zoom: undefined, tolerance: undefined };
  assert.deepEqual(resolveCurveOptions(unset), resolveCurveOptions({}));
});

test("zero tolerance and zoom are refused", () => {
  assert.throws(() => resolveCurveOptions({ tolerance: 0 }), RangeError);
  assert.throws(() => resolveCurveOptions({ zoom: 0 }), RangeError);
});
