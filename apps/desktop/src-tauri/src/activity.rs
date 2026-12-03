//! The Activity page's log, read from the history: what Kleari scanned, sent to review,
//! moved, restored, deleted, which folder access was answered and which apps were asked to
//! quit. Items are named with their original folder shown as `~/…` (outside the home folder,
//! only the folder's own name); a full path is never sent. Events older than the retention preference are deleted at launch and when it changes.

use std::path::Path;

use serde::Serialize;

use crate::persistence::{Database, EventKind, StoredEvent, Unavailable};
use crate::system_monitor::display_path;

/// The most events listed at once; older ones stay in the history until pruned.
const MAX_EVENTS: u32 = 500;
/// The most item lines sent for one event; the rest are counted.
const MAX_LINES: usize = 20;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "status", rename_all = "camelCase")]
pub enum ActivityList {
    #[serde(rename_all = "camelCase")]
    Available {
        retention_days: u32,
        /// Newest first.
        events: Vec<ActivityEvent>,
        /// More events exist in the kept window than were listed.
        truncated: bool,
    },
    /// The history can't be read; nothing is shown as having happened.
    Unavailable { reason: Unavailable },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ActivityEvent {
    pub id: String,
    pub at_ms: u64,
    pub kind: EventKind,
    pub subject: Option<String>,
    pub items: u64,
    pub bytes: u64,
    pub failed: u64,
    pub outcome: String,
    pub lines: Vec<ActivityLine>,
    /// Item lines not sent (beyond `MAX_LINES`).
    pub more_lines: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ActivityLine {
    pub name: String,
    pub category: String,
    /// The folder it came from, shown as `~/…`.
    pub folder: String,
    pub bytes: u64,
    pub outcome: String,
}

/// An item's folder for the log: `~/…` inside the home folder; elsewhere only its last
/// component (`…/DerivedData`), so the log never shows a full path.
fn folder_of(original: &Path, home: Option<&Path>) -> String {
    let Some(parent) = original.parent() else {
        return String::new();
    };
    if home.is_some_and(|home| parent.starts_with(home)) {
        return display_path(parent, home);
    }
    parent
        .file_name()
        .map_or_else(String::new, |name| format!("…/{}", name.to_string_lossy()))
}

fn view(event: StoredEvent, home: Option<&Path>) -> ActivityEvent {
    let more_lines = u64::try_from(event.lines.len().saturating_sub(MAX_LINES)).unwrap_or(u64::MAX);
    ActivityEvent {
        id: event.id.to_string(),
        at_ms: event.at_ms,
        kind: event.kind,
        subject: event.subject,
        items: event.items,
        bytes: event.bytes,
        failed: event.failed,
        outcome: event.outcome,
        lines: event
            .lines
            .into_iter()
            .take(MAX_LINES)
            .map(|line| ActivityLine {
                folder: folder_of(&line.original, home),
                name: line.name,
                category: line.category,
                bytes: line.bytes,
                outcome: line.outcome,
            })
            .collect(),
        more_lines,
    }
}

/// The events kept since `since_ms`, newest first.
pub fn list(
    db: &Database,
    home: Option<&Path>,
    since_ms: u64,
    retention_days: u32,
) -> ActivityList {
    // One more than shown tells whether there are more.
    match db.events_since(since_ms, MAX_EVENTS + 1) {
        Ok(mut events) => {
            let truncated = events.len() > MAX_EVENTS as usize;
            events.truncate(MAX_EVENTS as usize);
            ActivityList::Available {
                retention_days,
                events: events.into_iter().map(|event| view(event, home)).collect(),
                truncated,
            }
        }
        Err(reason) => ActivityList::Unavailable { reason },
    }
}

/// The most events read to find the latest scans.
const SCAN_CHANGE_EVENTS: u32 = 2_000;

/// One finished scan, as the history recorded it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanTotals {
    pub at_ms: u64,
    pub items: u64,
    pub bytes: u64,
}

/// How the latest Cleanup scan compares with the one before it in the same mode.
///
/// Totals are what the history recorded, not a fresh measurement: bytes are estimates, and
/// findings were already filtered by the exclusions in force when each scan ran, so a change
/// in the totals may come from a changed exclusion list as well as from the disk.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanChange {
    /// The latest scan's mode: `standard`, `deep` or `dev`.
    pub mode: Option<&'static str>,
    pub current: Option<ScanTotals>,
    /// The scan before it in the same mode.
    pub previous: Option<ScanTotals>,
}

/// The mode a scan event's subject names.
fn scan_mode(subject: Option<&str>) -> Option<&'static str> {
    ["standard", "deep", "dev"]
        .into_iter()
        .find(|mode| Some(*mode) == subject)
}

/// The latest completed or scheduled scan in `events` (in any order; cancelled ones and other
/// kinds are ignored) and the latest before it in the same mode.
pub fn scan_change(events: &[StoredEvent]) -> ScanChange {
    let mut scans: Vec<(&'static str, &StoredEvent)> = events
        .iter()
        .filter(|event| {
            event.kind == EventKind::Scan
                && (event.outcome == "completed" || event.outcome == "scheduled")
        })
        .filter_map(|event| Some((scan_mode(event.subject.as_deref())?, event)))
        .collect();
    scans.sort_by_key(|(_, event)| std::cmp::Reverse((event.at_ms, event.id)));
    let totals = |event: &StoredEvent| ScanTotals {
        at_ms: event.at_ms,
        items: event.items,
        bytes: event.bytes,
    };
    let Some(&(mode, latest)) = scans.first() else {
        return ScanChange {
            mode: None,
            current: None,
            previous: None,
        };
    };
    ScanChange {
        mode: Some(mode),
        current: Some(totals(latest)),
        previous: scans
            .iter()
            .skip(1)
            .find(|(other, _)| *other == mode)
            .map(|(_, event)| totals(event)),
    }
}

/// How the latest scan compares with the one before it in the same mode (see `ScanChange`).
#[tauri::command]
pub async fn get_scan_change(
    app: tauri::AppHandle,
) -> Result<ScanChange, crate::commands::CommandError> {
    use tauri::Manager;
    tauri::async_runtime::spawn_blocking(move || {
        app.state::<crate::history::History>()
            .db
            .events_since(0, SCAN_CHANGE_EVENTS)
            .map(|events| scan_change(&events))
            .map_err(|_| crate::commands::CommandErrorCode::HistoryUnavailable.into())
    })
    .await
    .map_err(crate::cleanup_commands::blocking_failed)?
}

#[cfg(test)]
mod tests {
    use super::*;

    fn event(
        id: i64,
        at_ms: u64,
        outcome: &str,
        mode: &str,
        items: u64,
        bytes: u64,
    ) -> StoredEvent {
        StoredEvent {
            id,
            at_ms,
            kind: EventKind::Scan,
            items,
            bytes,
            failed: 0,
            outcome: outcome.to_owned(),
            subject: Some(mode.to_owned()),
            lines: Vec::new(),
        }
    }

    fn totals(at_ms: u64, items: u64, bytes: u64) -> ScanTotals {
        ScanTotals {
            at_ms,
            items,
            bytes,
        }
    }

    #[test]
    fn no_scan_yet_has_no_mode_and_no_totals() {
        let change = scan_change(&[]);
        assert_eq!(
            (change.mode, change.current, change.previous),
            (None, None, None)
        );
    }

    #[test]
    fn one_scan_has_no_previous() {
        let change = scan_change(&[event(1, 100, "completed", "deep", 3, 30)]);
        assert_eq!(change.mode, Some("deep"));
        assert_eq!(change.current, Some(totals(100, 3, 30)));
        assert_eq!(change.previous, None);
    }

    #[test]
    fn two_scans_in_one_mode_compare_the_latest_with_the_one_before() {
        let change = scan_change(&[
            event(2, 200, "scheduled", "standard", 5, 50),
            event(1, 100, "completed", "standard", 3, 30),
        ]);
        assert_eq!(change.mode, Some("standard"));
        assert_eq!(change.current, Some(totals(200, 5, 50)));
        assert_eq!(change.previous, Some(totals(100, 3, 30)));
    }

    #[test]
    fn previous_is_the_latest_scan_in_the_same_mode_as_the_current_one() {
        let change = scan_change(&[
            event(1, 100, "completed", "dev", 1, 10),
            event(2, 200, "completed", "standard", 2, 20),
            event(3, 300, "completed", "deep", 3, 30),
            event(4, 400, "completed", "standard", 4, 40),
            event(5, 500, "completed", "dev", 5, 50),
        ]);
        assert_eq!(change.mode, Some("dev"));
        assert_eq!(change.current, Some(totals(500, 5, 50)));
        assert_eq!(change.previous, Some(totals(100, 1, 10)));
    }

    #[test]
    fn cancelled_scans_and_other_events_are_ignored() {
        let mut other = event(4, 400, "completed", "standard", 9, 90);
        other.kind = EventKind::Analysis;
        let change = scan_change(&[
            event(1, 100, "completed", "standard", 3, 30),
            event(2, 200, "cancelled", "standard", 7, 70),
            event(3, 300, "cancelled", "deep", 8, 80),
            other,
        ]);
        assert_eq!(change.mode, Some("standard"));
        assert_eq!(change.current, Some(totals(100, 3, 30)));
        assert_eq!(change.previous, None);
    }

    #[test]
    fn a_scan_without_a_known_mode_is_ignored() {
        let change = scan_change(&[event(1, 100, "completed", "weird", 3, 30)]);
        assert_eq!(change.mode, None);
    }

    #[test]
    fn the_order_of_the_events_does_not_matter() {
        let events = [
            event(1, 100, "completed", "deep", 1, 10),
            event(2, 200, "completed", "standard", 2, 20),
            event(3, 300, "scheduled", "deep", 3, 30),
        ];
        let expected = scan_change(&events);
        let mut reversed = events.to_vec();
        reversed.reverse();
        assert_eq!(scan_change(&reversed), expected);
        assert_eq!(expected.current, Some(totals(300, 3, 30)));
        assert_eq!(expected.previous, Some(totals(100, 1, 10)));
    }

    #[test]
    fn the_change_is_sent_in_camel_case() {
        let change = scan_change(&[
            event(1, 100, "completed", "dev", 1, 10),
            event(2, 200, "completed", "dev", 2, 20),
        ]);
        assert_eq!(
            serde_json::to_value(change).expect("json"),
            serde_json::json!({
                "mode": "dev",
                "current": {"atMs": 200, "items": 2, "bytes": 20},
                "previous": {"atMs": 100, "items": 1, "bytes": 10},
            })
        );
    }
}
