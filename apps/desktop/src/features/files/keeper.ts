// Which member of a group of copies or look-alikes is kept. The first as found (the oldest
// copy, the largest image) unless you chose another in a group of similar images. Rust still
// holds one back if every member of a group is ever sent.

import type { FileGroup, FileItem } from "../../contracts/files";

type Item = Pick<FileItem, "id" | "bytes" | "selectable">;
interface Group<T extends Item> {
  id: string;
  kind: FileGroup["kind"];
  reclaimable: number;
  items: readonly T[];
}

/** The keeper you chose, by group ID. */
export type Keepers = ReadonlyMap<string, string>;

/** The item a group keeps, whatever order it is shown in; none for other kinds of group. */
function keptItem<T extends Item>(group: Group<T>, keepers: Keepers): T | undefined {
  if (group.kind !== "copies" && group.kind !== "similar") {
    return undefined;
  }
  const chosen = group.kind === "similar" ? group.items.find((item) => item.id === keepers.get(group.id)) : undefined;
  return chosen ?? group.items[0];
}

export function isKept<T extends Item>(group: Group<T>, item: Item, keepers: Keepers): boolean {
  return keptItem(group, keepers)?.id === item.id;
}

export function isChoosable<T extends Item>(group: Group<T>, item: Item, keepers: Keepers): boolean {
  return item.selectable && !isKept(group, item, keepers);
}

/** Keeps `itemId` in a group of similar images instead, and takes it out of what was picked. */
export function chooseKeeper<T extends Item>(
  keepers: Keepers,
  selection: ReadonlySet<string>,
  group: Group<T>,
  itemId: string,
): { keepers: Keepers; selection: ReadonlySet<string> } {
  if (group.kind !== "similar" || !group.items.some((item) => item.id === itemId)) {
    return { keepers, selection };
  }
  const picked = new Set(selection);
  picked.delete(itemId);
  return { keepers: new Map(keepers).set(group.id, itemId), selection: picked };
}

/** Every shown item that can be chosen: all but the one each group keeps. */
export function allButKept<T extends Item>(shown: readonly { group: Group<T>; items: readonly T[] }[], keepers: Keepers): string[] {
  return shown.flatMap(({ group, items }) => items.filter((item) => isChoosable(group, item, keepers)).map((item) => item.id));
}

/** What removing all but the kept one would free (Rust's figure assumes the first is kept). */
export function gainOf<T extends Item>(group: Group<T>, keepers: Keepers): number {
  const first = group.items[0];
  const kept = keptItem(group, keepers);
  return first && kept ? Math.max(0, group.reclaimable + first.bytes - kept.bytes) : group.reclaimable;
}
