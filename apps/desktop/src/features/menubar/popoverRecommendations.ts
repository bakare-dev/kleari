// Smart Recommendations for the menu-bar popover. Deterministic and offline: each one is a
// fixed rule over a measurement Kleari already has, and states that measurement as its
// evidence. Pure and dependency-light so Node can test it: scripts/popover-recommendations.test.mjs.

import type { Issue, IssueKind } from "../../contracts/issues";
import type { MemoryPressure } from "../../contracts/systemPage";
import type { MenuBarDestination } from "../../lib/menubarIpc";
import { gb } from "./popoverStatus.ts";

export type RecommendationId = "memory" | "cpu" | "review";

export interface Recommendation {
  id: RecommendationId;
  title: string;
  /** A plain explanation of why it is suggested. */
  why: string;
  /** The measured numbers or names behind it. */
  evidence: string;
  action: string;
  route: MenuBarDestination;
  /** 1 (low) to 3 (high); the list is ordered by it. */
  severity: 1 | 2 | 3;
}

/** The most recommendations shown, and the most insights and recommendations together. */
export const MAX_RECOMMENDATIONS = 3;

/** A process above this share of one core is named. A core is 100%, so this is 1.5 cores. */
export const BUSY_PROCESS_PERCENT = 150;

export interface RecommendationInput {
  issues: readonly Issue[];
  pressure: MemoryPressure | null;
  /** The summary's top processes; `null` before one is read. */
  processes: {
    topByCpu: readonly { name: string; cpuPercent: number | null }[];
    topByMemory: readonly { name: string; memoryBytes: number }[];
  } | null;
  /** Items the last scan found that are ready to review. */
  readyToReview: number;
}

/** The recommendation an issue already covers as an insight, so it is not repeated. */
export function coveredBy(kind: IssueKind): RecommendationId | null {
  switch (kind) {
    case "heavyMemory":
    case "criticalMemory":
      return "memory";
    case "busyCpu":
      return "cpu";
    default:
      return null;
  }
}


function memoryRecommendation(input: RecommendationInput): Recommendation | null {
  if (input.pressure !== "warning" && input.pressure !== "critical") {
    return null;
  }
  const top = input.processes?.topByMemory[0];
  const level = input.pressure === "critical" ? "Critical" : "Warning";
  return {
    id: "memory",
    title: "Inspect applications using the most memory",
    why: "Apps may slow down while macOS squeezes memory. Closing one you are not using gives it back.",
    evidence: `Memory pressure is ${level}${top ? `; ${top.name} is using ${gb(top.memoryBytes)}` : ""}`,
    action: "Open Processes",
    route: "processes",
    severity: input.pressure === "critical" ? 3 : 2,
  };
}

function cpuRecommendation(input: RecommendationInput): Recommendation | null {
  const busy = input.processes?.topByCpu.find((process) => process.cpuPercent !== null && process.cpuPercent > BUSY_PROCESS_PERCENT);
  if (!busy || busy.cpuPercent === null) {
    return null;
  }
  return {
    id: "cpu",
    title: "See what is keeping the processor busy",
    why: "A busy process drains the battery and warms your Mac. It may be doing work you asked for.",
    evidence: `${busy.name} is using ${Math.round(busy.cpuPercent)}% of a core right now`,
    action: "Open Processes",
    route: "processes",
    severity: 2,
  };
}

function reviewRecommendation(input: RecommendationInput): Recommendation | null {
  if (input.readyToReview <= 0) {
    return null;
  }
  return {
    id: "review",
    title: "Review cleanup",
    why: "The last scan found items you can look through. Nothing is removed unless you approve it.",
    evidence: `${input.readyToReview} ${input.readyToReview === 1 ? "item" : "items"} ready to review`,
    action: "Review cleanup",
    route: "review",
    severity: 1,
  };
}

/**
 * At most three recommendations, highest severity first (ties keep rule order), one per id,
 * and none for something an issue-derived insight already shows.
 */
export function recommendations(input: RecommendationInput): Recommendation[] {
  const covered = new Set(input.issues.map((issue) => coveredBy(issue.kind)));
  return [memoryRecommendation(input), cpuRecommendation(input), reviewRecommendation(input)]
    .filter((entry): entry is Recommendation => entry !== null && !covered.has(entry.id))
    .sort((a, b) => b.severity - a.severity)
    .slice(0, MAX_RECOMMENDATIONS);
}
