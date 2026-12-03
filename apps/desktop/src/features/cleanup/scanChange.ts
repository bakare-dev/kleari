import { formatGb, plural } from "../../v2/ui/format.ts";

export type ScanChangeMode = "standard" | "deep" | "dev";

export interface ScanSnapshot {
  atMs: number;
  items: number;
  bytes: number;
}

/** The latest finished scan and the one before it of the same kind (see `get_scan_change`). */
export interface ScanChange {
  mode: ScanChangeMode | null;
  current: ScanSnapshot | null;
  previous: ScanSnapshot | null;
}

export interface ScanChangeText {
  headline: string;
  /** Always said with the headline: these are estimates, not space freed. */
  note: string;
}

const modeNames: Record<ScanChangeMode, string> = { standard: "Standard", deep: "Deep", dev: "Developer" };

export const scanChangeNote = "Findings are estimates and depend on your exclusions and settings. This compares what was found, not space freed.";

const DAY_MS = 86_400_000;

/** "today", "yesterday", "3 days ago", then a date; a clock set back reads "today". */
export function relativeDate(thenMs: number, nowMs: number): string {
  const days = Math.floor(Math.max(0, nowMs - thenMs) / DAY_MS);
  if (days < 1) {
    return "today";
  }
  if (days === 1) {
    return "yesterday";
  }
  if (days < 14) {
    return `${days} days ago`;
  }
  return `on ${new Date(thenMs).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}`;
}

function signed(value: number, text: string): string {
  return `${value > 0 ? "+" : value < 0 ? "-" : ""}${text}`;
}

/** What to say under the scan, or `null` when there is no finished scan to speak of. */
export function scanChangeText(change: ScanChange, nowMs: number): ScanChangeText | null {
  if (change.mode === null || change.current === null) {
    return null;
  }
  if (change.previous === null) {
    return { headline: "First scan of this kind - nothing to compare with yet", note: scanChangeNote };
  }
  const bytes = change.current.bytes - change.previous.bytes;
  const items = change.current.items - change.previous.items;
  if (bytes === 0 && items === 0) {
    return { headline: "No change in what was found", note: scanChangeNote };
  }
  const size = signed(bytes, formatGb(Math.abs(bytes) / 1e9));
  const count = signed(items, plural(Math.abs(items), "item"));
  const when = relativeDate(change.previous.atMs, nowMs);
  return { headline: `Since the previous ${modeNames[change.mode]} scan (${when}): ${size}, ${count}`, note: scanChangeNote };
}
