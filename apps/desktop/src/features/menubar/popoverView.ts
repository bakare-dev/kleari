import type { QuarantineList, ReviewList } from "../../contracts/cleanup";
import type { Issue } from "../../contracts/issues";
import type { SystemMetrics } from "../../contracts/systemMetrics";
import type { StorageOverview } from "../../contracts/storageAnalysis";
import type { MemoryPressure, SystemActivity, SystemDetails } from "../../contracts/systemPage";
import type { PopoverGauge, PopoverInsight, PopoverHogs, PopoverLink, PopoverMaintenance, PopoverNetwork } from "../../v2/screens/popover/MenuBarPopover";
import type { Tone } from "../../v2/ui/components";
import { formatGb, plural, sum } from "../../v2/ui/format";
import { findingView, when } from "../cleanup/cleanupView";
import { value } from "../dashboard/dashboardView";
import { issueLook, issueText, sortedIssues } from "../issues/issueView";
import { formatBytes, formatQuantity } from "../overview/format";
import { formatRate, formatUptime, type Loadable } from "../system/systemView";
import { recommendations, type Recommendation, type RecommendationId } from "./popoverRecommendations";
import { batteryCard, insightAction, insightEvidence, insightExplanation, overallStatus, type OverallStatus } from "./popoverStatus";

const GB = 1_000_000_000;

export interface PopoverData {
  status: OverallStatus;
  gauges: PopoverGauge[];
  network: PopoverNetwork;
  hogs: PopoverHogs;
  insights: PopoverInsight[];
  /** When the Mac last started, how long it has been up and when it last woke. */
  startup: string | null;
  maintenance: PopoverMaintenance;
  links: PopoverLink[];
}

function eligibleFindings(review: ReviewList, nowMs: number) {
  return review.findings.map((finding) => findingView(finding, nowMs)).filter((finding) => finding.eligibility === "eligible");
}

function maintenance(state: Loadable<ReviewList>, nowMs: number): PopoverMaintenance {
  const review = value(state);
  if (review === null) {
    return { lastScan: state.status === "error" ? "Couldn’t read the last scan" : "Reading the last scan…", findings: null, reclaimable: null, canReview: false };
  }
  if (review.scan === null) {
    return { lastScan: "No scan yet", findings: null, reclaimable: null, canReview: false };
  }
  const eligible = eligibleFindings(review, nowMs);
  const lastScan = `Last scan ${when(review.scan.startedAtMs, nowMs).replace(/^[A-Z]/, (letter) => letter.toLowerCase())}${review.scan.cancelled ? " · stopped early" : ""}${isStale(state) ? " · not updated" : ""}`;
  return eligible.length === 0
    ? { lastScan, findings: "Nothing ready to review", reclaimable: null, canReview: false }
    : { lastScan, findings: `${plural(eligible.length, "item")} ready to review`, reclaimable: `Up to ${formatGb(sum(eligible, (finding) => finding.gb))}, estimated`, canReview: true };
}

const pending = (state: Loadable<unknown>) => (state.status === "error" ? "Couldn’t read" : "Reading…");

/** Says so when `item` shows an earlier reading because the latest one failed. */
function marked<T extends { sub: string }>(state: Loadable<unknown>, item: T): T {
  return isStale(state) ? { ...item, sub: `${item.sub} · not updated` } : item;
}

function isStale(state: Loadable<unknown>): boolean {
  return state.status === "error" && state.last !== null;
}

function quarantineLink(state: Loadable<QuarantineList>): PopoverLink {
  const base = { label: "Quarantine", route: "quarantine", tone: "orange", icon: "quarantine" } as const;
  const list = value(state);
  if (list === null) {
    return { ...base, sub: pending(state), value: "" };
  }
  if (list.status === "unavailable") {
    return { ...base, sub: "History unavailable", value: "" };
  }
  const items = list.batches.flatMap((batch) => batch.items);
  return items.length === 0
    ? { ...base, sub: "Empty", value: "" }
    : { ...base, sub: `${plural(items.length, "item")} held`, value: formatGb(sum(items, (item) => item.bytes) / GB) };
}

/**
 * When the Mac last started (macOS records a restart and a start-up after a shut down the
 * same way, so it says "start-up"), how long it has been up, and when it last woke.
 */
function startupText(state: Loadable<SystemDetails>, nowMs: number): string | null {
  const info = value(state);
  if (info === null || info.bootTimeMs.status !== "available") {
    return null;
  }
  const boot = info.bootTimeMs.value;
  const lower = (text: string) => text.replace(/^[A-Z]/, (letter) => letter.toLowerCase());
  const woke = info.lastWakeMs.status === "available" ? ` · woke ${lower(when(info.lastWakeMs.value, nowMs))}` : "";
  return `Last start-up ${lower(when(boot, nowMs))} · up ${formatUptime(boot, nowMs)}${woke}`;
}

/**
 * The processor's temperature and the fan speed, for the CPU tile ("58 °C · fan 2,510 rpm");
 * `null` when neither is reported, so the tile keeps its usual line.
 */
export function cooling(activity: SystemActivity | null): string | null {
  const chip = activity?.chipTemperature.status === "available" ? activity.chipTemperature.value : null;
  const fans = activity?.fans.status === "available" ? activity.fans.value : null;
  const parts = [
    chip ? `${Math.round(chip.cpu)} °C` : null,
    fans && fans.length > 0 ? `fan ${Math.round(Math.max(...fans.map((fan) => fan.rpm))).toLocaleString("en-US")} rpm` : null,
  ].filter((part): part is string => part !== null);
  return parts.length > 0 ? parts.join(" · ") : null;
}

/**
 * Download and upload now, from the live readings (sampled every two seconds while open),
 * with whether the Mac is connected and the interface's BSD name. Offline shows no rates.
 */
function networkRates(state: Loadable<SystemActivity>): PopoverNetwork {
  const reading = value(state)?.network;
  if (reading?.status !== "available") {
    return { down: "—", up: "—", note: reading?.status === "unavailable" && reading.reason !== "warmingUp" ? "Not reported" : "Measuring…", state: null, interface: null, offline: false };
  }
  const { state: connection, interface: name, receivedBytesPerSecond, transmittedBytesPerSecond } = reading.value;
  if (connection === "offline") {
    return { down: "—", up: "—", note: null, state: "Offline", interface: name, offline: true };
  }
  return {
    down: formatRate(receivedBytesPerSecond),
    up: formatRate(transmittedBytesPerSecond),
    note: null,
    state: connection === "connected" ? "Connected" : null,
    interface: name,
    offline: false,
  };
}

const pressureLook: Record<MemoryPressure, { text: string; tone: Tone }> = {
  normal: { text: "Normal", tone: "green" },
  warning: { text: "Elevated", tone: "orange" },
  critical: { text: "High", tone: "red" },
};

const percentOf = (used: number, total: number) => (total > 0 ? Math.round((used / total) * 100) : 0);
const memoryText = (bytes: number) => formatQuantity(formatBytes(bytes, "memory"));
const storageText = (bytes: number) => formatQuantity(formatBytes(bytes, "storage"));

/** The four System Overview cards. A stale reading gets a "Not updated" line. */
function gauges(input: { activity: Loadable<SystemActivity>; details: Loadable<SystemDetails>; overview: Loadable<StorageOverview> }): PopoverGauge[] {
  const activity = value(input.activity);
  const volume = value(input.overview)?.volume;
  const disk = volume?.status === "available" ? volume.value : null;
  const memory = activity?.memory.status === "available" ? activity.memory.value : null;
  const pressure = activity?.memoryPressure.status === "available" ? activity.memoryPressure.value : null;
  const swap = activity?.swap.status === "available" ? activity.swap.value : null;
  const cpu = activity?.cpu.status === "available" ? Math.round(activity.cpu.value.usagePercent) : null;
  const details = value(input.details);
  const battery = batteryCard(activity?.battery ?? null, details?.batteryHealth ?? null);
  const staleLine = (state: Loadable<unknown>) => (isStale(state) ? ["Not updated"] : []);
  const pressureReading = activity?.memoryPressure;
  const pressureNote = pressureReading?.status === "unavailable" && pressureReading.reason !== "warmingUp" ? "Not reported" : "Measuring…";
  return [
    {
      label: "Storage",
      tone: "blue",
      icon: "disk",
      route: "storage",
      value: disk ? storageText(disk.usedBytes) : "—",
      lines: disk
        ? [`of ${storageText(disk.totalBytes)} · ${percentOf(disk.usedBytes, disk.totalBytes)}% used`, `${storageText(disk.availableBytes)} available`, ...staleLine(input.overview)]
        : [input.overview.status === "error" ? "Couldn’t read" : "Reading the startup disk…"],
      percent: disk ? percentOf(disk.usedBytes, disk.totalBytes) : null,
    },
    {
      label: "Memory pressure",
      tone: pressure ? pressureLook[pressure].tone : "green",
      icon: "chip",
      route: "system",
      value: pressure ? pressureLook[pressure].text : pressureNote,
      lines: memory
        ? [`${memoryText(memory.usedBytes)} of ${memoryText(memory.totalBytes)} in use`, ...(swap ? [`Swap ${memoryText(swap.usedBytes)} used`] : []), ...staleLine(input.activity)]
        : ["Waiting for a reading"],
      percent: memory ? percentOf(memory.usedBytes, memory.totalBytes) : null,
    },
    {
      label: "CPU",
      tone: "indigo",
      icon: "pulse",
      route: "system",
      value: cpu === null ? "—" : `${cpu}%`,
      lines: cpu === null ? ["Measuring…"] : ["Utilisation", ...(cooling(activity) ? [cooling(activity) as string] : []), ...staleLine(input.activity)],
      percent: cpu,
    },
    { label: "Battery", tone: "orange", icon: "battery", route: "battery", ...battery, lines: [...battery.lines, ...(battery.percent === null ? [] : staleLine(input.activity))] },
  ];
}

/** The Mac's battery kinds open the Battery section, fast drain opens Processes (what is busy); the rest go where the Dashboard sends them. */
function insightRoute(issue: Issue) {
  if (issue.kind === "batteryDrain") {
    return "processes" as const;
  }
  return issue.kind.startsWith("battery") ? ("battery" as const) : issueLook[issue.kind].route;
}

function issueInsights(state: Loadable<Issue[]>): PopoverInsight[] {
  return sortedIssues(value(state) ?? []).map((issue) => {
    const look = issueLook[issue.kind];
    return {
      key: `${issue.kind}-${issue.subject ?? ""}`,
      title: issueText(issue).title,
      explanation: insightExplanation(issue.kind),
      evidence: insightEvidence(issue),
      action: insightAction(issue.kind),
      warning: issue.severity === "warning",
      route: insightRoute(issue),
      tone: look.tone,
      icon: look.icon,
    };
  });
}

const recommendationLook: Record<RecommendationId, { tone: Tone; icon: PopoverInsight["icon"] }> = {
  memory: { tone: "orange", icon: "chip" },
  cpu: { tone: "indigo", icon: "pulse" },
  review: { tone: "green", icon: "eye" },
};

function recommendationInsight(entry: Recommendation): PopoverInsight {
  return {
    key: `recommendation-${entry.id}`,
    title: entry.title,
    explanation: entry.why,
    evidence: entry.evidence,
    action: entry.action,
    warning: false,
    route: entry.route,
    ...recommendationLook[entry.id],
  };
}

/** What needs attention, then what Kleari suggests; a suggestion an issue already shows is dropped. */
function insights(input: {
  issues: Loadable<Issue[]>;
  activity: Loadable<SystemActivity>;
  metrics: Loadable<SystemMetrics>;
  overview: Loadable<StorageOverview>;
  review: Loadable<ReviewList>;
  nowMs: number;
}): PopoverInsight[] {
  const activity = value(input.activity);
  const summary = value(input.metrics)?.processes;
  const review = value(input.review);
  const suggested = recommendations({
    issues: value(input.issues) ?? [],
    pressure: activity?.memoryPressure.status === "available" ? activity.memoryPressure.value : null,
    processes: summary?.status === "available" ? summary.value : null,
    readyToReview: review === null ? 0 : eligibleFindings(review, input.nowMs).length,
  });
  return [...issueInsights(input.issues), ...suggested.map(recommendationInsight)];
}

/** Resource Hogs: the top processes by CPU and by memory, named as macOS gives them. */
function hogs(state: Loadable<SystemMetrics>): PopoverHogs {
  const metrics = value(state);
  const processes = metrics?.processes;
  if (processes === undefined || processes.status !== "available") {
    const note =
      processes?.status === "unavailable" && processes.reason !== "warmingUp"
        ? "macOS isn’t reporting processes right now."
        : state.status === "error"
          ? "Couldn’t read processes."
          : "Measuring… the first list appears after a second reading.";
    return { cpu: [], memory: [], note };
  }
  const list = processes.value;
  const notes = [
    list.cpuWindowMs === null ? "Measuring CPU… ranking needs a second reading." : null,
    list.unreadableCount > 0 ? `${plural(list.unreadableCount, "process", "processes")} macOS withholds aren’t ranked, so the list may be incomplete.` : null,
    isStale(state) ? "Not updated" : null,
  ].filter((note): note is string => note !== null);
  return {
    cpu: list.topByCpu.map((process) => ({ key: process.pid, name: process.name, value: process.cpuPercent === null ? "—" : `${Math.round(process.cpuPercent)}%` })),
    memory: list.topByMemory.map((process) => ({ key: process.pid, name: process.name, value: memoryText(process.memoryBytes) })),
    note: notes.length > 0 ? notes.join(" ") : null,
  };
}

/**
 * The popover from what Kleari reads while it is open: live readings, the process
 * summary, what needs attention, the last Cleanup scan and what quarantine holds. It never
 * scans; Quick Scan starts one only when clicked.
 */
export function buildPopover(input: {
  activity: Loadable<SystemActivity>;
  metrics: Loadable<SystemMetrics>;
  details: Loadable<SystemDetails>;
  overview: Loadable<StorageOverview>;
  review: Loadable<ReviewList>;
  quarantine: Loadable<QuarantineList>;
  issues: Loadable<Issue[]>;
  /** Shown from the last opening, not yet read again. */
  activityIsOld?: boolean;
  issuesIsOld?: boolean;
  nowMs: number;
}): PopoverData {
  const activity = value(input.activity);
  const known = value(input.issues) ?? [];
  return {
    status: overallStatus({
      activityReady: input.activity.status === "ready",
      issuesReady: input.issues.status === "ready",
      pressure: activity?.memoryPressure.status === "available" ? activity.memoryPressure.value : null,
      issues: known,
      activityIsOld: input.activityIsOld,
      issuesIsOld: input.issuesIsOld,
    }),
    gauges: gauges(input),
    network: networkRates(input.activity),
    hogs: hogs(input.metrics),
    insights: insights(input),
    maintenance: maintenance(input.review, input.nowMs),
    links: [marked(input.quarantine, quarantineLink(input.quarantine))],
    startup: startupText(input.details, input.nowMs),
  };
}
