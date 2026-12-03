import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Glyph, type IconName } from "../../ui/icons";
import { Button, IconTile, Pill, type Tone } from "../../ui/components";
import { KMark, Wordmark } from "../../shell/brand";
import { destinationHash, type MenuBarDestination } from "../../../lib/menubarIpc";
import { arrangeCards, cardIds, type CardId } from "../../../features/menubar/popoverLayout";
import type { QuickAction } from "../../../features/menubar/quickActions";
import type { OverallStatus } from "../../../features/menubar/popoverStatus";
import { activityEmptyNote, popoverTabs, tabAccessibleName, tabForKey, warningCount, type PopoverTabId } from "../../../features/menubar/popoverTabs";
import "./popover.css";

export interface PopoverGauge {
  label: string;
  /** The card's main figure or state. */
  value: string;
  /** Supporting lines under the figure; none when there is nothing to add. */
  lines: readonly string[];
  /** 0–100, or `null` before a reading (no bar is drawn). */
  percent: number | null;
  route: MenuBarDestination;
  tone: Tone;
  icon: IconName;
}

export interface PopoverLink {
  label: string;
  sub: string;
  value: string;
  route: MenuBarDestination;
  tone: Tone;
  icon: IconName;
}

/** The last scan and what it found; findings are for review, never "safe to remove". */
export interface PopoverMaintenance {
  lastScan: string;
  /** "3 items ready to review", or `null` when there is no scan to describe. */
  findings: string | null;
  /** A qualified estimate such as "Up to 1.2 GB, estimated". */
  reclaimable: string | null;
  canReview: boolean;
}

/** Download and upload now; `note` says why there are no figures yet. */
export interface PopoverNetwork {
  down: string;
  up: string;
  note: string | null;
  /** "Connected" or "Offline"; `null` when the Mac doesn't say. */
  state: string | null;
  /** The interface's BSD name such as "en0", shown as secondary text. */
  interface: string | null;
  offline: boolean;
}

export interface PopoverHog {
  key: number;
  name: string;
  value: string;
}

/** The top processes by CPU and by memory; `note` explains a missing or incomplete list. */
export interface PopoverHogs {
  cpu: readonly PopoverHog[];
  memory: readonly PopoverHog[];
  note: string | null;
}

/** One insight: what is wrong, why it matters, the evidence, and where to go next. */
export interface PopoverInsight {
  key: string;
  title: string;
  explanation: string;
  evidence: string;
  action: string;
  warning: boolean;
  route: MenuBarDestination;
  tone: Tone;
  icon: IconName;
}

/** Insights shown at most; the rest are one click away in Kleari. */
const MAX_INSIGHTS = 3;

const statusPill = { good: "ok", attention: "warn", critical: "danger", checking: "muted" } as const;

interface MenuBarPopoverProps {
  status: OverallStatus;
  gauges: readonly PopoverGauge[];
  network: PopoverNetwork;
  hogs: PopoverHogs;
  insights: readonly PopoverInsight[];
  /** When the Mac last started and woke, as one line; `null` before it is read. */
  startup?: string | null;
  maintenance: PopoverMaintenance;
  links: readonly PopoverLink[];
  /** The Quick Actions to show, in order. */
  quickActions: readonly QuickAction[];
  /** The cards System Overview shows, in order. */
  cards?: readonly CardId[];
  /** Hides Resource Hogs and the insight details; Maintenance keeps its two buttons. */
  compact?: boolean;
  /** The last action couldn't reach Kleari. */
  failed?: boolean;
  /** Opens the main window at `route` (and closes the popover). */
  onGo: (route: MenuBarDestination) => void;
  onQuit: () => void;
  /** Locks the keyboard for cleaning (a minute; any click unlocks). */
  onLockKeyboard?: () => void;
  /** Given the panel's full height whenever it changes, to fit the window to it. */
  onFit?: (height: number) => void;
}

function networkLabel(network: PopoverNetwork): string {
  if (network.note) {
    return `Network: ${network.note}`;
  }
  const status = [network.state, network.interface].filter(Boolean).join(", ");
  return network.offline ? `Network: ${status}` : `Network: ${status ? `${status}, ` : ""}download ${network.down}, upload ${network.up}`;
}

/**
 * Reports the panel's full height (its cards' own height, even while they scroll) when it
 * changes. A ResizeObserver only runs when a size changes, so nothing is polled.
 */
function usePopoverFit(onFit: ((height: number) => void) | undefined) {
  const panel = useRef<HTMLElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const cards = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const [outer, scroller, inner] = [panel.current, body.current, cards.current];
    if (!onFit || !outer || !scroller || !inner || typeof ResizeObserver === "undefined") {
      return;
    }
    let sent = 0;
    const observer = new ResizeObserver(() => {
      const height = Math.ceil(outer.offsetHeight - scroller.clientHeight + inner.offsetHeight);
      if (height !== sent) {
        sent = height;
        onFit(height);
      }
    });
    observer.observe(outer);
    observer.observe(inner);
    return () => observer.disconnect();
  }, [onFit]);
  return { panel, body, cards };
}

/**
 * The chosen tab. The window stays loaded between clicks and closes when it loses focus, so
 * going back to Overview then means every opening starts there, already at its height.
 */
function usePopoverTab() {
  const [tab, setTab] = useState<PopoverTabId>("overview");
  useEffect(() => {
    const reset = () => {
      setTab("overview");
      // A focus ring left on another tab would contradict the selection at the next opening.
      if (document.activeElement instanceof HTMLElement && document.activeElement.getAttribute("role") === "tab") {
        document.activeElement.blur();
      }
    };
    window.addEventListener("blur", reset);
    return () => window.removeEventListener("blur", reset);
  }, []);
  return [tab, setTab] as const;
}

/** The tab row. Arrow keys, Home and End move between tabs and select them. */
function PopoverTabs({ selected, warnings, onSelect }: { selected: PopoverTabId; warnings: number; onSelect: (tab: PopoverTabId) => void }) {
  const buttons = useRef<Partial<Record<PopoverTabId, HTMLButtonElement | null>>>({});
  const onKeyDown = (event: KeyboardEvent) => {
    const next = tabForKey(selected, event.key);
    if (next) {
      event.preventDefault();
      onSelect(next);
      buttons.current[next]?.focus();
    }
  };
  return (
    <div className="pop-tabs" role="tablist" aria-label="Popover sections">
      {popoverTabs.map(({ id, label }) => {
        const badge = id === "activity" ? warnings : 0;
        return (
          <button
            key={id}
            ref={(node) => {
              buttons.current[id] = node;
            }}
            type="button"
            role="tab"
            id={`pop-tab-${id}`}
            className="pop-tab"
            aria-selected={selected === id}
            aria-controls={`pop-panel-${id}`}
            aria-label={tabAccessibleName(label, badge)}
            tabIndex={selected === id ? 0 : -1}
            onClick={() => onSelect(id)}
            onKeyDown={onKeyDown}
          >
            {label}
            {badge > 0 && <span className="pop-tab-badge" aria-hidden="true">{badge}</span>}
          </button>
        );
      })}
    </div>
  );
}

function PopoverPanel({ id, selected, focusable = false, children }: { id: PopoverTabId; selected: PopoverTabId; focusable?: boolean; children: ReactNode }) {
  return (
    <div role="tabpanel" id={`pop-panel-${id}`} className="pop-panel" aria-labelledby={`pop-tab-${id}`} tabIndex={focusable ? 0 : undefined} hidden={selected !== id}>
      {children}
    </div>
  );
}

/**
 * The menu-bar popover from the v2 design, shown below Kleari's menu-bar icon. It reads
 * and links: links open the matching screen in the main window. The only thing that starts
 * a scan is the Quick Scan button, and only when it is clicked.
 */
export function MenuBarPopover({ status, gauges, network, hogs, insights, startup = null, maintenance, links, quickActions, cards = cardIds, compact = false, failed = false, onGo, onQuit, onLockKeyboard, onFit }: MenuBarPopoverProps) {
  const [hogTab, setHogTab] = useState<"cpu" | "memory">("cpu");
  const shownInsights = insights.slice(0, MAX_INSIGHTS);
  const link = (route: MenuBarDestination) => ({
    href: `#${destinationHash[route]}`,
    onClick: (event: { preventDefault: () => void }) => {
      event.preventDefault();
      onGo(route);
    },
  });
  const fit = usePopoverFit(onFit);
  const [tab, setTab] = usePopoverTab();
  // A newly chosen tab starts at its top.
  useLayoutEffect(() => {
    if (fit.body.current) {
      fit.body.current.scrollTop = 0;
    }
  }, [tab, fit.body]);
  const activityEmpty = activityEmptyNote(compact, insights.length);
  const rows = hogs[hogTab];
  const arranged = arrangeCards(gauges, cards);
  return (
    <section ref={fit.panel} className="pop pop-window" aria-labelledby="pop-title">
      <div className="pop-head">
        <KMark size={32} />
        <span className="v2-row-text">
          <h2 id="pop-title"><Wordmark className="pop-wordmark" /></h2>
          <span className="pop-offline" title="Everything stays on this Mac"><span className="v2-online-dot" aria-hidden="true" />Know what's happening on your Mac.</span>
        </span>
        <Pill status={statusPill[status.kind]} className="pop-status"><span role="status" aria-label={`Overall status: ${status.label}`}>{status.label}</span></Pill>
        <button type="button" className="pop-icon-btn" aria-label="Settings" onClick={() => onGo("settings")}><Glyph name="sliders" size={15} /></button>
      </div>
      <PopoverTabs selected={tab} warnings={warningCount(insights)} onSelect={setTab} />
      <div ref={fit.body} className="pop-body">
        <div ref={fit.cards} className="pop-cards">
        <PopoverPanel id="overview" selected={tab}>
        <section className="pop-section" aria-label="System overview">
          <div className="pop-gauges">
            {arranged.map(({ card: gauge, span }) => (
              <a key={gauge.label} className={`pop-tile pop-gauge tone-${gauge.tone}${span ? " pop-gauge-span" : ""}`} aria-label={[`${gauge.label}: ${gauge.value}`, ...gauge.lines].join(". ")} {...link(gauge.route)}>
                <span className="pop-gauge-head">
                  <IconTile tone={gauge.tone} icon={gauge.icon} size={22} glow />
                  <span className="v2-muted pop-gauge-label">{gauge.label}</span>
                </span>
                <span className="pop-gauge-value">{gauge.value}</span>
                {gauge.percent !== null && <span className="pop-gauge-track" aria-hidden="true"><span style={{ width: `${gauge.percent}%` }} /></span>}
                {gauge.lines.map((line) => <span key={line} className="v2-row-sub v2-wrap">{line}</span>)}
              </a>
            ))}
          </div>
        </section>
        <a className="pop-tile pop-network" aria-label={networkLabel(network)} {...link("network")}>
          <IconTile tone="teal" icon="network" size={22} glow />
          <span className="v2-row-text pop-network-text">
            <span className="v2-muted pop-gauge-label">Network</span>
            {(network.state || network.interface) && <span className="v2-row-sub v2-ellipsis">{[network.state, network.interface].filter(Boolean).join(" · ")}</span>}
          </span>
          {network.note ? (
            <span className="v2-row-sub pop-network-note">{network.note}</span>
          ) : !network.offline && (
            <span className="pop-network-rates">
              <span className="pop-rate"><span aria-hidden="true" className="pop-rate-arrow">↓</span><span className="v2-num">{network.down}</span></span>
              <span className="pop-rate"><span aria-hidden="true" className="pop-rate-arrow">↑</span><span className="v2-num">{network.up}</span></span>
            </span>
          )}
        </a>
        </PopoverPanel>
        <PopoverPanel id="activity" selected={tab} focusable={activityEmpty !== null}>
        {activityEmpty && <p className="pop-tile v2-row-sub v2-wrap pop-empty">{activityEmpty}</p>}
        {!compact && (
        <section className="pop-tile pop-hogs" aria-labelledby="pop-hogs-title">
          <div className="pop-hogs-head">
            <h3 id="pop-hogs-title" className="pop-section-title">Resource Hogs</h3>
            <span className="pop-hogs-tabs" role="group" aria-label="Rank by">
              <button type="button" className="pop-hogs-tab" aria-pressed={hogTab === "cpu"} onClick={() => setHogTab("cpu")}>CPU</button>
              <button type="button" className="pop-hogs-tab" aria-pressed={hogTab === "memory"} onClick={() => setHogTab("memory")}>Memory</button>
            </span>
          </div>
          {rows.length > 0 ? (
            <ol className="pop-hogs-list" aria-label={hogTab === "cpu" ? "Top processes by CPU, as a share of one core" : "Top processes by memory"}>
              {rows.map((row) => (
                <li key={row.key} className="pop-hog">
                  <span className="pop-hog-name v2-ellipsis" title={row.name}>{row.name}</span>
                  <span className="pop-hog-value v2-num">{row.value}</span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="v2-row-sub pop-hogs-empty">{hogs.note ?? "Measuring…"}</p>
          )}
          {rows.length > 0 && hogs.note && <p className="v2-row-sub v2-wrap pop-hogs-note">{hogs.note}</p>}
          <a className="pop-more v2-link" {...link("processes")}>Inspect in Processes</a>
        </section>
        )}
        {compact && insights.length > 0 && (
          <a className="pop-tile pop-more v2-link pop-insight-count" {...link("dashboard")}>
            {insights.length === 1 ? "1 insight" : `${insights.length} insights`} · View all
          </a>
        )}
        {!compact && shownInsights.length > 0 && (
          <section className="pop-tile pop-links pop-insights" aria-labelledby="pop-insights-title">
            <h3 id="pop-insights-title" className="pop-section-title pop-insights-title">Insights</h3>
            {shownInsights.map((insight) => (
              <div key={insight.key} className="pop-insight">
                <IconTile tone={insight.tone} icon={insight.icon} size={26} />
                <span className="v2-row-text">
                  <span className="v2-row-title v2-wrap">{insight.title}{insight.warning && <span className="pop-alert-dot" role="img" aria-label="Warning" />}</span>
                  <span className="v2-row-sub v2-wrap">{insight.explanation}</span>
                  <span className="pop-evidence v2-wrap">{insight.evidence}</span>
                  <a className="pop-more v2-link pop-insight-action" {...link(insight.route)}>{insight.action}</a>
                </span>
              </div>
            ))}
            {insights.length > shownInsights.length && (
              <a className="pop-more v2-link" {...link("dashboard")}>View all {insights.length} in Kleari</a>
            )}
          </section>
        )}
        </PopoverPanel>
        <PopoverPanel id="actions" selected={tab}>
        <section className="pop-tile pop-scan" aria-labelledby="pop-maintenance-title">
          <h3 id="pop-maintenance-title" className="pop-section-title">Maintenance</h3>
          {!compact && (<>
          <span className="v2-row-text">
            <span className="v2-row-title">{maintenance.findings ?? maintenance.lastScan}</span>
            {maintenance.findings && <span className="v2-row-sub v2-wrap">{maintenance.lastScan}</span>}
            {maintenance.reclaimable && <span className="v2-row-sub v2-wrap">{maintenance.reclaimable}</span>}
          </span>
          <p className="v2-row-sub v2-wrap pop-scan-sub">Scans only read. Nothing is removed without your approval.</p>
          </>)}
          <div className="pop-scan-actions">
            <Button variant="primary" onClick={() => onGo("quickScan")}>Quick Scan</Button>
            <Button variant="soft" disabled={!maintenance.canReview} title={maintenance.canReview ? undefined : "Run a scan to find items to review"} onClick={() => onGo("review")}>Review cleanup</Button>
          </div>
        </section>
        <section aria-label="Quick actions">
          <div className={`pop-quick${quickActions.length > 4 ? " pop-quick-wide" : ""}`}>
            {quickActions.map((action) => {
              const content = (
                <>
                  <IconTile tone={action.tone} icon={action.icon} size={24} />
                  <span>{action.label}</span>
                  <span className="pop-quick-sub v2-ellipsis">{action.sub}</span>
                </>
              );
              if (action.does.kind === "open") {
                return <a key={action.id} className="pop-tile pop-quick-item" title={action.title} {...link(action.does.route)}>{content}</a>;
              }
              return onLockKeyboard ? (
                <button key={action.id} type="button" className="pop-tile pop-quick-item" title={action.title} onClick={onLockKeyboard}>{content}</button>
              ) : null;
            })}
          </div>
        </section>
        </PopoverPanel>
        </div>
      </div>
      {failed && (
        <p role="alert" className="v2-row-sub pop-failed">
          Kleari didn’t respond. Try again, or open it from Applications.
        </p>
      )}
      {links.map((entry) => (
        <a key={entry.label} className="pop-foot-link v2-row-sub" title={`${entry.label}: ${entry.sub}${entry.value ? ` · ${entry.value}` : ""}`} {...link(entry.route)}>
          <Glyph name="quarantine" size={11} strokeWidth={2.2} />
          <span className="v2-ellipsis">{entry.label} · {entry.sub}{entry.value ? ` · ${entry.value}` : ""}</span>
        </a>
      ))}
      {startup && (
        <p className="v2-row-sub pop-startup" title={startup}>
          <Glyph name="power" size={11} strokeWidth={2.2} />
          <span className="v2-ellipsis">{startup}</span>
        </p>
      )}
      <div className="pop-foot">
        <Button variant="secondary" className="pop-open" onClick={() => onGo("dashboard")}>Open Kleari</Button>
        <Button variant="plain" onClick={onQuit}>Quit</Button>
      </div>
    </section>
  );
}
