// Tests for the menu bar settings rules: reordering, popover cards, and their parsers.
import assert from "node:assert/strict";
import { test } from "node:test";
import { QUICK_ACTIONS_DEFAULT, moveQuickAction } from "../src/features/settings/quickActions.ts";
import {
  POPOVER_CARDS_DEFAULT,
  POPOVER_REFRESH_DEFAULT,
  moveCard,
  readPopoverCards,
  readPopoverRefresh,
  toggleCard,
} from "../src/features/settings/popoverCards.ts";
import { moveItem } from "../src/features/settings/reorder.ts";

test("moveItem moves within bounds and stays put at the ends", () => {
  assert.deepEqual(moveItem(["a", "b", "c"], "b", -1), ["b", "a", "c"]);
  assert.deepEqual(moveItem(["a", "b", "c"], "b", 1), ["a", "c", "b"]);
  assert.deepEqual(moveItem(["a", "b", "c"], "a", -1), ["a", "b", "c"]);
  assert.deepEqual(moveItem(["a", "b", "c"], "c", 1), ["a", "b", "c"]);
  assert.deepEqual(moveItem(["a", "b"], "z", 1), ["a", "b"]);
});

test("moveQuickAction reorders the saved list", () => {
  assert.deepEqual(moveQuickAction(QUICK_ACTIONS_DEFAULT, "quarantine", -1), ["largeFiles", "quarantine", "developer", "keyboardLock"]);
});

test("card defaults", () => {
  assert.deepEqual([...POPOVER_CARDS_DEFAULT], ["storage", "memory", "cpu", "battery"]);
  assert.equal(POPOVER_REFRESH_DEFAULT, "standard");
});

test("toggling a card keeps at least one and at most four, unchecking removes, checking appends", () => {
  assert.equal(toggleCard(["cpu"], "cpu").hint, "Keep at least one");
  assert.deepEqual([...toggleCard(["cpu"], "cpu").cards], ["cpu"]);
  assert.deepEqual([...toggleCard(["storage", "cpu"], "storage").cards], ["cpu"]);
  assert.deepEqual([...toggleCard(["cpu"], "memory").cards], ["cpu", "memory"]);
  assert.equal(toggleCard(["cpu"], "memory").hint, null);
});

test("moveCard reorders", () => {
  assert.deepEqual(moveCard(["storage", "memory", "cpu", "battery"], "battery", -1), ["storage", "memory", "battery", "cpu"]);
});

test("readPopoverCards validates like Rust", () => {
  assert.deepEqual(readPopoverCards(["cpu", "storage"]), ["cpu", "storage"]);
  assert.equal(readPopoverCards([]), null);
  assert.equal(readPopoverCards(["cpu", "cpu"]), null);
  assert.equal(readPopoverCards(["cpu", "disk"]), null);
  assert.equal(readPopoverCards(["storage", "memory", "cpu", "battery", "cpu"]), null);
  assert.equal(readPopoverCards("cpu"), null);
});

test("readPopoverRefresh accepts only the two modes", () => {
  assert.equal(readPopoverRefresh("relaxed"), "relaxed");
  assert.equal(readPopoverRefresh("standard"), "standard");
  assert.equal(readPopoverRefresh("fast"), null);
});
