import { moveItem } from "./reorder.ts";

/** Menu bar quick actions, as Rust validates them: ids from a fixed set, 1 to 6 entries,
 * no duplicates, order kept. */
export const QUICK_ACTION_IDS = [
  "largeFiles",
  "developer",
  "quarantine",
  "keyboardLock",
  "quickScan",
  "cleanup",
  "storage",
  "dashboard",
] as const;
export type QuickActionId = (typeof QUICK_ACTION_IDS)[number];

export const QUICK_ACTIONS_MIN = 1;
export const QUICK_ACTIONS_MAX = 6;
export const QUICK_ACTIONS_DEFAULT: readonly QuickActionId[] = ["largeFiles", "developer", "quarantine", "keyboardLock"];

export function isQuickActionId(value: unknown): value is QuickActionId {
  return QUICK_ACTION_IDS.some((id) => id === value);
}

export function quickActionsValid(value: readonly unknown[]): value is QuickActionId[] {
  return (
    value.length >= QUICK_ACTIONS_MIN &&
    value.length <= QUICK_ACTIONS_MAX &&
    value.every(isQuickActionId) &&
    new Set(value).size === value.length
  );
}

export interface QuickActionToggle {
  /** The list to save; the same list when the change isn't allowed. */
  actions: readonly QuickActionId[];
  /** What to tell the user when the change isn't allowed; `null` when it was. */
  hint: string | null;
}

/** Checking adds to the end; unchecking removes. The last one stays, and a 7th isn't added. */
export function toggleQuickAction(current: readonly QuickActionId[], id: QuickActionId): QuickActionToggle {
  if (current.includes(id)) {
    if (current.length <= QUICK_ACTIONS_MIN) {
      return { actions: current, hint: "Keep at least one" };
    }
    return { actions: current.filter((entry) => entry !== id), hint: null };
  }
  if (current.length >= QUICK_ACTIONS_MAX) {
    return { actions: current, hint: `Up to ${QUICK_ACTIONS_MAX}` };
  }
  return { actions: [...current, id], hint: null };
}

/** The list as a copy when it is a valid saved list; `null` otherwise. */
export function readQuickActions(value: unknown): QuickActionId[] | null {
  return Array.isArray(value) && quickActionsValid(value) ? [...value] : null;
}

export function moveQuickAction(current: readonly QuickActionId[], id: QuickActionId, by: -1 | 1): QuickActionId[] {
  return moveItem(current, id, by);
}
