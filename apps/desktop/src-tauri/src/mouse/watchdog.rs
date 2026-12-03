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

use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use std::time::Duration;

#[cfg(target_os = "macos")]
use objc2_core_foundation::{CFRetained, CFRunLoop};

/// How often the watchdog looks.
const TICK: Duration = Duration::from_secs(1);
/// How many looks in a row without a beat mean the input code is stuck.
const MISSED_TICKS: u32 = 5;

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

/// Watches one tap's thread until dropped.
pub struct Watchdog {
    beats: Arc<AtomicU64>,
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
                crate::log::note("watchdog", stalled);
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
        let beats = Arc::new(AtomicU64::new(0));
        let done = Arc::new(AtomicBool::new(false));
        let (seen, finished) = (Arc::clone(&beats), Arc::clone(&done));
        let spawned = std::thread::Builder::new()
            .name("kleari-watchdog".to_owned())
            .spawn(move || {
                let mut stall = Stall::default();
                loop {
                    std::thread::sleep(tick);
                    if finished.load(Ordering::Relaxed) {
                        return;
                    }
                    if stall.observe(seen.load(Ordering::Relaxed)) {
                        return on_stall();
                    }
                    wake();
                }
            });
        if spawned.is_err() {
            // The tap still has its other limits (macOS's own timeout, and each tap's).
            crate::log::note("watchdog", "couldn't start; input is not being watched");
        }
        Self { beats, done }
    }

    /// The watched thread is still turning.
    pub fn beat(&self) {
        self.beats.fetch_add(1, Ordering::Relaxed);
    }
}

impl Drop for Watchdog {
    fn drop(&mut self) {
        self.done.store(true, Ordering::Relaxed);
    }
}

#[cfg(test)]
mod tests {
    use std::sync::mpsc;

    use super::*;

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
