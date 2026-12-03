// Tests for the Storage Watch threshold rules (src/features/settings/storageWatch.ts).
import assert from "node:assert/strict";
import { test } from "node:test";
import { storageThresholdProblem, storageThresholdsValid } from "../src/features/settings/storageWatch.ts";

test("the defaults are valid", () => {
  assert.equal(storageThresholdsValid(20, 10), true);
  assert.equal(storageThresholdProblem(20, 10), null);
});

test("critical must stay below attention", () => {
  assert.equal(storageThresholdsValid(10, 10), false);
  assert.equal(storageThresholdsValid(10, 20), false);
  assert.match(storageThresholdProblem(10, 10), /lower than Attention/);
});

test("the bounds are 1 to 1000 whole GB", () => {
  assert.equal(storageThresholdsValid(2, 1), true);
  assert.equal(storageThresholdsValid(1000, 999), true);
  assert.equal(storageThresholdsValid(1001, 10), false);
  assert.equal(storageThresholdsValid(20, 0), false);
  assert.equal(storageThresholdsValid(20.5, 10), false);
  assert.match(storageThresholdProblem(1001, 10), /1 to 1000/);
});
