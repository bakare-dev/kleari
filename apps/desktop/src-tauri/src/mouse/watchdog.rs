//! The last resort while Kleari holds keyboard or mouse events.
//!
//! An active event tap sits in the path of the user's input. Each tap's thread calls `beat`
//! every turn of its run loop, which is also where macOS calls the tap, so a callback or a
//! thread that is stuck stops the beats. A separate thread then ends the process: macOS removes
//! a dead process's taps, which gives the keyboard and mouse back. System shortcuts that were
//! turned off are turned back on at the next launch (`recorder`).
//!
//! It runs only while a tap is on, and wakes once a second. Silence is counted in the
//! watchdog's own wake-ups, not in elapsed time, so sleep or a paused process doesn't look
//! like a stall. At each look it also wakes the tap's run loop, so a healthy thread answers
//! even when macOS has slowed a background app's timers.
//!
//! It is paused while a thread deals with its tap having been switched off: the tap holds no
//! input then, and asking macOS about the permission can take a while. Beats and pauses share
//! one lock with the decision, held until the process has ended, so neither can land between
//! the last look and the exit.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{mpsc, Arc, Mutex, MutexGuard, PoisonError};
use std::time::Duration;

#[cfg(target_os = "macos")]
use objc2_core_foundation::{CFRetained, CFRunLoop};

/// How often the watchdog looks.
const TICK: Duration = Duration::from_secs(1);
/// How many looks in a row without a beat mean the input code is stuck.
const MISSED_TICKS: u32 = 5;
/// How long the log line gets before the process ends without it.
const LOG_WAIT: Duration = Duration::from_millis(500);

/// Runs `write` on its own thread and waits no longer than `wait` for it: the log's lock or
/// the disk may be what is stuck, and the exit must not wait on either.
fn best_effort(wait: Duration, write: impl FnOnce() + Send + 'static) {
    let (written, done) = mpsc::channel();
    // If the thread can't start, the sender is dropped and the wait below ends at once.
    let _ = std::thread::Builder::new().spawn(move || {
        write();
        let _ = written.send(());
    });
    // Written, given up on or never started: the caller goes on either way.
    let _ = done.recv_timeout(wait);
}

/// Counts the looks in a row that saw no new beat.
#[derive(Default)]
struct Stall {
    seen: u64,
    missed: u32,
}

impl Stall {
    /// Takes one look at the beat count; `true` once the silence has lasted too long.
    fn observe(&mut self, beats: u64) -> bool {
        if beats == self.seen {
            self.missed += 1;
        } else {
            self.seen = beats;
            self.missed = 0;
        }
        self.missed >= MISSED_TICKS
    }
}

/// What the watched thread tells the watchdog.
#[derive(Default)]
struct Watched {
    beats: u64,
    paused: bool,
}

fn lock(watched: &Mutex<Watched>) -> MutexGuard<'_, Watched> {
    watched.lock().unwrap_or_else(PoisonError::into_inner)
}

/// Watches one tap's thread until dropped.
pub struct Watchdog {
    watched: Arc<Mutex<Watched>>,
    done: Arc<AtomicBool>,
}

/// A tap thread's run loop, held so the watchdog's thread can wake it.
#[cfg(target_os = "macos")]
struct Wake(CFRetained<CFRunLoop>);

// SAFETY: Core Foundation's run loop functions may be called from any thread, and the only
// one called through this is `CFRunLoopStop`.
#[cfg(target_os = "macos")]
unsafe impl Send for Wake {}

#[cfg(target_os = "macos")]
impl Wake {
    fn wake(&self) {
        self.0.stop();
    }
}

impl Watchdog {
    /// Starts watching, just before a tap on this `run_loop` is switched on. `stalled` names
    /// the tap in the log.
    #[cfg(target_os = "macos")]
    pub fn start(stalled: &'static str, run_loop: CFRetained<CFRunLoop>) -> Self {
        let run_loop = Wake(run_loop);
        // Stopping the loop makes the tap thread's `run_in_mode` return, so it beats if it can.
        Self::start_with(
            TICK,
            move || run_loop.wake(),
            move || {
                best_effort(LOG_WAIT, move || crate::log::note("watchdog", stalled));
                // SAFETY: ends the process at once. `exit` would run exit handlers, which could
                // wait on the very thread that is stuck.
                unsafe { libc::_exit(1) }
            },
        )
    }

    fn start_with(
        tick: Duration,
        wake: impl Fn() + Send + 'static,
        on_stall: impl FnOnce() + Send + 'static,
    ) -> Self {
        let watched = Arc::new(Mutex::new(Watched::default()));
        let done = Arc::new(AtomicBool::new(false));
        let (seen, finished) = (Arc::clone(&watched), Arc::clone(&done));
        let spawned = std::thread::Builder::new()
            .name("kleari-watchdog".to_owned())
            .spawn(move || {
                let mut stall = Stall::default();
                loop {
                    std::thread::sleep(tick);
                    if finished.load(Ordering::Relaxed) {
                        return;
                    }
                    {
                        let now = lock(&seen);
                        if now.paused {
                            stall.missed = 0;
                            continue;
                        }
                        if stall.observe(now.beats) {
                            // Still holding the lock: this look and the exit are one step.
                            return on_stall();
                        }
                    }
                    wake();
                }
            });
        if spawned.is_err() {
            // The tap still has its other limits (macOS's own timeout, and each tap's).
            crate::log::note("watchdog", "couldn't start; input is not being watched");
        }
        Self { watched, done }
    }

    /// The watched thread is still turning.
    pub fn beat(&self) {
        lock(&self.watched).beats += 1;
    }

    /// Stops counting while the tap is switched off, until `resume`.
    pub fn pause(&self) {
        lock(&self.watched).paused = true;
    }

    /// Counts again, from now: call just before switching the tap back on.
    pub fn resume(&self) {
        let mut watched = lock(&self.watched);
        watched.beats += 1;
        watched.paused = false;
    }
}

impl Drop for Watchdog {
    fn drop(&mut self) {
        self.done.store(true, Ordering::Relaxed);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_stuck_log_write_does_not_hold_the_exit_up() {
        let (release, held) = mpsc::channel::<()>();
        let began = std::time::Instant::now();
        // Simulated stall: the write blocks until the test lets it go.
        best_effort(Duration::from_millis(20), move || {
            let _ = held.recv();
        });
        assert!(began.elapsed() < Duration::from_secs(5));
        drop(release);
    }

    #[test]
    fn a_paused_watchdog_reports_nothing_until_it_resumes() {
        let (stalled, reported) = mpsc::channel();
        let watchdog = Watchdog::start_with(
            Duration::from_millis(20),
            || {},
            move || {
                let _ = stalled.send(());
            },
        );
        watchdog.pause();
        assert!(reported
            .recv_timeout(Duration::from_millis(20) * (MISSED_TICKS * 3))
            .is_err());
        watchdog.resume();
        assert!(reported.recv_timeout(Duration::from_secs(5)).is_ok());
    }

    #[test]
    fn a_pause_cannot_land_between_the_decision_and_the_exit() {
        let (deciding, decided) = mpsc::channel();
        let (end, ending) = mpsc::channel::<()>();
        // `on_stall` stands in for the exit: it holds until the test lets it go.
        let watchdog = Watchdog::start_with(
            Duration::from_millis(5),
            || {},
            move || {
                let _ = deciding.send(());
                let _ = ending.recv();
            },
        );
        assert!(decided.recv_timeout(Duration::from_secs(5)).is_ok());
        let (paused, pause_done) = mpsc::channel();
        std::thread::scope(|scope| {
            scope.spawn(|| {
                watchdog.pause();
                let _ = paused.send(());
            });
            assert!(pause_done.recv_timeout(Duration::from_millis(100)).is_err());
            drop(end);
            assert!(pause_done.recv_timeout(Duration::from_secs(5)).is_ok());
        });
    }

    #[test]
    fn only_unbroken_silence_is_a_stall() {
        let mut stall = Stall::default();
        for beats in 1..100 {
            assert!(!stall.observe(beats));
        }
        for _ in 1..MISSED_TICKS {
            assert!(!stall.observe(99));
        }
        // One beat starts the count again.
        assert!(!stall.observe(100));
        for _ in 1..MISSED_TICKS {
            assert!(!stall.observe(100));
        }
        assert!(stall.observe(100));
    }

    /// Simulated stall: the watched side never beats.
    #[test]
    fn a_thread_that_never_beats_is_reported() {
        let (stalled, reported) = mpsc::channel();
        let (woken, wakes) = mpsc::channel();
        let _watchdog = Watchdog::start_with(
            Duration::from_millis(5),
            move || {
                let _ = woken.send(());
            },
            move || {
                let _ = stalled.send(());
            },
        );
        assert!(reported.recv_timeout(Duration::from_secs(5)).is_ok());
        // It was asked to answer at every look before being given up on.
        assert_eq!(wakes.try_iter().count(), MISSED_TICKS as usize - 1);
    }

    #[test]
    fn a_dropped_watchdog_reports_nothing() {
        let (stalled, reported) = mpsc::channel::<()>();
        drop(Watchdog::start_with(
            Duration::from_millis(20),
            || {},
            move || {
                let _ = stalled.send(());
            },
        ));
        // The thread ends without calling it, which drops the sender.
        assert_eq!(
            reported.recv_timeout(Duration::from_secs(5)),
            Err(mpsc::RecvTimeoutError::Disconnected)
        );
    }
}
