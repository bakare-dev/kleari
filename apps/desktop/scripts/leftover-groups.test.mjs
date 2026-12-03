// Tests for the Apps page's leftover grouping and age text (src/features/apps/leftoverGroups.ts).
import assert from "node:assert/strict";
import { test } from "node:test";
import { groupLeftovers, kindHeading, kindNote, ageText, installedText, CAUTION } from "../src/features/apps/leftoverGroups.ts";

const left = (kind, bytes, lowerBound = false) => ({ kind, bytes, lowerBound, name: kind, location: "~/Library/x" });

test("groups follow a fixed order, skip empty kinds and total counts and sizes", () => {
  const groups = groupLeftovers([left("caches", 5), left("supportData", 10), left("caches", 7, true), left("preferences", 1)]);
  assert.deepEqual(groups.map((g) => [g.kind, g.entries.length, g.bytes, g.lowerBound]), [
    ["preferences", 1, 1, false],
    ["caches", 2, 12, true],
    ["supportData", 1, 10, false],
  ]);
});

test("no leftovers give no groups", () => {
  assert.deepEqual(groupLeftovers([]), []);
});

test("headings and notes are plain and never call data disposable", () => {
  assert.equal(kindHeading("supportData"), "App data");
  assert.equal(kindNote("preferences"), "settings the app saved");
  assert.equal(kindNote("caches"), "temporary copies the app can rebuild");
  assert.match(kindNote("supportData"), /check before removing/);
  for (const kind of ["preferences", "caches", "supportData", "other"]) {
    assert.doesNotMatch(`${kindHeading(kind)} ${kindNote(kind)}`, /disposable|safe to remove/i);
  }
  assert.doesNotMatch(CAUTION, /disposable|safe to remove/i);
  assert.match(CAUTION, /your own work/);
});

const DAY = 86_400_000;
const now = 1_000 * DAY;

test("age text is relative and local", () => {
  assert.equal(ageText(now - 1000, now), "today");
  assert.equal(ageText(now - 1 * DAY, now), "yesterday");
  assert.equal(ageText(now - 12 * DAY, now), "12 days ago");
  assert.equal(ageText(now - 90 * DAY, now), "3 months ago");
  assert.equal(ageText(now - 400 * DAY, now), "1 year ago");
  assert.equal(ageText(now - 800 * DAY, now), "2 years ago");
  assert.equal(ageText(now + DAY, now), "today");
});

test("installed text combines version and age, with either missing", () => {
  assert.equal(installedText("1.2", now - 90 * DAY, now), "Version 1.2 · changed 3 months ago");
  assert.equal(installedText(null, now - 90 * DAY, now), "Changed 3 months ago");
  assert.equal(installedText("1.2", null, now), "Version 1.2");
  assert.equal(installedText(null, null, now), null);
});
