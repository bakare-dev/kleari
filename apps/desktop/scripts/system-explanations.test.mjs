// Tests for the System page's plain explanations (src/features/system/explanations.ts), run by
// Node with its TypeScript type stripping: `pnpm test:ui`.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { URL } from "node:url";
import { memoryPressureExplanation, thermalStateExplanation } from "../src/features/system/explanations.ts";

const contract = readFileSync(new URL("../src/contracts/systemPage.ts", import.meta.url), "utf8");

/** The values of a string union as the contract declares it, so a new one can't go unexplained. */
function unionValues(name) {
  const declaration = contract.match(new RegExp(`export type ${name} = ([^;]+);`));
  assert.ok(declaration, `${name} is declared in the contract`);
  return [...declaration[1].matchAll(/"([^"]+)"/g)].map((match) => match[1]);
}

test("every memory pressure value in the contract is explained by name", () => {
  const names = { normal: "Normal", warning: "Warning", critical: "Critical" };
  const values = unionValues("MemoryPressure");
  assert.deepEqual(values, Object.keys(names));
  for (const value of values) {
    const text = memoryPressureExplanation(value);
    assert.ok(text.startsWith(names[value]), `${value}: ${text}`);
    assert.ok(text.length > names[value].length + 20);
  }
});

test("every thermal state value in the contract is explained by name", () => {
  const names = { nominal: "Nominal", fair: "Fair", serious: "Serious", critical: "Critical" };
  const values = unionValues("ThermalState");
  assert.deepEqual(values, Object.keys(names));
  for (const value of values) {
    const text = thermalStateExplanation(value);
    assert.ok(text.startsWith(`macOS thermal state. ${names[value]}`), `${value}: ${text}`);
    assert.ok(text.length > names[value].length + 40);
  }
});

test("nothing is explained without a reading", () => {
  for (const missing of [null, undefined]) {
    assert.equal(memoryPressureExplanation(missing), undefined);
    assert.equal(thermalStateExplanation(missing), undefined);
  }
});

test("raised states say what a person can do", () => {
  assert.match(memoryPressureExplanation("warning"), /clos/i);
  assert.match(memoryPressureExplanation("critical"), /quit/i);
  assert.match(thermalStateExplanation("serious"), /pause/i);
  assert.match(thermalStateExplanation("critical"), /stop/i);
});

test("no explanation implies Kleari acts on its own", () => {
  const all = [
    ...unionValues("MemoryPressure").map(memoryPressureExplanation),
    ...unionValues("ThermalState").map(thermalStateExplanation),
  ];
  for (const text of all) {
    assert.doesNotMatch(text, /Kleari (will|closes|quits|stops|frees)|automatically/i);
  }
});
