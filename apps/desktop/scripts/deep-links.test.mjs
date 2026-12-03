// Tests for the hash details the menu bar opens: Quick Scan and the System sections.
import assert from "node:assert/strict";
import { test } from "node:test";
import { isQuickScanHash, shouldStartQuickScan } from "../src/v2/screens/cleanup/quickScan.ts";
import { systemTargetFromDetail } from "../src/v2/screens/system/systemTarget.ts";

test("only #cleanup/quick asks for a quick scan", () => {
  assert.equal(isQuickScanHash("#cleanup/quick"), true);
  for (const hash of ["#cleanup", "#cleanup/", "#cleanup/quick/x", "#dashboard/quick", "#review", "", "#files/large"]) {
    assert.equal(isQuickScanHash(hash), false, hash);
  }
});

test("a quick scan never starts over a running scan", () => {
  assert.equal(shouldStartQuickScan("#cleanup/quick", "idle"), true);
  assert.equal(shouldStartQuickScan("#cleanup/quick", "scanning"), false);
  assert.equal(shouldStartQuickScan("#cleanup", "idle"), false);
});

test("system details name battery and network only", () => {
  assert.equal(systemTargetFromDetail("battery"), "battery");
  assert.equal(systemTargetFromDetail("network"), "network");
  assert.equal(systemTargetFromDetail("cpu"), null);
  assert.equal(systemTargetFromDetail(null), null);
});
