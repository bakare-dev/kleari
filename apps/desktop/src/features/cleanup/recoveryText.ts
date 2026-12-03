// Wording for the Recovery Centre (Quarantine). Self-contained so Node can test it.

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

type Origin = "standard" | "deep" | "dev" | "sent";

const origins: Record<Origin, string> = {
  standard: "From a Standard scan",
  deep: "From a Deep scan",
  dev: "From a Developer scan",
  sent: "Sent from Storage/Files",
};

export function originLabel(origin: Origin): string {
  return origins[origin];
}

function unit(count: number, one: string): string {
  return `${count} ${one}${count === 1 ? "" : "s"} ago`;
}

function relative(ms: number, nowMs: number): string {
  const age = Math.max(0, nowMs - ms);
  if (age < MINUTE_MS) {
    return "just now";
  }
  if (age < HOUR_MS) {
    return unit(Math.floor(age / MINUTE_MS), "minute");
  }
  if (age < DAY_MS) {
    return unit(Math.floor(age / HOUR_MS), "hour");
  }
  return unit(Math.floor(age / DAY_MS), "day");
}

/** "Moved to quarantine 3 days ago (30 Nov 2026, 09:15)". */
export function movedText(createdMs: number, nowMs: number): string {
  const date = new Date(createdMs);
  const day = date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  const time = date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  return `Moved to quarantine ${relative(createdMs, nowMs)} (${day}, ${time})`;
}

/** The ADR sets no retention period and no size cap, so none is stated. */
export const RETENTION_TEXT = "Kleari never empties quarantine by itself. Items stay until you restore or delete them.";

export const CONFLICT_TEXT = "Something is already at the original place. Kleari never overwrites it, so this item stays in quarantine.";

/** `null` when the volume's free space couldn't be read. */
export function freeSpaceText(availableBytes: number | null): string | null {
  if (availableBytes === null) {
    return null;
  }
  return `Free space on this Mac: ${Math.round(availableBytes / 1e8) / 10} GB (not counting space macOS can free by itself)`;
}
