// Tests for the menu-bar popover's status and insight text (src/features/menubar/popoverStatus.ts),
// run by Node with its TypeScript type stripping: `pnpm test:ui`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { batteryCard, insightAction, insightEvidence, overallStatus } from "../src/features/menubar/popoverStatus.ts";

const GB = 1_000_000_000;
const issue = (kind, patch = {}) => ({ kind, severity: "warning", subject: null, value: null, total: null, threshold: null, ...patch });
const loaded = { activityReady: true, issuesReady: true, pressure: "normal", issues: [] };
const status = (patch) => overallStatus({ ...loaded, ...patch }).kind;

test("good only when everything is loaded and nothing is wrong", () => {
  assert.equal(status({}), "good");
  assert.equal(status({ pressure: null }), "good");
});

test("while loading or failed it is checking, never good", () => {
  assert.equal(status({ activityReady: false }), "checking");
  assert.equal(status({ issuesReady: false }), "checking");
  assert.equal(status({ activityReady: false, issuesReady: false }), "checking");
});

test("readings still on screen from the last opening are not judged", () => {
  const old = { pressure: "critical", issues: [issue("criticalDiskSpace")] };
  assert.equal(status({ ...old, activityIsOld: true, issuesIsOld: true }), "checking");
  // Whichever has been read again counts at once.
  assert.equal(status({ ...old, issuesIsOld: true }), "critical");
  assert.equal(status({ ...old, issues: [issue("lowDiskSpace")], activityIsOld: true }), "attention");
  assert.equal(status({ activityIsOld: true }), "checking");
});

test("an info-only issue does not stop it being good", () => {
  assert.equal(status({ issues: [issue("cleanupDue", { severity: "info" })] }), "good");
});

test("any other warning is attention, never good", () => {
  for (const kind of ["lowDiskSpace", "heavyMemory", "busyCpu", "batteryLow", "batteryHot"]) {
    assert.equal(status({ issues: [issue(kind)] }), "attention", kind);
  }
  assert.equal(status({ pressure: "warning" }), "attention");
});

test("a known warning shows even while the rest is still loading", () => {
  assert.equal(status({ activityReady: false, issues: [issue("lowDiskSpace")] }), "attention");
  assert.equal(status({ issuesReady: false, pressure: "critical" }), "critical");
});

test("critical kinds and critical memory pressure are critical, above attention", () => {
  for (const kind of ["criticalDiskSpace", "criticalMemory", "batteryCritical"]) {
    assert.equal(status({ issues: [issue("lowDiskSpace"), issue(kind)] }), "critical", kind);
  }
  assert.equal(status({ pressure: "critical" }), "critical");
});

test("disk evidence quotes the user's own threshold", () => {
  assert.equal(
    insightEvidence(issue("lowDiskSpace", { value: 8.2 * GB, total: 500 * GB, threshold: 20 * GB })),
    "8.2 GB free; your attention level is 20 GB",
  );
  assert.equal(
    insightEvidence(issue("criticalDiskSpace", { value: 4 * GB, total: 500 * GB, threshold: 10 * GB })),
    "4 GB free; your critical level is 10 GB",
  );
});

test("disk evidence falls back to the total when there is no threshold", () => {
  assert.equal(insightEvidence(issue("lowDiskSpace", { value: 8 * GB, total: 500 * GB })), "8 GB free of 500 GB");
});

test("every insight has evidence and a next action", () => {
  for (const kind of ["heavyMemory", "criticalMemory", "busyCpu", "batteryLow", "batteryDrain", "cleanupDue", "fullTrash"]) {
    assert.ok(insightEvidence(issue(kind, { value: 3, total: 2 })).length > 0, kind);
    assert.ok(insightAction(kind).length > 0, kind);
  }
});

test("the battery card hides its detail when there is no battery", () => {
  const card = batteryCard({ status: "unavailable", reason: "notPresent" });
  assert.deepEqual(card, { value: "No battery", lines: [], percent: null });
});

test("the battery card shows charge, state and time only when macOS gives an estimate", () => {
  const discharging = { chargePercent: 81.4, powerSource: "battery", state: "discharging", minutesRemaining: 135 };
  assert.deepEqual(batteryCard({ status: "available", value: discharging }), { value: "81%", lines: ["On battery", "Power source: Battery", "About 2 h 15 min left (estimate)"], percent: 81 });
  const calculating = { ...discharging, minutesRemaining: null };
  assert.deepEqual(batteryCard({ status: "available", value: calculating }).lines, ["On battery", "Power source: Battery"]);
  const charging = { chargePercent: 40, powerSource: "ac", state: "charging", minutesRemaining: 45 };
  assert.deepEqual(batteryCard({ status: "available", value: charging }).lines, ["Charging", "Power source: AC adapter", "About 45 min until full (estimate)"]);
});

test("a battery that is not read yet says so, not that there is none", () => {
  assert.equal(batteryCard({ status: "unavailable", reason: "warmingUp" }).value, "Measuring…");
  assert.equal(batteryCard(null).value, "Measuring…");
});

test("the battery card adds macOS's condition and cycle count only when reported", () => {
  const reading = { status: "available", value: { chargePercent: 70, powerSource: "ac", state: "charged", minutesRemaining: null } };
  const health = (patch) => ({ status: "available", value: { cycleCount: 312, designCycleCount: 1000, maximumCapacityPercent: 40, serviceRecommended: false, ...patch } });
  assert.deepEqual(batteryCard(reading, health({})).lines.slice(2), ["Condition: Normal · 312 cycles"]);
  assert.deepEqual(batteryCard(reading, health({ serviceRecommended: true, cycleCount: 1 })).lines.slice(2), ["Condition: Service recommended · 1 cycle"]);
  assert.deepEqual(batteryCard(reading, health({ cycleCount: null })).lines.slice(2), ["Condition: Normal"]);
  assert.equal(batteryCard(reading, { status: "unavailable", reason: "notPresent" }).lines.length, 2);
  assert.equal(batteryCard(reading, null).lines.length, 2);
  assert.deepEqual(batteryCard({ status: "unavailable", reason: "notPresent" }, health({})), { value: "No battery", lines: [], percent: null });
});
