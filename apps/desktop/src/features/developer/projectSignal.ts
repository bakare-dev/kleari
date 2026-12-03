// How long a project has had no commits. Information only: it is never used to preselect or
// suggest anything, and it says nothing about whether the project is still used.

export type ProjectSignal = "active" | "quiet" | "longQuiet" | "unknown";

const DAY_MS = 86_400_000;
const QUIET_DAYS = 90;
const LONG_QUIET_DAYS = 365;
const DAYS_PER_MONTH = 30.44;

function quietDays(lastCommitMs: number, nowMs: number): number {
  // A commit dated in the future (a clock mismatch) counts as today.
  return Math.max(0, nowMs - lastCommitMs) / DAY_MS;
}

export function projectSignal(lastCommitMs: number | null, nowMs: number): ProjectSignal {
  if (lastCommitMs === null) {
    return "unknown";
  }
  const days = quietDays(lastCommitMs, nowMs);
  if (days < QUIET_DAYS) {
    return "active";
  }
  return days <= LONG_QUIET_DAYS ? "quiet" : "longQuiet";
}

/** Whole months since the last commit, counted the same way as the row's "last commit" age. */
/** The pill text for a quiet project, or `undefined` when there is nothing to say. */
export function quietNote(lastCommitMs: number | null, nowMs: number): string | undefined {
  const signal = projectSignal(lastCommitMs, nowMs);
  if (lastCommitMs === null || (signal !== "quiet" && signal !== "longQuiet")) {
    return undefined;
  }
  const months = quietMonths(lastCommitMs, nowMs);
  return `No commits for ${months} ${months === 1 ? "month" : "months"}`;
}

export function quietMonths(lastCommitMs: number, nowMs: number): number {
  return Math.floor(quietDays(lastCommitMs, nowMs) / DAYS_PER_MONTH);
}
