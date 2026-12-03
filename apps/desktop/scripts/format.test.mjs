// Tests for the shared v2 formatting helpers (src/v2/ui/format.ts), run by Node with its
// TypeScript type stripping: `pnpm test:ui`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { plural } from "../src/v2/ui/format.ts";

test("plural picks the singular only for one", () => {
  assert.equal(plural(0, "item"), "0 items");
  assert.equal(plural(1, "item"), "1 item");
  assert.equal(plural(2, "copy", "copies"), "2 copies");
});

test("plural separates thousands", () => {
  assert.equal(plural(184_220, "item"), "184,220 items");
  assert.equal(plural(61_204, "file"), "61,204 files");
  assert.equal(plural(999, "file"), "999 files");
});
