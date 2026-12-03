// Tests for the Storage treemap layout (src/features/storage/treemap.ts), run by Node with its
// TypeScript type stripping: `pnpm test:ui`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { layoutTreemap } from "../src/features/storage/treemap.ts";

const EPS = 1e-6;
const W = 100;
const H = 60;
const items = (...sizes) => sizes.map((bytes, id) => ({ id, bytes }));
const area = (rect) => rect.width * rect.height;

function overlap(a, b) {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return w > EPS && h > EPS;
}

function assertTiles(rects) {
  for (const rect of rects) {
    assert.ok(rect.x >= -EPS && rect.y >= -EPS, "starts inside the box");
    assert.ok(rect.x + rect.width <= W + EPS && rect.y + rect.height <= H + EPS, "ends inside the box");
  }
  for (let i = 0; i < rects.length; i += 1) {
    for (let j = i + 1; j < rects.length; j += 1) {
      assert.ok(!overlap(rects[i], rects[j]), `rects ${i} and ${j} overlap`);
    }
  }
  assert.ok(Math.abs(rects.reduce((sum, rect) => sum + area(rect), 0) - W * H) < 1e-6, "covers the whole box");
}

test("areas are proportional to bytes", () => {
  const sizes = [500, 300, 120, 80];
  const rects = layoutTreemap(items(...sizes), W, H);
  const total = sizes.reduce((a, b) => a + b, 0);
  for (const rect of rects) {
    assert.ok(Math.abs(area(rect) - (rect.bytes / total) * W * H) < 1e-6);
  }
});

test("rects tile the box without overlap or overflow", () => {
  assertTiles(layoutTreemap(items(900, 700, 650, 400, 380, 200, 150, 90, 60, 40, 35, 30), W, H, 0));
  assertTiles(layoutTreemap(items(1, 1, 1, 1, 1, 1, 1), W, H));
  assertTiles(layoutTreemap(items(10, 1), W, H, 0));
});

test("a single item fills the box", () => {
  const [rect] = layoutTreemap(items(42), W, H);
  assert.deepEqual({ x: rect.x, y: rect.y, width: rect.width, height: rect.height }, { x: 0, y: 0, width: W, height: H });
  assert.equal(rect.id, 0);
});

test("empty input, zero sizes and a zero box give no rects", () => {
  assert.deepEqual(layoutTreemap([], W, H), []);
  assert.deepEqual(layoutTreemap(items(0, 0), W, H), []);
  assert.deepEqual(layoutTreemap(items(5), 0, H), []);
  assert.deepEqual(layoutTreemap(items(5), W, -1), []);
});

test("zero-sized items are dropped", () => {
  const rects = layoutTreemap(items(0, 50, 50), W, H);
  assert.deepEqual(rects.map((rect) => rect.id).sort(), [1, 2]);
  assertTiles(rects);
});

test("rects come largest first", () => {
  const rects = layoutTreemap(items(10, 400, 250, 120), W, H, 0);
  assert.deepEqual(rects.map((rect) => rect.id), [1, 2, 3, 0]);
});

test("ties keep the input order", () => {
  assert.deepEqual(layoutTreemap(items(10, 10, 10), W, H).map((rect) => rect.id), [0, 1, 2]);
});

test("small items are gathered into one rect that is not an item", () => {
  const rects = layoutTreemap(items(1000, 600, 5, 4, 3), W, H);
  const rest = rects.filter((rect) => rect.id === null);
  assert.equal(rest.length, 1);
  assert.deepEqual([...rest[0].members].sort(), [2, 3, 4]);
  assert.equal(rest[0].bytes, 12);
  assert.equal(rects.length, 3);
  assertTiles(rects);
});

test("a lone small item keeps its own rect, and so do all items when all are small", () => {
  assert.deepEqual(layoutTreemap(items(1000, 5), W, H).map((rect) => rect.id), [0, 1]);
  const many = layoutTreemap(items(...Array(60).fill(1)), W, H);
  assert.equal(many.length, 60);
  assert.ok(many.every((rect) => rect.id !== null));
});

test("the same input gives the same output", () => {
  const input = items(700, 300, 300, 120, 60, 8, 3);
  assert.deepEqual(layoutTreemap(input, W, H), layoutTreemap(input, W, H));
});

test("squarified rects stay reasonably square", () => {
  const rects = layoutTreemap(items(...Array(12).fill(100)), W, H, 0);
  for (const rect of rects) {
    assert.ok(Math.max(rect.width / rect.height, rect.height / rect.width) < 3);
  }
});
