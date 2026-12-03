// Tests for the popover's Quick Actions registry (src/features/menubar/quickActions.ts),
// run by Node with its TypeScript type stripping: `pnpm test:ui`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_QUICK_ACTIONS, MAX_QUICK_ACTIONS, parseQuickActions, quickActionIds, resolveQuickActions } from "../src/features/menubar/quickActions.ts";

const ids = (actions) => actions.map((action) => action.id);

test("every id has a label, a sub-label and a way to open or run", () => {
  for (const action of resolveQuickActions(quickActionIds.slice(0, 6))) {
    assert.ok(action.label.length > 0 && action.sub.length > 0 && action.title.length > 0, action.id);
  }
  const all = quickActionIds.flatMap((id) => resolveQuickActions([id]));
  assert.deepEqual(ids(all), [...quickActionIds]);
});

test("the list keeps its order", () => {
  assert.deepEqual(ids(resolveQuickActions(["dashboard", "quickScan", "largeFiles"])), ["dashboard", "quickScan", "largeFiles"]);
});

test("unknown ids and repeats are ignored", () => {
  assert.deepEqual(ids(resolveQuickActions(["nope", "storage", "storage", "emptyTrash"])), ["storage"]);
});

test("at most six show", () => {
  assert.equal(resolveQuickActions([...quickActionIds]).length, MAX_QUICK_ACTIONS);
});

test("with nothing usable, or no list yet, the defaults show", () => {
  assert.deepEqual(ids(resolveQuickActions(null)), [...DEFAULT_QUICK_ACTIONS]);
  assert.deepEqual(ids(resolveQuickActions([])), [...DEFAULT_QUICK_ACTIONS]);
  assert.deepEqual(ids(resolveQuickActions(["bogus"])), [...DEFAULT_QUICK_ACTIONS]);
});

test("keyboard lock runs the lock and quick scan opens its own destination", () => {
  const [lock, scan] = resolveQuickActions(["keyboardLock", "quickScan"]);
  assert.deepEqual(lock.does, { kind: "lock" });
  assert.deepEqual(scan.does, { kind: "open", route: "quickScan" });
});

test("no action claims to delete anything", () => {
  for (const action of resolveQuickActions(quickActionIds.slice(0, 6)).concat(resolveQuickActions(quickActionIds.slice(6)))) {
    assert.doesNotMatch(`${action.label} ${action.sub} ${action.title}`, /delete|empty|remove|erase/i, action.id);
  }
});

test("the response must be a list of strings", () => {
  assert.deepEqual(parseQuickActions(["largeFiles", "futureThing"]), ["largeFiles", "futureThing"]);
  assert.throws(() => parseQuickActions("largeFiles"));
  assert.throws(() => parseQuickActions([1]));
  assert.throws(() => parseQuickActions(null));
});
