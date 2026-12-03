// The Review list's confidence label. It comes only from a finding's `certainty`: how sure
// Kleari is about what an item is, never a statement that it is unneeded.

type Certainty = "high" | "medium" | "unknown" | "High" | "Medium" | "Unknown";

const labels: Record<Certainty, string> = {
  high: "High confidence",
  medium: "Medium confidence",
  unknown: "Low confidence",
  High: "High confidence",
  Medium: "Medium confidence",
  Unknown: "Low confidence",
};

export function confidenceLabel(certainty: Certainty): string {
  return labels[certainty];
}

export const CONFIDENCE_LEGEND =
  "Confidence is how sure Kleari is about what an item is; it is not a promise it is unneeded. Inspect before you approve.";
