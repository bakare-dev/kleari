// Which review items a Developer row sends to the preview. Information-only rows (such as the
// Android emulators and SDK) never send any, even if the backend gave one.

export function reviewIdsFor(inspectOnly: boolean | undefined, reviewId: string | null): string[] {
  return inspectOnly === true || reviewId === null ? [] : [reviewId];
}
