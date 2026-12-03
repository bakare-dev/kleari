/** The "Location" filter on Large & Old: the top-level folder under the home folder. */

export const ALL_LOCATIONS = "";
const OTHER = "Other";

/** `~/Downloads/Apps` is "Downloads"; anything outside home, at home level or hidden is "Other". */
export function locationOf(location: string): string {
  if (!location.startsWith("~/")) {
    return OTHER;
  }
  const top = location.slice(2).split("/")[0] ?? "";
  return top === "" || top.startsWith(".") ? OTHER : top;
}

/** The locations the items are in, alphabetical with "Other" last. */
export function locationsOf(items: readonly { location: string }[]): string[] {
  const found = [...new Set(items.map((item) => locationOf(item.location)))];
  return found.sort((a, b) => (a === OTHER ? 1 : b === OTHER ? -1 : a.localeCompare(b)));
}

export function filterByLocation<T extends { location: string }>(items: readonly T[], location: string): T[] {
  return location === ALL_LOCATIONS ? [...items] : items.filter((item) => locationOf(item.location) === location);
}
