// What an app keeps in your Library, grouped by kind, and the local age text for an app.
// No React and no network: `pnpm test:ui` tests it (scripts/leftover-groups.test.mjs).

import type { LeftoverKind } from "../../contracts/apps";

export type { LeftoverKind };

export interface Grouped {
  kind: LeftoverKind;
  bytes: number;
  lowerBound: boolean;
}

export interface LeftoverGroup<T extends Grouped> {
  kind: LeftoverKind;
  entries: T[];
  bytes: number;
  /** Some size in the group is a floor, not an exact figure. */
  lowerBound: boolean;
}

const order: readonly LeftoverKind[] = ["preferences", "caches", "supportData", "other"];

const headings: Record<LeftoverKind, string> = {
  preferences: "Preferences",
  caches: "Caches",
  supportData: "App data",
  other: "Other",
};

const notes: Record<LeftoverKind, string> = {
  preferences: "settings the app saved",
  caches: "temporary copies the app can rebuild",
  supportData: "things the app keeps for you, such as documents, accounts or history - check before removing",
  other: "other files the app keeps in your Library",
};

export const CAUTION = "Application data can include your own work. You review it before anything moves.";

export const UPDATE_NOTE = "Kleari does not check vendors for updates; open the app or its own updater to check.";

export const kindHeading = (kind: LeftoverKind): string => headings[kind];
export const kindNote = (kind: LeftoverKind): string => notes[kind];

/** The leftovers split by kind, in a fixed order, with their counts and sizes. Empty kinds are left out. */
export function groupLeftovers<T extends Grouped & { kind: LeftoverKind }>(entries: readonly T[]): LeftoverGroup<T>[] {
  return order.flatMap((kind) => {
    const own = entries.filter((entry) => entry.kind === kind);
    if (own.length === 0) {
      return [];
    }
    return [{ kind, entries: own, bytes: own.reduce((total, entry) => total + entry.bytes, 0), lowerBound: own.some((entry) => entry.lowerBound) }];
  });
}

const DAY = 86_400_000;

const count = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"} ago`;

/** How long ago, in plain words, from the clock's `now` (milliseconds). */
export function ageText(modifiedMs: number, now: number): string {
  const days = Math.floor(Math.max(0, now - modifiedMs) / DAY);
  if (days < 1) {
    return "today";
  }
  if (days === 1) {
    return "yesterday";
  }
  if (days < 60) {
    return count(days, "day");
  }
  if (days < 365) {
    return count(Math.floor(days / 30), "month");
  }
  return count(Math.floor(days / 365), "year");
}

/** "Version 1.2 · changed 3 months ago", from what the scan reported; null when it reported neither. */
export function installedText(version: string | null, modifiedMs: number | null, now: number): string | null {
  const age = modifiedMs === null ? null : `changed ${ageText(modifiedMs, now)}`;
  if (version !== null && age !== null) {
    return `Version ${version} · ${age}`;
  }
  if (version !== null) {
    return `Version ${version}`;
  }
  return age === null ? null : `${age.charAt(0).toUpperCase()}${age.slice(1)}`;
}
