/** Storage Watch thresholds (GB of free space), as Rust validates them:
 * 1 <= critical < attention <= 1000. */
export const STORAGE_MIN_GB = 1;
export const STORAGE_MAX_GB = 1000;
export const STORAGE_ATTENTION_DEFAULT_GB = 20;
export const STORAGE_CRITICAL_DEFAULT_GB = 10;

export function storageThresholdsValid(attentionGb: number, criticalGb: number): boolean {
  return (
    Number.isInteger(attentionGb) &&
    Number.isInteger(criticalGb) &&
    criticalGb >= STORAGE_MIN_GB &&
    criticalGb < attentionGb &&
    attentionGb <= STORAGE_MAX_GB
  );
}

/** What the Settings message says when the pair isn't valid; `null` when it is. */
export function storageThresholdProblem(attentionGb: number, criticalGb: number): string | null {
  if (storageThresholdsValid(attentionGb, criticalGb)) {
    return null;
  }
  return criticalGb >= attentionGb
    ? "Critical must be lower than Attention."
    : `Use whole numbers from ${STORAGE_MIN_GB} to ${STORAGE_MAX_GB} GB.`;
}
