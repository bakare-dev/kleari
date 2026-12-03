// The first-run checklist's rows, from the permission states read now. Dependency-light on
// purpose (type-only imports) so Node can run its tests directly.
import type { LoginItem, NotificationAccess } from "../../contracts/settings.ts";
import type { MouseAccess } from "../../contracts/mouse.ts";
import type { SettingsPane } from "../../lib/systemPageIpc.ts";

export type PermissionId = "fullDiskAccess" | "accessibility" | "notifications" | "loginItems";
/** `needsApproval`: switched on in Kleari, waiting for your OK in System Settings. */
export type PermissionState = "granted" | "notGranted" | "needsApproval" | "notAsked" | "unavailable";

/** What the row's button does: open a System Settings pane, or ask macOS (notifications only). */
export type PermissionAction = { kind: "openPane"; pane: SettingsPane } | { kind: "request" };

export interface PermissionRow {
  id: PermissionId;
  title: string;
  /** What it is for. */
  why: string;
  /** The Kleari features that need it, and only those. */
  features: string;
  state: PermissionState;
  /** Null when there is nothing to do (granted, unavailable, or a switch that is simply off). */
  action: PermissionAction | null;
}

export interface PermissionStates {
  fullDiskAccess: boolean;
  /** Null until the Mouse status has been read. */
  accessibility: MouseAccess | null;
  notifications: NotificationAccess;
  loginItem: LoginItem;
}

/** Shown when the wrapper could not open System Settings. */
export const OPEN_SETTINGS_FAILED = "Couldn’t open System Settings. Open it from the Apple menu.";

const open = (pane: SettingsPane): PermissionAction => ({ kind: "openPane", pane });

function accessibilityState(access: MouseAccess | null): PermissionState {
  if (access === "allowed") return "granted";
  if (access === "notAllowed") return "notGranted";
  return "unavailable";
}

function notificationState(access: NotificationAccess): PermissionState {
  if (access === "allowed") return "granted";
  if (access === "denied") return "notGranted";
  return access === "notAsked" ? "notAsked" : "unavailable";
}

function loginState(item: LoginItem): PermissionState {
  if (item === "enabled") return "granted";
  if (item === "requiresApproval") return "needsApproval";
  return item === "disabled" ? "notAsked" : "unavailable";
}

export function permissionRows(states: PermissionStates): PermissionRow[] {
  const fda: PermissionState = states.fullDiskAccess ? "granted" : "notGranted";
  const accessibility = accessibilityState(states.accessibility);
  const notifications = notificationState(states.notifications);
  const login = loginState(states.loginItem);
  return [
    {
      id: "fullDiskAccess",
      title: "Full Disk Access",
      why: "Lets scans read protected folders. Optional: without it Kleari asks folder by folder.",
      features: "Storage and Cleanup scans",
      state: fda,
      action: fda === "granted" ? null : open("fullDiskAccess"),
    },
    {
      id: "accessibility",
      title: "Accessibility",
      why: "Lets Kleari change how your mouse works and hold the keys while you clean the keyboard.",
      features: "Mouse settings and Clean the keyboard only",
      state: accessibility,
      action: accessibility === "notGranted" ? open("accessibility") : null,
    },
    {
      id: "notifications",
      title: "Notifications",
      why: "Lets Kleari tell you about the alerts and scan results you turn on.",
      features: "Alerts and scan results you turn on",
      state: notifications,
      action: notifications === "notAsked" ? { kind: "request" } : notifications === "notGranted" ? open("notifications") : null,
    },
    {
      id: "loginItems",
      title: "Open at login",
      why: "Starts Kleari when you log in. macOS may ask you to approve it in Login Items.",
      features: "Scheduled scans and alerts when Kleari isn’t open",
      state: login,
      action: login === "needsApproval" ? open("loginItems") : null,
    },
  ];
}
