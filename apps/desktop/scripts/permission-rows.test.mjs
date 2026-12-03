// Tests for the first-run checklist rows (src/features/setup/permissionRows.ts), run by Node
// with its TypeScript type stripping: `pnpm test:ui`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { permissionRows } from "../src/features/setup/permissionRows.ts";

const base = { fullDiskAccess: true, accessibility: "allowed", notifications: "allowed", loginItem: "enabled" };
const row = (patch, id) => permissionRows({ ...base, ...patch }).find((r) => r.id === id);

test("lists the four permissions, each with a reason and the features that need it", () => {
  const rows = permissionRows(base);
  assert.deepEqual(rows.map((r) => r.id), ["fullDiskAccess", "accessibility", "notifications", "loginItems"]);
  for (const r of rows) {
    assert.ok(r.why.length > 0 && r.features.length > 0);
  }
  assert.equal(row({}, "accessibility").features, "Mouse settings and Clean the keyboard only");
});

test("granted rows offer no action", () => {
  for (const r of permissionRows(base)) {
    assert.equal(r.state, "granted");
    assert.equal(r.action, null);
  }
});

test("Full Disk Access not granted opens its pane", () => {
  const r = row({ fullDiskAccess: false }, "fullDiskAccess");
  assert.equal(r.state, "notGranted");
  assert.deepEqual(r.action, { kind: "openPane", pane: "fullDiskAccess" });
});

test("Accessibility not allowed opens its pane; unsupported or unread is unavailable", () => {
  assert.deepEqual(row({ accessibility: "notAllowed" }, "accessibility").action, { kind: "openPane", pane: "accessibility" });
  for (const accessibility of ["unsupported", null]) {
    const r = row({ accessibility }, "accessibility");
    assert.equal(r.state, "unavailable");
    assert.equal(r.action, null);
  }
});

test("a login item enabled but blocked needs approval and opens Login Items", () => {
  const r = row({ loginItem: "requiresApproval" }, "loginItems");
  assert.equal(r.state, "needsApproval");
  assert.deepEqual(r.action, { kind: "openPane", pane: "loginItems" });
});

test("a login item that is simply off has no action; unsupported is unavailable", () => {
  assert.equal(row({ loginItem: "disabled" }, "loginItems").action, null);
  assert.equal(row({ loginItem: "unsupported" }, "loginItems").state, "unavailable");
});

test("notifications not asked offers the request; denied opens the pane; unavailable nothing", () => {
  const asked = row({ notifications: "notAsked" }, "notifications");
  assert.equal(asked.state, "notAsked");
  assert.deepEqual(asked.action, { kind: "request" });
  assert.deepEqual(row({ notifications: "denied" }, "notifications").action, { kind: "openPane", pane: "notifications" });
  const gone = row({ notifications: "unavailable" }, "notifications");
  assert.equal(gone.state, "unavailable");
  assert.equal(gone.action, null);
});
