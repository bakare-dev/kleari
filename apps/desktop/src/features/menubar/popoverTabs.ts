// The popover's tabs: their ids, keyboard movement, the Activity badge and when a tab has
// nothing to show. Pure and dependency-free so Node can test it: scripts/popover-tabs.test.mjs.

export const popoverTabs = [
  { id: "overview", label: "Overview" },
  { id: "activity", label: "Activity" },
  { id: "actions", label: "Actions" },
] as const;
export type PopoverTabId = (typeof popoverTabs)[number]["id"];

/** The insights that are warnings, for the Activity tab's badge. */
export function warningCount(insights: readonly { warning: boolean }[]): number {
  return insights.filter((insight) => insight.warning).length;
}

/** A tab's name for assistive technology, with its badge's count. */
export function tabAccessibleName(label: string, warnings: number): string {
  return warnings === 0 ? label : `${label}, ${warnings} ${warnings === 1 ? "warning" : "warnings"}`;
}

/** The tab a key moves to from `current`, or `null` for a key tabs don't handle. */
export function tabForKey(current: PopoverTabId, key: string): PopoverTabId | null {
  const ids = popoverTabs.map((tab) => tab.id);
  const at = ids.indexOf(current);
  const next =
    key === "ArrowRight" ? (at + 1) % ids.length : key === "ArrowLeft" ? (at + ids.length - 1) % ids.length : key === "Home" ? 0 : key === "End" ? ids.length - 1 : null;
  return next === null ? null : (ids[next] ?? null);
}

/** Why Activity is empty: compact hides Resource Hogs, so only insights could fill it. */
export function activityEmptyNote(compact: boolean, insightCount: number): string | null {
  return compact && insightCount === 0 ? "Compact menu bar hides Resource Hogs, and there are no insights right now." : null;
}
