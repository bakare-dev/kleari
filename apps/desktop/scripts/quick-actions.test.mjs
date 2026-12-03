// Tests for the menu bar quick actions rules (src/features/settings/quickActions.ts) and
// their contract parser.
import assert from "node:assert/strict";
import { test } from "node:test";
import { QUICK_ACTIONS_DEFAULT, QUICK_ACTION_IDS, quickActionsValid, readQuickActions, toggleQuickAction } from "../src/features/settings/quickActions.ts";

test("the default is valid and keeps its order", () => {
  assert.deepEqual([...QUICK_ACTIONS_DEFAULT], ["largeFiles", "developer", "quarantine", "keyboardLock"]);
  assert.equal(quickActionsValid(QUICK_ACTIONS_DEFAULT), true);
});

test("checking adds to the end", () => {
  const result = toggleQuickAction(["largeFiles"], "storage");
  assert.deepEqual([...result.actions], ["largeFiles", "storage"]);
  assert.equal(result.hint, null);
});

test("unchecking removes and keeps the order of the rest", () => {
  const result = toggleQuickAction(["largeFiles", "developer", "storage"], "developer");
  assert.deepEqual([...result.actions], ["largeFiles", "storage"]);
  assert.equal(result.hint, null);
});

test("the last one can't be unchecked", () => {
  const result = toggleQuickAction(["storage"], "storage");
  assert.deepEqual([...result.actions], ["storage"]);
  assert.equal(result.hint, "Keep at least one");
});

test("a 7th can't be checked", () => {
  const six = QUICK_ACTION_IDS.slice(0, 6);
  const result = toggleQuickAction(six, "dashboard");
  assert.deepEqual([...result.actions], six);
  assert.equal(result.hint, "Up to 6");
  assert.equal(toggleQuickAction(six, "cleanup").hint, null);
});

test("validation rejects empty, too many, unknown and duplicate entries", () => {
  assert.equal(quickActionsValid([]), false);
  assert.equal(quickActionsValid(QUICK_ACTION_IDS), false);
  assert.equal(quickActionsValid(["largeFiles", "nope"]), false);
  assert.equal(quickActionsValid(["largeFiles", "largeFiles"]), false);
  assert.equal(quickActionsValid([1]), false);
  assert.equal(quickActionsValid(["dashboard", "largeFiles"]), true);
});

test("reading accepts a valid array as a copy and rejects anything else", () => {
  const saved = ["dashboard", "largeFiles"];
  const read = readQuickActions(saved);
  assert.deepEqual(read, saved);
  assert.notEqual(read, saved);
  for (const bad of [undefined, null, "largeFiles", [], ["x"], ["storage", "storage"], QUICK_ACTION_IDS.concat()]) {
    assert.equal(readQuickActions(bad), null);
  }
});
