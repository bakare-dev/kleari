// Squarified treemap layout (Bruls, Huizing and van Wijk). Pure: the same input always gives
// the same rectangles, in a box of the given size, so the screen can draw them as plain boxes.

export interface TreemapItem {
  /** Stays with the rectangle so the caller can find what it stands for. */
  id: number;
  bytes: number;
}

export interface TreemapRect {
  /** The item this rectangle stands for; `null` for the one that gathers the small items. */
  id: number | null;
  bytes: number;
  /** Ids of the items inside: one for an item, several for the gathered small ones. */
  members: readonly number[];
  x: number;
  y: number;
  width: number;
  height: number;
}

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Smallest share of the total an item keeps its own rectangle at; smaller ones are gathered. */
export const MIN_SHARE = 0.02;

/** The worst width-to-height ratio in a row of `sum` area laid along a side of `side`. */
function worstRatio(sum: number, largest: number, smallest: number, side: number): number {
  const square = side * side;
  return Math.max((square * largest) / (sum * sum), (sum * sum) / (square * smallest));
}

/** Tiles `areas` (largest first, summing to width x height) into the box, with no gaps. */
function squarify(areas: readonly number[], width: number, height: number): Box[] {
  const boxes: Box[] = [];
  let x = 0;
  let y = 0;
  let w = width;
  let h = height;
  let start = 0;
  while (start < areas.length) {
    const side = Math.min(w, h);
    let end = start + 1;
    let sum = areas[start];
    let best = worstRatio(sum, areas[start], areas[start], side);
    while (end < areas.length) {
      const next = worstRatio(sum + areas[end], areas[start], areas[end], side);
      if (next > best) {
        break;
      }
      best = next;
      sum += areas[end];
      end += 1;
    }
    const lastRow = end === areas.length;
    if (w >= h) {
      // The row is a column on the left; the last item takes what is left of its height.
      const thickness = lastRow ? w : sum / h;
      let top = y;
      for (let index = start; index < end; index += 1) {
        const tall = index === end - 1 ? Math.max(y + h - top, 0) : areas[index] / thickness;
        boxes.push({ x, y: top, width: thickness, height: tall });
        top += tall;
      }
      x += thickness;
      w -= thickness;
    } else {
      // The row runs along the top; the last item takes what is left of its width.
      const thickness = lastRow ? h : sum / w;
      let left = x;
      for (let index = start; index < end; index += 1) {
        const wide = index === end - 1 ? Math.max(x + w - left, 0) : areas[index] / thickness;
        boxes.push({ x: left, y, width: wide, height: thickness });
        left += wide;
      }
      y += thickness;
      h -= thickness;
    }
    start = end;
  }
  return boxes;
}

/**
 * Lays items out by size, largest first, in a `width` x `height` box. Items without size are
 * dropped. Items under `minShare` of the total are gathered into one rectangle (`id: null`)
 * placed by its combined size, unless only one is that small or all of them are.
 */
export function layoutTreemap(items: readonly TreemapItem[], width: number, height: number, minShare: number = MIN_SHARE): TreemapRect[] {
  const sized = items
    .filter((item) => Number.isFinite(item.bytes) && item.bytes > 0)
    .map((item, order) => ({ ...item, order }))
    .sort((a, b) => b.bytes - a.bytes || a.order - b.order);
  const total = sized.reduce((sum, item) => sum + item.bytes, 0);
  if (sized.length === 0 || width <= 0 || height <= 0) {
    return [];
  }
  const small = sized.filter((item) => item.bytes / total < minShare);
  const gather = small.length > 1 && small.length < sized.length;
  const kept = gather ? sized.filter((item) => item.bytes / total >= minShare) : sized;
  const entries: { id: number | null; bytes: number; members: number[] }[] = kept.map((item) => ({ id: item.id, bytes: item.bytes, members: [item.id] }));
  if (gather) {
    const bytes = small.reduce((sum, item) => sum + item.bytes, 0);
    // The gathered rectangle is placed by size like any other.
    const at = entries.findIndex((entry) => entry.bytes < bytes);
    entries.splice(at === -1 ? entries.length : at, 0, { id: null, bytes, members: small.map((item) => item.id) });
  }
  const areas = entries.map((entry) => (entry.bytes / total) * width * height);
  return squarify(areas, width, height).map((box, index) => ({ ...entries[index], ...box }));
}
