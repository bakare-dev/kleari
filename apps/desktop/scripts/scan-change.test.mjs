// Tests for the scan comparison wording (src/features/cleanup/scanChange.ts), run by Node with its
// TypeScript type stripping: `pnpm test:ui`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { relativeDate, scanChangeNote, scanChangeText } from "../src/features/cleanup/scanChange.ts";

const DAY = 86_400_000;
const now = 100 * DAY;
const snap = (items, bytes, atMs = now - 3 * DAY) => ({ atMs, items, bytes });

test("growth reads with plus signs and an estimate note", () => {
  const text = scanChangeText({ mode: "standard", current: snap(13, 3_200_000_000, now), previous: snap(10, 2_000_000_000) }, now);
  assert.equal(text.headline, "Since the previous Standard scan (3 days ago): +1.2 GB, +3 items");
  assert.equal(text.note, scanChangeNote);
  assert.match(text.note, /estimates/);
  assert.match(text.note, /exclusions and settings/);
  assert.doesNotMatch(text.note, /safe/i);
});

test("shrinking reads with minus signs and singular items", () => {
  const text = scanChangeText({ mode: "deep", current: snap(9, 1_000_000_000, now), previous: snap(10, 1_640_000_000, now - DAY) }, now);
  assert.equal(text.headline, "Since the previous Deep scan (yesterday): -640 MB, -1 item");
});

test("mixed signs are each their own", () => {
  const text = scanChangeText({ mode: "dev", current: snap(12, 1_000_000_000, now), previous: snap(10, 3_000_000_000, now) }, now);
  assert.equal(text.headline, "Since the previous Developer scan (today): -2.0 GB, +2 items");
});

test("nothing changed, no previous scan and no scan at all", () => {
  assert.equal(scanChangeText({ mode: "standard", current: snap(4, 9), previous: snap(4, 9) }, now).headline, "No change in what was found");
  assert.equal(scanChangeText({ mode: "standard", current: snap(4, 9), previous: null }, now).headline, "First scan of this kind - nothing to compare with yet");
  assert.equal(scanChangeText({ mode: null, current: null, previous: null }, now), null);
});

test("relative dates", () => {
  assert.equal(relativeDate(now - 1000, now), "today");
  assert.equal(relativeDate(now + DAY, now), "today");
  assert.equal(relativeDate(now - 2 * DAY, now), "2 days ago");
  assert.match(relativeDate(now - 40 * DAY, now), /^on \d/);
});
