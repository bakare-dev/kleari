// Tests for the popover layout helpers (src/features/menubar/popoverLayout.ts), run by Node
// with its TypeScript type stripping: `pnpm test:ui`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_LAYOUT, arrangeCards, parsePopoverLayout, refreshIntervals } from "../src/features/menubar/popoverLayout.ts";

const valid = { quickActions: ["largeFiles"], cards: ["cpu", "storage"], refresh: "relaxed", compact: true };

test("defaults are the four actions, all four cards in order, standard, not compact", () => {
  assert.deepEqual(DEFAULT_LAYOUT, {
    quickActions: ["largeFiles", "developer", "quarantine", "keyboardLock"],
    cards: ["storage", "memory", "cpu", "battery"],
    refresh: "standard",
    compact: false,
  });
});

test("a valid layout parses unchanged", () => {
  assert.deepEqual(parsePopoverLayout(valid), valid);
});

test("bad cards, refresh, compact or actions are rejected", () => {
  for (const bad of [
    null,
    "x",
    { ...valid, cards: [] },
    { ...valid, cards: ["cpu", "cpu"] },
    { ...valid, cards: ["cpu", "gpu"] },
    { ...valid, cards: ["storage", "memory", "cpu", "battery", "storage"] },
    { ...valid, refresh: "fast" },
    { ...valid, compact: "yes" },
    { ...valid, quickActions: [1] },
    { ...valid, quickActions: undefined },
  ]) {
    assert.throws(() => parsePopoverLayout(bad));
  }
});

test("relaxed refresh samples slower than standard", () => {
  assert.deepEqual(refreshIntervals("standard"), { activityMs: 2000, metricsMs: 4000 });
  assert.deepEqual(refreshIntervals("relaxed"), { activityMs: 5000, metricsMs: 10000 });
});

test("cards follow the chosen order and the odd last one spans", () => {
  const built = ["S", "M", "C", "B"];
  assert.deepEqual(arrangeCards(built, ["battery", "storage", "cpu"]), [
    { card: "B", span: false },
    { card: "S", span: false },
    { card: "C", span: true },
  ]);
  assert.deepEqual(arrangeCards(built, ["memory"]), [{ card: "M", span: true }]);
  assert.deepEqual(arrangeCards(built, ["cpu", "memory"]).map((c) => c.span), [false, false]);
  assert.deepEqual(arrangeCards(built, ["storage", "memory", "cpu", "battery"]).map((c) => c.span), [false, false, false, false]);
});
