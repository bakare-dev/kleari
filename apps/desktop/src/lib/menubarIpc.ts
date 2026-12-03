import type { V2Route } from "../v2/shell/routes";
import { call } from "./storageIpc";

/**
 * The places the popover can open; mirrors `Destination` in src-tauri/src/menubar.rs.
 * Preview needs a selection made in the main window, so it is not one of them. `battery`,
 * `network`, `largeFiles` and `quickScan` are sections of a page, named by `destinationHash`.
 */
export type MenuBarPage = Extract<
  V2Route,
  "dashboard" | "cleanup" | "review" | "quarantine" | "storage" | "system" | "developer" | "apps" | "maintenance" | "processes" | "mouse" | "activity" | "settings"
>;

export type MenuBarDestination =
  | MenuBarPage
  | "battery"
  | "network"
  | "largeFiles"
  | "quickScan";

/** The hash (without `#`) each destination opens in the main window. */
export const destinationHash: Record<MenuBarDestination, string> = {
  dashboard: "dashboard",
  cleanup: "cleanup",
  review: "review",
  quarantine: "quarantine",
  storage: "storage",
  system: "system",
  developer: "developer",
  apps: "apps",
  maintenance: "maintenance",
  processes: "processes",
  mouse: "mouse",
  activity: "activity",
  settings: "settings",
  battery: "system/battery",
  network: "system/network",
  largeFiles: "files/large",
  quickScan: "cleanup/quick",
};

/** Closes the popover and brings the main window forward at `destination`. */
export async function openMain(destination: MenuBarDestination): Promise<void> {
  await call("open_main", { destination }, () => undefined);
}

export async function hidePopover(): Promise<void> {
  await call("hide_popover", {}, () => undefined);
}

/** Asks for the popover window to be `height` points tall (its content's height); the app
 * keeps it within the screen. */
export async function fitPopover(height: number): Promise<void> {
  await call("fit_popover", { height }, () => undefined);
}

/** Quits Kleari, menu-bar icon included. */
export async function quitKleari(): Promise<void> {
  await call("quit_kleari", {}, () => undefined);
}
