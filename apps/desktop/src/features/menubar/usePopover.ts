import { useCallback, useEffect, useRef, useState } from "react";
import { parseIssues, type Issue } from "../../contracts/issues";
import type { QuarantineList, ReviewList } from "../../contracts/cleanup";
import type { StorageOverview } from "../../contracts/storageAnalysis";
import type { SystemMetrics } from "../../contracts/systemMetrics";
import type { SystemActivity, SystemDetails } from "../../contracts/systemPage";
import { getCleanupReview, listQuarantine } from "../../lib/cleanupIpc";
import type { LockDuration, LockStart } from "../../contracts/keyboardLock";
import { startKeyboardLock } from "../../lib/keyboardLockIpc";
import { hidePopover, openMain, quitKleari, type MenuBarDestination } from "../../lib/menubarIpc";
import { call, fetchStorageOverview } from "../../lib/storageIpc";
import { fetchSystemMetrics } from "../../lib/systemMetricsIpc";
import { fetchSystemActivity, fetchSystemDetails } from "../../lib/systemPageIpc";
import { startPolling } from "../overview/metricsPoller";
import { toErrorKind } from "../overview/useSystemMetrics";
import type { Loadable } from "../system/systemView";
import { buildPopover } from "./popoverView";
import { DEFAULT_LAYOUT, parsePopoverLayout, refreshIntervals, type PopoverLayout } from "./popoverLayout";
import { resolveQuickActions } from "./quickActions";

export interface PopoverLoaders {
  activity: () => Promise<SystemActivity>;
  metrics: () => Promise<SystemMetrics>;
  details: () => Promise<SystemDetails>;
  overview: () => Promise<StorageOverview>;
  review: () => Promise<ReviewList>;
  quarantine: () => Promise<QuarantineList>;
  // `glance` keeps opening the popover from walking the Trash or /Applications.
  issues: () => Promise<Issue[]>;
  /** The popover's layout: Quick Action ids (unknown ones are ignored), cards, refresh and compact. */
  layout: () => Promise<PopoverLayout>;
  open: (destination: MenuBarDestination) => Promise<void>;
  hide: () => Promise<void>;
  quit: () => Promise<void>;
  lock: (seconds: LockDuration) => Promise<LockStart>;
}

const defaultLoaders: PopoverLoaders = {
  activity: fetchSystemActivity,
  metrics: fetchSystemMetrics,
  details: fetchSystemDetails,
  overview: fetchStorageOverview,
  review: getCleanupReview,
  quarantine: listQuarantine,
  issues: () => call("get_issues", { glance: true }, parseIssues),
  layout: () => call("get_popover_layout", {}, parsePopoverLayout),
  open: openMain,
  hide: hidePopover,
  quit: quitKleari,
  lock: startKeyboardLock,
};

/** How long the menu bar's Clean keyboard locks for: Maintenance offers the other lengths. */
const MENU_LOCK_SECONDS = 60;

function failed<T>(current: Loadable<T>, error: unknown): Loadable<T> {
  return { status: "error", error: toErrorKind(error), last: current.status === "ready" ? current.value : current.status === "error" ? current.last : null };
}

/**
 * Which time the popover is shown: 0 while hidden, a new number each time it opens. It is
 * shown exactly while its window has focus, since it closes when it loses focus (made hidden
 * at launch, it has none until the first click).
 */
function useShown(): number {
  const opened = useRef(0);
  const [shown, setShown] = useState(() => (document.hasFocus() ? ++opened.current : 0));
  useEffect(() => {
    const onFocus = () => setShown(++opened.current);
    const onBlur = () => setShown(0);
    window.addEventListener("focus", onFocus);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("blur", onBlur);
    };
  }, []);
  return shown;
}

/** Read once each time the popover opens; the last value stays through a failed read. */
function useReadWhenShown<T>(load: () => Promise<T>, shown: number, resetOnOpen = false): Loadable<T> {
  const [state, setState] = useState<Loadable<T>>({ status: "loading" });
  useEffect(() => {
    if (shown === 0) {
      return;
    }
    // The overall status is never judged from the last open's reading.
    if (resetOnOpen) {
      setState({ status: "loading" });
    }
    let cancelled = false;
    load().then(
      (value) => !cancelled && setState({ status: "ready", value }),
      (error: unknown) => !cancelled && setState((current) => failed(current, error)),
    );
    return () => {
      cancelled = true;
    };
  }, [load, shown, resetOnOpen]);
  return state;
}

/**
 * Samples `load` every `intervalMs` only while the popover is open. The poller is
 * single-flight (one timer, no overlapping reads) and is stopped when it closes.
 */
function usePollWhileShown<T>(load: () => Promise<T>, intervalMs: number, open: boolean, resetOnOpen = false): Loadable<T> {
  const [state, setState] = useState<Loadable<T>>({ status: "loading" });
  useEffect(() => {
    if (!open) {
      return;
    }
    // The overall status is never judged from the last open's reading.
    if (resetOnOpen) {
      setState({ status: "loading" });
    }
    const poller = startPolling({
      load,
      intervalMs,
      onSuccess: (value) => setState({ status: "ready", value }),
      onError: (error) => setState((current) => failed(current, error)),
    });
    return () => poller.stop();
  }, [load, intervalMs, open, resetOnOpen]);
  return state;
}

/**
 * The menu-bar popover's data and actions. Its window is made at launch and kept hidden
 * between clicks; nothing is read until it opens, and readings stop when it closes. Escape
 * closes it.
 */
export function usePopover(loaders: PopoverLoaders = defaultLoaders) {
  const shown = useShown();
  const layoutState = useReadWhenShown(loaders.layout, shown);
  const layout = layoutState.status === "ready" ? layoutState.value : layoutState.status === "error" && layoutState.last ? layoutState.last : DEFAULT_LAYOUT;
  // The popover samples slower than the System page (1 s): it is glanced at, not watched.
  // A changed interval restarts the one poller through the effect's dependencies.
  const { activityMs, metricsMs } = refreshIntervals(layout.refresh);
  const activity = usePollWhileShown(loaders.activity, activityMs, shown > 0, true);
  const metrics = usePollWhileShown(loaders.metrics, metricsMs, shown > 0);
  const details = useReadWhenShown(loaders.details, shown);
  const overview = useReadWhenShown(loaders.overview, shown);
  const review = useReadWhenShown(loaders.review, shown);
  const quarantine = useReadWhenShown(loaders.quarantine, shown);
  const issues = useReadWhenShown(loaders.issues, shown, true);
  const [failedAction, setFailedAction] = useState(false);
  const { open, hide, quit, lock } = loaders;

  const run = useCallback((action: () => Promise<void>) => {
    setFailedAction(false);
    action().catch(() => setFailedAction(true));
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        run(hide);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [hide, run]);

  const data = buildPopover({ activity, metrics, details, overview, review, quarantine, issues, nowMs: Date.now() });
  return {
    data,
    /** An action could not reach Kleari; the popover says so. */
    failed: failedAction,
    /** The configured layout; the defaults until it is read or if it can't be. */
    layout,
    /** The configured Quick Actions. */
    quickActions: resolveQuickActions(layout.quickActions),
    go: (destination: MenuBarDestination) => run(() => open(destination)),
    quit: () => run(quit),
    /** Locks the keyboard for a minute; the main window shows the lock screen. If it can't
     * (Accessibility is off), Maintenance opens, where its card explains. */
    lockKeyboard: () =>
      run(async () => {
        const started = await lock(MENU_LOCK_SECONDS);
        if (started.kind !== "locked") {
          await open("maintenance");
        }
      }),
  };
}
