// Tests for the popover's tabs (src/features/menubar/popoverTabs.ts), run by Node with its
// TypeScript type stripping: `pnpm test:ui`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { activityEmptyNote, popoverTabs, tabAccessibleName, tabForKey, warningCount } from "../src/features/menubar/popoverTabs.ts";

test("three tabs, Overview first", () => {
  assert.deepEqual(popoverTabs.map((tab) => [tab.id, tab.label]), [
    ["overview", "Overview"],
    ["activity", "Activity"],
    ["actions", "Actions"],
  ]);
});

test("only warnings are counted for the badge, including ones beyond the three shown", () => {
  assert.equal(warningCount([]), 0);
  assert.equal(warningCount([{ warning: false }]), 0);
  assert.equal(warningCount([{ warning: true }, { warning: false }, { warning: true }, { warning: true }, { warning: true }]), 4);
});

test("a tab's accessible name includes the badge count", () => {
  assert.equal(tabAccessibleName("Activity", 0), "Activity");
  assert.equal(tabAccessibleName("Activity", 1), "Activity, 1 warning");
  assert.equal(tabAccessibleName("Activity", 3), "Activity, 3 warnings");
});

test("arrow keys wrap around, Home and End jump, other keys are left alone", () => {
  assert.equal(tabForKey("overview", "ArrowRight"), "activity");
  assert.equal(tabForKey("actions", "ArrowRight"), "overview");
  assert.equal(tabForKey("overview", "ArrowLeft"), "actions");
  assert.equal(tabForKey("activity", "ArrowLeft"), "overview");
  assert.equal(tabForKey("activity", "Home"), "overview");
  assert.equal(tabForKey("activity", "End"), "actions");
  assert.equal(tabForKey("activity", "Escape"), null);
  assert.equal(tabForKey("activity", "Tab"), null);
});

test("Activity says why it is empty only when compact hides everything in it", () => {
  assert.equal(activityEmptyNote(true, 0), "Compact menu bar hides Resource Hogs, and there are no insights right now.");
  assert.equal(activityEmptyNote(true, 2), null);
  assert.equal(activityEmptyNote(false, 0), null);
});
