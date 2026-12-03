import assert from "node:assert/strict";
import { test } from "node:test";
import { reviewIdsFor } from "../src/features/developer/entryRules.ts";

test("an information-only row never sends anything to the preview", () => {
  assert.deepEqual(reviewIdsFor(true, "abc"), []);
  assert.deepEqual(reviewIdsFor(true, null), []);
});

test("an ordinary row sends its review item when it has one", () => {
  assert.deepEqual(reviewIdsFor(false, "abc"), ["abc"]);
  assert.deepEqual(reviewIdsFor(false, null), []);
});
