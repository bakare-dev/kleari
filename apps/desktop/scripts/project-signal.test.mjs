// Tests for the abandoned-looking project signal (src/features/developer/projectSignal.ts),
// run by Node with its TypeScript type stripping: `pnpm test:ui`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { projectSignal, quietMonths, quietNote } from "../src/features/developer/projectSignal.ts";

const DAY = 86_400_000;
const NOW = 1_800_000_000_000;

test("no commit information is unknown", () => {
  assert.equal(projectSignal(null, NOW), "unknown");
});

test("under 90 days is active", () => {
  assert.equal(projectSignal(NOW, NOW), "active");
  assert.equal(projectSignal(NOW - 89 * DAY, NOW), "active");
});

test("90 to 365 days is quiet, both ends included", () => {
  assert.equal(projectSignal(NOW - 90 * DAY, NOW), "quiet");
  assert.equal(projectSignal(NOW - 365 * DAY, NOW), "quiet");
});

test("over 365 days is longQuiet", () => {
  assert.equal(projectSignal(NOW - 365 * DAY - 1, NOW), "longQuiet");
  assert.equal(projectSignal(NOW - 2000 * DAY, NOW), "longQuiet");
});

test("a commit dated in the future counts as active", () => {
  assert.equal(projectSignal(NOW + 30 * DAY, NOW), "active");
});

test("months of quiet are whole months, 2 at the quiet boundary, like the row age", () => {
  assert.equal(quietMonths(NOW - 90 * DAY, NOW), 2);
  assert.equal(quietMonths(NOW - 400 * DAY, NOW), 13);
  assert.equal(quietMonths(NOW + DAY, NOW), 0);
});

test("the quiet note appears only for quiet projects and never for unknown or active ones", () => {
  assert.equal(quietNote(null, NOW), undefined);
  assert.equal(quietNote(NOW - 10 * DAY, NOW), undefined);
  assert.equal(quietNote(NOW - 120 * DAY, NOW), "No commits for 3 months");
  assert.equal(quietNote(NOW - 400 * DAY, NOW), "No commits for 13 months");
});
