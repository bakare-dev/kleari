// The popover's Quick Actions: the ids the Rust side stores (`get_popover_layout`) mapped to
// what each shows and does. Pure and dependency-light (types only) so Node can test it:
// scripts/popover-quick-actions.test.mjs. None of these deletes or changes anything.

import { ContractError } from "../../contracts/systemMetrics.ts";
import type { MenuBarDestination } from "../../lib/menubarIpc";
import type { Tone } from "../../v2/ui/components";
import type { IconName } from "../../v2/ui/icons";

export const quickActionIds = ["largeFiles", "developer", "quarantine", "keyboardLock", "quickScan", "cleanup", "storage", "dashboard"] as const;
export type QuickActionId = (typeof quickActionIds)[number];

export interface QuickAction {
  id: QuickActionId;
  label: string;
  /** A few words under the label. */
  sub: string;
  icon: IconName;
  tone: Tone;
  /** Open `route` in Kleari, or run the keyboard lock. */
  does: { kind: "open"; route: MenuBarDestination } | { kind: "lock" };
  /** Longer hover text. */
  title: string;
}

const registry: Record<QuickActionId, QuickAction> = {
  largeFiles: { id: "largeFiles", label: "Large Files", sub: "Find big files", icon: "file", tone: "violet", does: { kind: "open", route: "largeFiles" }, title: "Opens Large Files" },
  developer: { id: "developer", label: "Developer Cleanup", sub: "Dev caches", icon: "code", tone: "indigo", does: { kind: "open", route: "developer" }, title: "Opens Developer Cleanup" },
  quarantine: { id: "quarantine", label: "Recovery", sub: "Restore items", icon: "quarantine", tone: "orange", does: { kind: "open", route: "quarantine" }, title: "Opens Quarantine, where items Kleari set aside can be restored" },
  keyboardLock: { id: "keyboardLock", label: "Keyboard Lock", sub: "For cleaning", icon: "key", tone: "blue", does: { kind: "lock" }, title: "Locks every key for a minute. Click to unlock." },
  quickScan: { id: "quickScan", label: "Quick Scan", sub: "Read-only scan", icon: "search", tone: "teal", does: { kind: "open", route: "quickScan" }, title: "Opens Cleanup and starts a Quick Scan. Scans only read." },
  cleanup: { id: "cleanup", label: "Cleanup", sub: "Review findings", icon: "trashLines", tone: "green", does: { kind: "open", route: "cleanup" }, title: "Opens Cleanup" },
  storage: { id: "storage", label: "Storage", sub: "Disk overview", icon: "disk", tone: "blue", does: { kind: "open", route: "storage" }, title: "Opens Storage" },
  dashboard: { id: "dashboard", label: "Dashboard", sub: "Open Kleari", icon: "dashboard", tone: "indigo", does: { kind: "open", route: "dashboard" }, title: "Opens the Kleari Dashboard" },
};

/** What the popover shows until the list is read, or when it can't be. */
export const DEFAULT_QUICK_ACTIONS: readonly QuickActionId[] = ["largeFiles", "developer", "quarantine", "keyboardLock"];

/** The most the grid shows. */
export const MAX_QUICK_ACTIONS = 6;

const isKnown = (id: string): id is QuickActionId => (quickActionIds as readonly string[]).includes(id);

/** Validates the `get_popover_layout` response: a short list of strings. Unknown ids are kept for `resolveQuickActions` to ignore. */
export function parseQuickActions(payload: unknown): string[] {
  if (!Array.isArray(payload) || payload.length > 64) {
    throw new ContractError("$");
  }
  return payload.map((entry, index) => {
    if (typeof entry !== "string" || entry.length > 64) {
      throw new ContractError(`[${index}]`);
    }
    return entry;
  });
}

/**
 * The actions to show, in the order given: unknown ids and repeats are ignored and at most six
 * are kept. When none is left, the defaults show, so the grid is never empty.
 */
export function resolveQuickActions(ids: readonly string[] | null): QuickAction[] {
  const seen = new Set<QuickActionId>();
  for (const id of ids ?? []) {
    if (isKnown(id) && seen.size < MAX_QUICK_ACTIONS) {
      seen.add(id);
    }
  }
  const chosen = seen.size > 0 ? [...seen] : DEFAULT_QUICK_ACTIONS;
  return chosen.map((id) => registry[id]);
}
