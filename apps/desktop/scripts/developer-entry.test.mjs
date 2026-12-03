import assert from "node:assert/strict";
import { test } from "node:test";
import { androidAvdWhenOffered, androidSdkWhenOffered, resolveRules, reviewIdsFor, savedDataWarning } from "../src/features/developer/entryRules.ts";

test("a selection with emulators warns before approval that their data is lost for good", () => {
  assert.match(savedDataWarning([{ tool: null }, { tool: "androidAvd" }]), /nothing recreates.*delete.*permanently.*gone for good/);
  assert.equal(savedDataWarning([{ tool: "androidSdk" }, { tool: null }]), null);
});

const sdk = { risk: "info", inspectOnly: true, after: "Size only.", whenOffered: androidSdkWhenOffered };

test("the Android SDK stays information only unless the backend offers it", () => {
  const rules = resolveRules(sdk, null);
  assert.deepEqual(rules, { risk: "info", inspectOnly: true, after: "Size only." });
  assert.deepEqual(reviewIdsFor(rules.inspectOnly, null), []);
});

test("an offered Android SDK is check first, never low risk, and says what removing it means", () => {
  const rules = resolveRules(sdk, "abc");
  assert.equal(rules.risk, "check");
  assert.equal(rules.inspectOnly, false);
  assert.equal(rules.after, "Kleari didn't find Android Studio; if you keep it somewhere unusual, leave this alone. Other tools such as Flutter, React Native, Gradle or IntelliJ IDEA may still use this SDK; removing it means downloading it again.");
  assert.deepEqual(reviewIdsFor(rules.inspectOnly, "abc"), ["abc"]);
});

test("offered emulators are check first and say their saved data goes", () => {
  const rules = resolveRules({ ...sdk, whenOffered: androidAvdWhenOffered }, "abc");
  assert.equal(rules.risk, "check");
  assert.equal(rules.inspectOnly, false);
  assert.match(rules.after, /everything saved in them .* nothing recreates them/);
});

test("a fixed information-only row stays so even with a review item", () => {
  const rules = resolveRules({ risk: "info", inspectOnly: true, after: "Size only." }, "abc");
  assert.deepEqual(reviewIdsFor(rules.inspectOnly, "abc"), []);
});

test("an information-only row never sends anything to the preview", () => {
  assert.deepEqual(reviewIdsFor(true, "abc"), []);
  assert.deepEqual(reviewIdsFor(true, null), []);
});

test("an ordinary row sends its review item when it has one", () => {
  assert.deepEqual(reviewIdsFor(false, "abc"), ["abc"]);
  assert.deepEqual(reviewIdsFor(false, null), []);
});
