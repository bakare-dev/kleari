// How a Developer row may be removed. Information-only rows never send a review item, even
// if the backend gave one. A row with `whenOffered` (the Android SDK and emulators) is
// information only until the backend gives it one.

interface Rules {
  risk: "low" | "check" | "xcode" | "active" | "info";
  after: string;
  inspectOnly?: boolean;
}

export const androidSdkWhenOffered = {
  risk: "check",
  after: "Kleari didn't find Android Studio; if you keep it somewhere unusual, leave this alone. Other tools such as Flutter, React Native, Gradle or IntelliJ IDEA may still use this SDK; removing it means downloading it again.",
} as const;

export const androidAvdWhenOffered = {
  risk: "check",
  after: "Kleari didn't find Android Studio; if you keep it somewhere unusual, leave this alone. Your virtual devices and everything saved in them go with this folder, and nothing recreates them.",
} as const;

/** Said before approval when a selection holds data nothing recreates. */
export function savedDataWarning(items: readonly { tool: string | null }[]): string | null {
  return items.some((item) => item.tool === "androidAvd")
    ? "Android emulators hold saved data that nothing recreates: if you delete them permanently, it is gone for good"
    : null;
}

export function resolveRules(meta: Rules & { whenOffered?: Pick<Rules, "risk" | "after"> }, reviewId: string | null): Rules {
  const { risk, after, inspectOnly, whenOffered } = meta;
  return whenOffered && reviewId !== null ? { ...whenOffered, inspectOnly: false } : { risk, after, inspectOnly };
}

export function reviewIdsFor(inspectOnly: boolean | undefined, reviewId: string | null): string[] {
  return inspectOnly === true || reviewId === null ? [] : [reviewId];
}
