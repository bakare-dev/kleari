//! Scheduled scans (ADR-015): a read-only Cleanup scan Kleari runs on its own, daily or
//! weekly at a local hour, while it is running (in the menu bar). The findings replace the
//! review, as a scan you start does, and a notification says what was found; clicking it
//! opens the review. Nothing is moved: approval is still yours.
//!
//! A time missed while Kleari wasn't running or the Mac was asleep is caught up once, at the
//! next check. A schedule that was just turned on or changed waits for its next time instead
//! of scanning at once. A check waits while a scan or a quarantine move, restore or delete runs.

use std::sync::atomic::AtomicBool;
use std::sync::Arc;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager};

use crate::cleanup::CleanupState;
use crate::cleanup_commands::{run_scan, ScanOrigin};
use crate::history::{unix_time_ms, History};
use crate::persistence::Database;
use crate::preferences::{self, Frequency, ScanSchedule};
use crate::quarantine::{OperationGuard, QuarantineState};

/// Where the schedule's own state is kept; the version changes if its shape does.
const KEY: &str = "scan_schedule.v1";
const DAY_SECS: u64 = 86_400;
const WEEK_SECS: u64 = 7 * DAY_SECS;
/// How often the schedule is checked. A scan starts within this long of its time.
const CHECK: Duration = Duration::from_secs(60);
/// Sent to every window when a scheduled scan has replaced the review.
pub const FINISHED_EVENT: &str = "scheduled-scan-finished";

/// The local wall-clock time: weekday (0 is Monday) and seconds since local midnight.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct LocalNow {
    pub weekday: u8,
    pub seconds: u64,
}

/// The local time at `unix_secs`, from the Mac's time zone.
#[cfg(unix)]
pub fn local_now(unix_secs: u64) -> Option<LocalNow> {
    let time = libc::time_t::try_from(unix_secs).ok()?;
    // SAFETY: an all-zero `tm` is a valid value; `localtime_r` fills it and touches nothing
    // else (unlike `localtime`, it uses no shared buffer).
    let mut tm: libc::tm = unsafe { std::mem::zeroed() };
    // SAFETY: both pointers are to live locals for the duration of the call.
    let filled = unsafe { libc::localtime_r(&time, &mut tm) };
    if filled.is_null() {
        return None;
    }
    let weekday = u8::try_from((tm.tm_wday + 6) % 7).ok()?;
    let seconds = u64::try_from(tm.tm_hour * 3600 + tm.tm_min * 60 + tm.tm_sec).ok()?;
    Some(LocalNow { weekday, seconds })
}

/// How long ago, in seconds, the schedule's latest time was (0 when it is exactly now);
/// `None` when it is off. Local wall-clock time, so on a day the clocks change it can be an
/// hour out.
pub fn since_due(now: LocalNow, schedule: &ScanSchedule) -> Option<u64> {
    let at = u64::from(schedule.hour) * 3600;
    match schedule.frequency {
        Frequency::Off => None,
        Frequency::Daily => Some((now.seconds + DAY_SECS - at) % DAY_SECS),
        Frequency::Weekly => {
            let days = (u64::from(now.weekday) + 7 - u64::from(schedule.weekday)) % 7;
            Some((days * DAY_SECS + now.seconds + WEEK_SECS - at) % WEEK_SECS)
        }
    }
}

/// When the schedule next runs, in Unix ms; `None` when off.
pub fn next_due_ms(now_ms: u64, now: LocalNow, schedule: &ScanSchedule) -> Option<u64> {
    let since = since_due(now, schedule)?;
    let period = match schedule.frequency {
        Frequency::Weekly => WEEK_SECS,
        _ => DAY_SECS,
    };
    Some(now_ms + (period - since) * 1000)
}

/// What the schedule has done, kept with the schedule it refers to.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Record {
    pub schedule: ScanSchedule,
    /// Times up to this one are dealt with: run, or passed before the schedule was set.
    pub settled_ms: u64,
    /// When this schedule last scanned.
    pub last_scan_ms: Option<u64>,
}

pub fn load(db: &Database) -> Option<Record> {
    let rows = db.settings().ok()?;
    let (_, text) = rows.into_iter().find(|(key, _)| key == KEY)?;
    serde_json::from_str(&text).ok()
}

fn save(db: &Database, record: &Record) -> bool {
    serde_json::to_string(record).is_ok_and(|text| db.set_setting(KEY, &text).is_ok())
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Decision {
    /// Nothing to do yet.
    Wait,
    /// The schedule is new or changed: start counting from now, without scanning.
    Start,
    /// A time has passed since the last one dealt with: scan now.
    Scan,
}

pub fn decide(
    now_ms: u64,
    since_due_secs: Option<u64>,
    record: Option<&Record>,
    schedule: &ScanSchedule,
) -> Decision {
    let Some(since) = since_due_secs else {
        // Off (or the time unknown). Turning a schedule off is a change too: it is recorded,
        // so turning it back on later starts counting afresh instead of catching up.
        return match record {
            Some(record) if record.schedule != *schedule => Decision::Start,
            _ => Decision::Wait,
        };
    };
    match record {
        Some(record) if record.schedule == *schedule => {
            let due_ms = now_ms.saturating_sub(since * 1000);
            if due_ms > record.settled_ms {
                Decision::Scan
            } else {
                Decision::Wait
            }
        }
        _ => Decision::Start,
    }
}

/// When the schedule last scanned and next scans, for Settings.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    pub next_ms: Option<u64>,
    pub last_scan_ms: Option<u64>,
}

pub fn status(db: &Database, schedule: &ScanSchedule) -> Status {
    let now_ms = unix_time_ms();
    let next_ms = local_now(now_ms / 1000).and_then(|now| next_due_ms(now_ms, now, schedule));
    let last_scan_ms = load(db)
        .filter(|record| record.schedule == *schedule)
        .and_then(|record| record.last_scan_ms);
    Status {
        next_ms,
        last_scan_ms,
    }
}

/// What a scheduled scan holds while it runs, or `None` while a quarantine move, restore or
/// delete, or another scan, is running (tried again next check). The quarantine guard is kept
/// until the review has been replaced, so nothing moves under a scan reading it.
fn claim<'a>(
    operations: &'a QuarantineState,
    cleanup: &CleanupState,
) -> Option<(OperationGuard<'a>, Arc<AtomicBool>)> {
    let operation = operations.begin().ok()?;
    let cancel = cleanup.begin_scan().ok()?;
    Some((operation, cancel))
}

/// Checks the schedule once, scanning if a time has passed.
fn check(app: &AppHandle) {
    let history = app.state::<History>();
    let loaded = preferences::load(&history.db);
    // Unreadable settings: the saved schedule isn't known, so nothing runs.
    if loaded.source == "unavailable" {
        return;
    }
    let schedule = loaded.preferences.scan_schedule;
    let now_ms = unix_time_ms();
    let since = local_now(now_ms / 1000).and_then(|now| since_due(now, &schedule));
    let record = load(&history.db);
    match decide(now_ms, since, record.as_ref(), &schedule) {
        Decision::Wait => {}
        Decision::Start => {
            // If this can't be saved, the next check tries again; nothing scans meanwhile.
            let _ = save(
                &history.db,
                &Record {
                    schedule,
                    settled_ms: now_ms,
                    last_scan_ms: None,
                },
            );
        }
        Decision::Scan => {
            let operations = app.state::<QuarantineState>();
            let cleanup = app.state::<CleanupState>();
            let Some((_operation, cancel)) = claim(&operations, &cleanup) else {
                return;
            };
            // Recorded first, so a failing scan isn't retried every minute until its next time.
            let recorded = save(
                &history.db,
                &Record {
                    schedule,
                    settled_ms: now_ms,
                    last_scan_ms: Some(now_ms),
                },
            );
            if recorded {
                let result = run_scan(
                    app,
                    schedule.mode,
                    loaded.preferences.scan_defaults,
                    &cancel,
                    ScanOrigin::Schedule,
                    |_| {},
                );
                if result.is_ok() {
                    // Open windows read the review again; one that missed this reads it on its
                    // next visit to Cleanup.
                    let _ = app.emit(FINISHED_EVENT, ());
                }
            }
            cleanup.end_scan();
        }
    }
}

/// Starts checking the schedule every minute, for as long as Kleari runs.
pub fn start(app: AppHandle) {
    std::thread::spawn(move || loop {
        std::thread::sleep(CHECK);
        check(&app);
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::cleanup::ScanMode;

    const HOUR: u64 = 3600;

    fn schedule(frequency: Frequency, weekday: u8, hour: u8) -> ScanSchedule {
        ScanSchedule {
            frequency,
            weekday,
            hour,
            mode: ScanMode::Standard,
        }
    }

    fn at(weekday: u8, hour: u64, minute: u64) -> LocalNow {
        LocalNow {
            weekday,
            seconds: hour * HOUR + minute * 60,
        }
    }

    fn record(schedule: ScanSchedule, settled_ms: u64) -> Record {
        Record {
            schedule,
            settled_ms,
            last_scan_ms: None,
        }
    }

    #[test]
    fn a_scheduled_scan_keeps_quarantine_operations_out_until_it_ends() {
        let operations = QuarantineState::default();
        let cleanup = CleanupState::default();

        let claimed = claim(&operations, &cleanup).expect("nothing else is running");
        assert!(operations.begin().is_err(), "no move during the scan");

        drop(claimed);
        assert!(operations.begin().is_ok(), "released when the scan ends");
    }

    #[test]
    fn a_scheduled_scan_waits_and_holds_nothing_while_something_else_runs() {
        let operations = QuarantineState::default();
        let cleanup = CleanupState::default();

        let moving = operations.begin().expect("idle");
        assert!(claim(&operations, &cleanup).is_none());
        drop(moving);

        cleanup.begin_scan().expect("idle");
        assert!(claim(&operations, &cleanup).is_none());
        assert!(
            operations.begin().is_ok(),
            "the quarantine guard is not left held"
        );
    }

    #[test]
    fn an_off_schedule_is_never_due() {
        let off = schedule(Frequency::Off, 0, 9);
        assert_eq!(since_due(at(2, 12, 0), &off), None);
        assert_eq!(next_due_ms(1_000, at(2, 12, 0), &off), None);
    }

    #[test]
    fn a_daily_schedule_counts_from_its_hour_today_or_yesterday() {
        let daily = schedule(Frequency::Daily, 0, 9);
        assert_eq!(since_due(at(3, 9, 0), &daily), Some(0));
        assert_eq!(since_due(at(3, 9, 30), &daily), Some(30 * 60));
        assert_eq!(since_due(at(3, 15, 0), &daily), Some(6 * HOUR));
        // Before today's time, the latest was yesterday's.
        assert_eq!(since_due(at(3, 8, 0), &daily), Some(23 * HOUR));
        assert_eq!(since_due(at(3, 0, 0), &daily), Some(15 * HOUR));
    }

    #[test]
    fn a_weekly_schedule_counts_from_its_weekday_and_hour() {
        // Wednesday (2) at 09:00.
        let weekly = schedule(Frequency::Weekly, 2, 9);
        assert_eq!(since_due(at(2, 9, 0), &weekly), Some(0));
        assert_eq!(since_due(at(2, 10, 0), &weekly), Some(HOUR));
        assert_eq!(since_due(at(3, 9, 0), &weekly), Some(DAY_SECS));
        // Tuesday before it: nearly a week since the last one.
        assert_eq!(since_due(at(1, 9, 0), &weekly), Some(6 * DAY_SECS));
        // Wednesday before its hour: a week less an hour.
        assert_eq!(since_due(at(2, 8, 0), &weekly), Some(WEEK_SECS - HOUR));
        // Wraps across the weekend: Sunday (6) is 4 days after Wednesday.
        assert_eq!(since_due(at(6, 9, 0), &weekly), Some(4 * DAY_SECS));
        // Monday (0) schedule seen on Sunday.
        let monday = schedule(Frequency::Weekly, 0, 9);
        assert_eq!(since_due(at(6, 9, 0), &monday), Some(6 * DAY_SECS));
    }

    #[test]
    fn the_next_time_is_a_period_after_the_last() {
        let now_ms = 1_000_000_000;
        let daily = schedule(Frequency::Daily, 0, 9);
        // 15:00: six hours since 09:00, so 18 hours to the next.
        assert_eq!(
            next_due_ms(now_ms, at(3, 15, 0), &daily),
            Some(now_ms + 18 * HOUR * 1000)
        );
        // Exactly due now: the next is a full day away.
        assert_eq!(
            next_due_ms(now_ms, at(3, 9, 0), &daily),
            Some(now_ms + DAY_SECS * 1000)
        );
        let weekly = schedule(Frequency::Weekly, 2, 9);
        assert_eq!(
            next_due_ms(now_ms, at(3, 9, 0), &weekly),
            Some(now_ms + 6 * DAY_SECS * 1000)
        );
        assert_eq!(
            next_due_ms(now_ms, at(2, 8, 0), &weekly),
            Some(now_ms + HOUR * 1000)
        );
    }

    #[test]
    fn a_new_or_changed_schedule_starts_counting_without_scanning() {
        let daily = schedule(Frequency::Daily, 0, 9);
        // Nothing recorded yet.
        assert_eq!(
            decide(10_000_000, Some(HOUR), None, &daily),
            Decision::Start
        );
        // A record for a different schedule (hour changed, then frequency, then mode).
        let old = record(schedule(Frequency::Daily, 0, 8), 0);
        assert_eq!(
            decide(10_000_000, Some(HOUR), Some(&old), &daily),
            Decision::Start
        );
        let weekly = record(schedule(Frequency::Weekly, 0, 9), 0);
        assert_eq!(
            decide(10_000_000, Some(HOUR), Some(&weekly), &daily),
            Decision::Start
        );
        let mut deep = daily;
        deep.mode = ScanMode::Deep;
        assert_eq!(
            decide(10_000_000, Some(HOUR), Some(&record(daily, 0)), &deep),
            Decision::Start
        );
    }

    #[test]
    fn a_time_not_yet_reached_waits() {
        let daily = schedule(Frequency::Daily, 0, 9);
        let now_ms = 100 * DAY_SECS * 1000;
        // The latest time was one hour ago, but it was already settled after that.
        let settled = now_ms - 30 * 60 * 1000;
        assert_eq!(
            decide(now_ms, Some(HOUR), Some(&record(daily, settled)), &daily),
            Decision::Wait
        );
        // A schedule set a moment before its time: the time has not come.
        assert_eq!(
            decide(now_ms, Some(HOUR), Some(&record(daily, now_ms)), &daily),
            Decision::Wait
        );
    }

    #[test]
    fn a_time_that_has_passed_since_the_last_one_dealt_with_scans() {
        let daily = schedule(Frequency::Daily, 0, 9);
        let now_ms = 100 * DAY_SECS * 1000;
        // Due one hour ago; last dealt with a day ago.
        let settled = now_ms - DAY_SECS * 1000;
        assert_eq!(
            decide(now_ms, Some(HOUR), Some(&record(daily, settled)), &daily),
            Decision::Scan
        );
        // Due right now.
        assert_eq!(
            decide(now_ms, Some(0), Some(&record(daily, now_ms - 1)), &daily),
            Decision::Scan
        );
        // A time missed while asleep is caught up once: the same record, still one Scan.
        let long_asleep = now_ms - 5 * DAY_SECS * 1000;
        assert_eq!(
            decide(
                now_ms,
                Some(2 * HOUR),
                Some(&record(daily, long_asleep)),
                &daily
            ),
            Decision::Scan
        );
    }

    #[test]
    fn a_time_that_already_ran_does_not_scan_again() {
        let daily = schedule(Frequency::Daily, 0, 9);
        let now_ms = 100 * DAY_SECS * 1000;
        // Ran at its time (settled exactly when due): not again until the next.
        let due_ms = now_ms - HOUR * 1000;
        assert_eq!(
            decide(now_ms, Some(HOUR), Some(&record(daily, due_ms)), &daily),
            Decision::Wait
        );
        // Settled after it ran, a minute later.
        assert_eq!(
            decide(
                now_ms,
                Some(HOUR),
                Some(&record(daily, due_ms + 60_000)),
                &daily
            ),
            Decision::Wait
        );
    }

    #[test]
    fn turning_a_schedule_off_is_recorded_once_and_then_waits() {
        let off = schedule(Frequency::Off, 0, 9);
        let daily = schedule(Frequency::Daily, 0, 9);
        assert_eq!(decide(1_000, None, None, &off), Decision::Wait);
        // Was daily, now off: a change to record, so turning it on later starts afresh.
        assert_eq!(
            decide(1_000, None, Some(&record(daily, 0)), &off),
            Decision::Start
        );
        assert_eq!(
            decide(1_000, None, Some(&record(off, 0)), &off),
            Decision::Wait
        );
    }

    #[test]
    fn a_weekly_schedule_decides_like_a_daily_one_over_its_longer_period() {
        let weekly = schedule(Frequency::Weekly, 2, 9);
        let now_ms = 100 * WEEK_SECS * 1000;
        let since = since_due(at(3, 9, 0), &weekly);
        assert_eq!(since, Some(DAY_SECS));
        let before = now_ms - 2 * DAY_SECS * 1000;
        assert_eq!(
            decide(now_ms, since, Some(&record(weekly, before)), &weekly),
            Decision::Scan
        );
        let after = now_ms - 12 * HOUR * 1000;
        assert_eq!(
            decide(now_ms, since, Some(&record(weekly, after)), &weekly),
            Decision::Wait
        );
    }
}
