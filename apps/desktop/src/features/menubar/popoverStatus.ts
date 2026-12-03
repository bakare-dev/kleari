// The menu-bar popover's overall status and its insight and battery wording. Pure and
// dependency-light (types only) so Node can test it: scripts/popover-status.test.mjs.

import type { Issue, IssueKind } from "../../contracts/issues";
import type { BatteryReading, Reading } from "../../contracts/systemMetrics";
import type { BatteryHealth, MemoryPressure } from "../../contracts/systemPage";

export type StatusKind = "checking" | "good" | "attention" | "critical";

export interface OverallStatus {
  kind: StatusKind;
  label: string;
}

const CRITICAL_KINDS: readonly IssueKind[] = ["criticalDiskSpace", "criticalMemory", "batteryCritical"];

const labels: Record<StatusKind, string> = { checking: "Checking…", good: "Good", attention: "Attention", critical: "Critical" };

/**
 * Good, Attention or Critical from measurable conditions only: warning issues and macOS
 * memory pressure. Conditions already known always show; "Good" needs both the live readings
 * and the issues to have loaded, so a slow or failed read is "Checking…", never green.
 */
export function overallStatus(input: {
  activityReady: boolean;
  issuesReady: boolean;
  pressure: MemoryPressure | null;
  issues: readonly Issue[];
  /** Still the last opening's reading, shown while the new one is on its way: not judged. */
  activityIsOld?: boolean;
  issuesIsOld?: boolean;
}): OverallStatus {
  const pressure = input.activityIsOld ? null : input.pressure;
  const warnings = (input.issuesIsOld ? [] : input.issues).filter((issue) => issue.severity === "warning");
  const kind: StatusKind =
    pressure === "critical" || warnings.some((issue) => CRITICAL_KINDS.includes(issue.kind))
      ? "critical"
      : pressure === "warning" || warnings.length > 0
        ? "attention"
        : input.activityReady && input.issuesReady && !input.activityIsOld && !input.issuesIsOld
          ? "good"
          : "checking";
  return { kind, label: labels[kind] };
}

const GB = 1_000_000_000;

/** Decimal gigabytes without a needless ".0": "8.2 GB", "20 GB". */
export function gb(bytes: number | null): string {
  const figure = (bytes ?? 0) / GB;
  return `${figure >= 100 ? Math.round(figure) : Number(figure.toFixed(1))} GB`;
}

/** The condition behind an insight, in the user's own numbers where Kleari has them. */
export function insightEvidence(issue: Issue): string {
  const value = issue.value ?? 0;
  switch (issue.kind) {
    case "lowDiskSpace":
      return diskEvidence(issue, "attention");
    case "criticalDiskSpace":
      return diskEvidence(issue, "critical");
    case "lowDriveSpace":
      return `${gb(issue.value)} free of ${gb(issue.total)}${issue.subject ? ` on ${issue.subject}` : ""}`;
    case "heavyMemory":
      return "macOS reports elevated memory pressure";
    case "criticalMemory":
      return "macOS reports critical memory pressure";
    case "busyCpu":
      return `About ${value}% of the processor for 15 minutes`;
    case "batteryDrain":
      return `About ${issue.total ?? 0} W drawn on battery`;
    case "batteryLow":
    case "batteryCritical":
      return `${value}% charge left`;
    case "batteryService":
      return "macOS reports the battery needs service";
    case "batteryCycles":
      return `${value} of ${issue.total ?? 0} design cycles`;
    case "batteryHot":
      return `Battery at ${value} °C`;
    case "lowDeviceBattery":
      return `${value}% left${issue.subject ? ` on ${issue.subject}` : ""}`;
    case "fullTrash":
      return `${gb(issue.value)} in the Trash`;
    case "unusedApps":
      return `${value} not opened in 6 months`;
    case "manyLoginItems":
      return `${value} login items and agents`;
    case "cleanupDue":
      return `No Cleanup scan in ${value} ${value === 1 ? "day" : "days"}`;
  }
}

function diskEvidence(issue: Issue, level: "attention" | "critical"): string {
  return issue.threshold === null
    ? `${gb(issue.value)} free of ${gb(issue.total)}`
    : `${gb(issue.value)} free; your ${level} level is ${gb(issue.threshold)}`;
}

/** A plain-language reason the insight matters. */
export function insightExplanation(kind: IssueKind): string {
  switch (kind) {
    case "lowDiskSpace":
    case "criticalDiskSpace":
    case "lowDriveSpace":
      return "Low free space can slow your Mac and stop updates installing.";
    case "heavyMemory":
    case "criticalMemory":
      return "Apps may slow down while macOS squeezes memory.";
    case "busyCpu":
      return "Something has kept the processor busy, which drains battery and warms your Mac.";
    case "batteryDrain":
      return "Your Mac is using power faster than usual.";
    case "batteryLow":
    case "batteryCritical":
      return "Plug in before your Mac sleeps or shuts down.";
    case "batteryService":
    case "batteryCycles":
      return "The battery is wearing out.";
    case "batteryHot":
      return "Let your Mac cool down to protect the battery.";
    case "lowDeviceBattery":
      return "A connected device is running low.";
    case "fullTrash":
      return "Emptying the Trash frees space, but only when you choose.";
    case "unusedApps":
      return "Apps you no longer use take space.";
    case "manyLoginItems":
      return "Apps that start at login can slow start-up.";
    case "cleanupDue":
      return "A new scan finds what has built up. Scans only read.";
  }
}

/** The next-action link's label; it opens the matching screen in Kleari. */
export function insightAction(kind: IssueKind): string {
  switch (kind) {
    case "lowDiskSpace":
    case "criticalDiskSpace":
    case "lowDriveSpace":
      return "See what takes space";
    case "heavyMemory":
    case "criticalMemory":
      return "Open Processes";
    case "busyCpu":
    case "batteryDrain":
      return "See what is busy";
    case "batteryLow":
    case "batteryCritical":
    case "batteryService":
    case "batteryCycles":
    case "batteryHot":
    case "lowDeviceBattery":
      return "Open Battery";
    case "fullTrash":
      return "Open Maintenance";
    case "unusedApps":
      return "Open Apps";
    case "manyLoginItems":
      return "Review login items";
    case "cleanupDue":
      return "Open Cleanup";
  }
}

export interface BatteryCard {
  value: string;
  /** Detail lines; none when there is no battery to describe. */
  lines: string[];
  percent: number | null;
}

function duration(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return hours === 0 ? `${rest} min` : rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}

const stateText: Record<BatteryReading["state"], string> = {
  charging: "Charging",
  charged: "Fully charged",
  notCharging: "Connected to power, not charging",
  discharging: "On battery",
};

const powerText: Record<BatteryReading["powerSource"], string> = { battery: "Power source: Battery", ac: "Power source: AC adapter" };

/**
 * macOS's own condition and cycle count, as one line; each part only when macOS reported it.
 * The condition is never worked out from the charge or the cycle count.
 */
export function batteryHealthLine(health: Reading<BatteryHealth> | null): string | null {
  if (health === null || health.status !== "available") {
    return null;
  }
  const { serviceRecommended, cycleCount } = health.value;
  const parts = [
    `Condition: ${serviceRecommended ? "Service recommended" : "Normal"}`,
    cycleCount === null ? null : `${cycleCount.toLocaleString("en-US")} ${cycleCount === 1 ? "cycle" : "cycles"}`,
  ];
  return parts.filter((part): part is string => part !== null).join(" · ");
}

/**
 * The Battery card. The time is an estimate shown only when macOS provides one; condition
 * and cycles come from the battery health reading and are left out when it is unavailable.
 */
export function batteryCard(reading: Reading<BatteryReading> | null, health: Reading<BatteryHealth> | null = null): BatteryCard {
  if (reading === null || (reading.status === "unavailable" && reading.reason !== "notPresent")) {
    return { value: "Measuring…", lines: [], percent: null };
  }
  if (reading.status === "unavailable") {
    return { value: "No battery", lines: [], percent: null };
  }
  const { chargePercent, state, minutesRemaining, powerSource } = reading.value;
  const lines = [stateText[state], powerText[powerSource]];
  if (minutesRemaining !== null && (state === "charging" || state === "discharging")) {
    lines.push(`About ${duration(minutesRemaining)} ${state === "charging" ? "until full" : "left"} (estimate)`);
  }
  const healthLine = batteryHealthLine(health);
  if (healthLine !== null) {
    lines.push(healthLine);
  }
  return { value: `${Math.round(chargePercent)}%`, lines, percent: Math.round(chargePercent) };
}
