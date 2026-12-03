// Wording for how long a storage analysis took and what it left out. Pure, so it is tested
// without the screen.

import type { AnalysisCoverage } from "../../contracts/storageAnalysis";

function count(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

export function formatElapsed(ms: number): string {
  const seconds = Math.max(1, Math.round(ms / 1000));
  if (seconds < 60) {
    return `${seconds} s`;
  }
  const rest = seconds % 60;
  return rest === 0 ? `${Math.floor(seconds / 60)} min` : `${Math.floor(seconds / 60)} min ${rest} s`;
}

/**
 * Time since the analysis started, as of its latest progress event. Worked out from the
 * event's own time each time one arrives, so nothing ticks in the background.
 */
export function elapsedSoFar(startedAtMs: number | null, updatedAtMs: number | null): string | null {
  return startedAtMs === null || updatedAtMs === null ? null : formatElapsed(updatedAtMs - startedAtMs);
}

/** Symbolic links and other drives the walk left alone on purpose. */
export function skippedNote(coverage: AnalysisCoverage): string | null {
  const parts: string[] = [];
  if (coverage.symlinksSkipped > 0) {
    parts.push(count(coverage.symlinksSkipped, "symbolic link", "symbolic links"));
  }
  if (coverage.otherVolumesSkipped > 0) {
    parts.push(count(coverage.otherVolumesSkipped, "other drive", "other drives"));
  }
  return parts.length === 0 ? null : `Skipped ${parts.join(" and ")}.`;
}

/** What the analysis left out, or `null` when it counted everything it set out to. */
export function coverageNote(coverage: AnalysisCoverage): string | null {
  const skipped = skippedNote(coverage);
  const notCounted = coverage.unreadable + coverage.tooDeep + coverage.hardLinksSkipped;
  const unread = notCounted === 0 ? null : `${count(notCounted, "item", "items")} couldn’t be read or counted, so sizes marked “at least” are minimums.`;
  const parts = [skipped, unread].filter((part): part is string => part !== null);
  return parts.length === 0 ? null : parts.join(" ");
}
