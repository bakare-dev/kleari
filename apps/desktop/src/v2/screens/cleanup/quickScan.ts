/** `#cleanup/quick`: the menu bar's Quick Scan, an explicit click that asks Cleanup to start a
 * Standard scan once. No other hash ever starts one. */
export function isQuickScanHash(hash: string): boolean {
  return hash.replace(/^#/, "") === "cleanup/quick";
}

/** Start only for that hash, and never while a scan is already running. */
export function shouldStartQuickScan(hash: string, phase: "idle" | "scanning" | "cancelled" | "done"): boolean {
  return isQuickScanHash(hash) && phase !== "scanning";
}
