// Tests for the popover's Smart Recommendations (src/features/menubar/popoverRecommendations.ts),
// run by Node with its TypeScript type stripping: `pnpm test:ui`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { coveredBy, recommendations } from "../src/features/menubar/popoverRecommendations.ts";

const GB = 1_000_000_000;
const issue = (kind, patch = {}) => ({ kind, severity: "warning", subject: null, value: null, total: null, threshold: null, ...patch });
const quiet = { issues: [], pressure: "normal", processes: null, readyToReview: 0 };
const make = (patch) => recommendations({ ...quiet, ...patch });

test("nothing is recommended when nothing is measured", () => {
  assert.deepEqual(make({}), []);
  assert.deepEqual(make({ pressure: null }), []);
});

test("memory pressure names the largest process only when the summary has one", () => {
  const processes = { topByCpu: [], topByMemory: [{ name: "Safari", memoryBytes: 3.1 * GB }] };
  const [named] = make({ pressure: "warning", processes });
  assert.equal(named.id, "memory");
  assert.equal(named.title, "Inspect applications using the most memory");
  assert.equal(named.evidence, "Memory pressure is Warning; Safari is using 3.1 GB");
  assert.equal(named.route, "processes");
  assert.equal(make({ pressure: "critical" })[0].evidence, "Memory pressure is Critical");
});

test("a process above 150% of a core is stated as measured, without calling it unusual", () => {
  const busy = (cpuPercent) => ({ topByCpu: [{ name: "node", cpuPercent }], topByMemory: [] });
  assert.equal(make({ processes: busy(150) }).length, 0);
  assert.equal(make({ processes: busy(null) }).length, 0);
  const [entry] = make({ processes: busy(231.4) });
  assert.equal(entry.evidence, "node is using 231% of a core right now");
  assert.doesNotMatch(JSON.stringify(entry), /unusual/i);
});

test("a low-storage issue is shown as an insight, so no recommendation repeats it", () => {
  assert.equal(coveredBy("lowDiskSpace"), null);
  const issues = [issue("lowDiskSpace", { value: 12 * GB, total: 500 * GB, threshold: 20 * GB })];
  assert.deepEqual(make({ issues }), []);
});

test("findings ready to review say ready to review, never safe to remove", () => {
  const [entry] = make({ readyToReview: 3 });
  assert.equal(entry.title, "Review cleanup");
  assert.equal(entry.evidence, "3 items ready to review");
  assert.equal(make({ readyToReview: 1 })[0].evidence, "1 item ready to review");
  assert.doesNotMatch(JSON.stringify(entry), /safe to (remove|delete)/i);
  assert.deepEqual(make({ readyToReview: 0 }), []);
});

test("a recommendation an issue already shows is not repeated", () => {
  const processes = { topByCpu: [{ name: "node", cpuPercent: 300 }], topByMemory: [] };
  const input = { pressure: "warning", processes, readyToReview: 2 };
  assert.deepEqual(make(input).map((entry) => entry.id), ["memory", "cpu", "review"]);
  assert.deepEqual(make({ ...input, issues: [issue("heavyMemory")] }).map((entry) => entry.id), ["cpu", "review"]);
  assert.deepEqual(make({ ...input, issues: [issue("criticalMemory"), issue("busyCpu")] }).map((entry) => entry.id), ["review"]);
});

test("at most three, highest severity first", () => {
  const processes = { topByCpu: [{ name: "node", cpuPercent: 300 }], topByMemory: [] };
  const result = make({ pressure: "critical", processes, readyToReview: 2 });
  assert.deepEqual(result.map((entry) => entry.id), ["memory", "cpu", "review"]);
  assert.deepEqual(result.map((entry) => entry.severity), [3, 2, 1]);
  assert.ok(result.length <= 3);
});
