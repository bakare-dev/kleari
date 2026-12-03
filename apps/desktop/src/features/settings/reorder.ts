/** The list with `item` moved one place (-1 up, 1 down); the same order at either end or
 * when the item isn't in it. Never changes the input. */
export function moveItem<T>(list: readonly T[], item: T, by: -1 | 1): T[] {
  const from = list.indexOf(item);
  const to = from + by;
  if (from < 0 || to < 0 || to >= list.length) {
    return [...list];
  }
  const next = [...list];
  next[from] = list[to];
  next[to] = list[from];
  return next;
}
