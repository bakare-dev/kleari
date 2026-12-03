// Tests for the Storage scan wording (src/features/storage/scanNote.ts), run by Node with its
// TypeScript type stripping: `pnpm test:ui`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { coverageNote, elapsedSoFar, formatElapsed, skippedNote } from "../src/features/storage/scanNote.ts";

const coverage = (patch) => ({ unreadable: 0, symlinksSkipped: 0, otherVolumesSkipped: 0, tooDeep: 0, hardLinksSkipped: 0, ...patch });

test("skipped links and drives are said in plain words", () => {
  assert.equal(skippedNote(coverage({ symlinksSkipped: 12, otherVolumesSkipped: 1 })), "Skipped 12 symbolic links and 1 other drive.");
  assert.equal(skippedNote(coverage({ symlinksSkipped: 1 })), "Skipped 1 symbolic link.");
  assert.equal(skippedNote(coverage({ otherVolumesSkipped: 3 })), "Skipped 3 other drives.");
  assert.equal(skippedNote(coverage({})), null);
});

test("the coverage note adds what could not be read", () => {
  assert.equal(coverageNote(coverage({})), null);
  assert.equal(
    coverageNote(coverage({ unreadable: 2, tooDeep: 1, symlinksSkipped: 4 })),
    "Skipped 4 symbolic links. 3 items couldn’t be read or counted, so sizes marked “at least” are minimums.",
  );
  assert.equal(coverageNote(coverage({ hardLinksSkipped: 1 })), "1 item couldn’t be read or counted, so sizes marked “at least” are minimums.");
});

test("elapsed time is worked out from the event, not a timer", () => {
  assert.equal(elapsedSoFar(1_000, 13_400), "12 s");
  assert.equal(elapsedSoFar(0, 70_000), "1 min 10 s");
  assert.equal(elapsedSoFar(null, 5_000), null);
  assert.equal(elapsedSoFar(5_000, null), null);
  assert.equal(elapsedSoFar(9_000, 5_000), "1 s");
});

test("elapsed time reads as seconds then minutes", () => {
  assert.equal(formatElapsed(400), "1 s");
  assert.equal(formatElapsed(59_000), "59 s");
  assert.equal(formatElapsed(120_000), "2 min");
});
