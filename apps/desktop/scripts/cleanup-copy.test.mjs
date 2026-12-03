// Tests for the Smart Scan confidence label and the Recovery Centre wording
// (src/features/cleanup/confidence.ts, recoveryText.ts), run by Node: `pnpm test:ui`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { CONFIDENCE_LEGEND, confidenceLabel } from "../src/features/cleanup/confidence.ts";
import {
  CONFLICT_TEXT,
  RETENTION_TEXT,
  freeSpaceText,
  movedText,
  originLabel,
} from "../src/features/cleanup/recoveryText.ts";

test("confidence comes only from certainty", () => {
  assert.equal(confidenceLabel("high"), "High confidence");
  assert.equal(confidenceLabel("medium"), "Medium confidence");
  assert.equal(confidenceLabel("unknown"), "Low confidence");
  assert.equal(confidenceLabel("High"), "High confidence");
  assert.equal(confidenceLabel("Medium"), "Medium confidence");
  assert.equal(confidenceLabel("Unknown"), "Low confidence");
});

test("the legend says confidence is not a promise", () => {
  assert.match(CONFIDENCE_LEGEND, /not a promise it is unneeded/);
  assert.match(CONFIDENCE_LEGEND, /Inspect before you approve/);
});

test("origins read as plain labels", () => {
  assert.equal(originLabel("standard"), "From a Standard scan");
  assert.equal(originLabel("deep"), "From a Deep scan");
  assert.equal(originLabel("dev"), "From a Developer scan");
  assert.equal(originLabel("sent"), "Sent from Storage/Files");
});

test("the moved date gives a relative and an absolute time", () => {
  const now = new Date(2026, 11, 3, 12, 0).getTime();
  const threeDays = new Date(2026, 11, 0, 9, 15).getTime(); // 30 Nov, 09:15
  const text = movedText(threeDays, now);
  assert.match(text, /^Moved to quarantine 3 days ago \(/);
  assert.match(text, /30 Nov 2026/);
  assert.match(movedText(now - 5 * 60_000, now), /^Moved to quarantine 5 minutes ago \(/);
  assert.match(movedText(now - 30_000, now), /^Moved to quarantine just now \(/);
  assert.match(movedText(now - 3 * 3_600_000, now), /^Moved to quarantine 3 hours ago \(/);
  assert.match(movedText(now - 86_400_000 * 1.2, now), /1 day ago/);
});

test("retention and conflict wording is exact and promises no period", () => {
  assert.equal(RETENTION_TEXT, "Kleari never empties quarantine by itself. Items stay until you restore or delete them.");
  assert.equal(CONFLICT_TEXT, "Something is already at the original place. Kleari never overwrites it, so this item stays in quarantine.");
});

test("free space shows only when it is known", () => {
  assert.equal(freeSpaceText(null), null);
  assert.equal(freeSpaceText(250 * 1e9), "Free space on this Mac: 250 GB (not counting space macOS can free by itself)");
  assert.equal(freeSpaceText(0), "Free space on this Mac: 0 GB (not counting space macOS can free by itself)");
});
