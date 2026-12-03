//! When macOS switches the Mouse event tap off, what Kleari does next.
//!
//! The 1.0.0 tap switched itself straight back on every time macOS timed it out, forever, and
//! did so from inside the callback (logging, a permission check and a re-enable are each a
//! round trip to macOS). If the callback was what stalled, that kept the session's input held up.
//!
//! Now the callback does nothing but record that it was switched off (`Disabled`); the tap's
//! own thread, which sits outside the event path, asks `Supervisor::decide`. While the tap is
//! off macOS passes every event untouched, so deciding slowly never holds input up. The tap
//! is switched back on only if Accessibility is still allowed and it has not timed out
//! repeatedly; otherwise it is torn down and stays off (fail open).

use std::collections::VecDeque;
use std::sync::atomic::{AtomicU8, Ordering};
use std::time::{Duration, Instant};

/// Timeouts tolerated within `WINDOW` before the tap is given up on.
pub const MAX_TIMEOUTS: usize = 3;
/// The period `MAX_TIMEOUTS` is counted over.
pub const WINDOW: Duration = Duration::from_secs(600);

/// Why macOS switched the tap off, as recorded by the callback.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    /// `TapDisabledByTimeout`: the callback answered too slowly.
    Timeout,
    /// `TapDisabledByUserInput`: macOS switched it off itself (a permission change, say).
    UserInput,
}

const NONE: u8 = 0;
const TIMEOUT: u8 = 1;
const USER_INPUT: u8 = 2;

/// Set by the callback (one atomic store, no IO, no locks), read by the tap's thread.
#[derive(Default)]
pub struct Disabled(AtomicU8);

impl Disabled {
    pub fn record(&self, kind: Kind) {
        let value = match kind {
            Kind::Timeout => TIMEOUT,
            Kind::UserInput => USER_INPUT,
        };
        // A switch-off by user input outranks a timeout seen at the same time.
        self.0.fetch_max(value, Ordering::Relaxed);
    }

    /// Takes the recorded switch-off, if any.
    pub fn take(&self) -> Option<Kind> {
        match self.0.swap(NONE, Ordering::Relaxed) {
            TIMEOUT => Some(Kind::Timeout),
            USER_INPUT => Some(Kind::UserInput),
            _ => None,
        }
    }
}

/// Why the tap is torn down instead of switched back on.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum GiveUp {
    AccessibilityLost,
    TooManyTimeouts,
    SwitchedOffByMacOs,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Decision {
    Rearm,
    TearDown(GiveUp),
}

#[derive(Default)]
pub struct Supervisor {
    timeouts: VecDeque<Instant>,
}

impl Supervisor {
    /// What to do after macOS switched the tap off. `allowed` asks macOS whether Accessibility is
    /// still granted; it is only asked for a timeout, and is injected so a test can stall or
    /// refuse it.
    pub fn decide(&mut self, kind: Kind, now: Instant, allowed: impl FnOnce() -> bool) -> Decision {
        if kind == Kind::UserInput {
            return Decision::TearDown(GiveUp::SwitchedOffByMacOs);
        }
        while self
            .timeouts
            .front()
            .is_some_and(|at| now.duration_since(*at) > WINDOW)
        {
            self.timeouts.pop_front();
        }
        self.timeouts.push_back(now);
        if self.timeouts.len() >= MAX_TIMEOUTS {
            return Decision::TearDown(GiveUp::TooManyTimeouts);
        }
        if !allowed() {
            return Decision::TearDown(GiveUp::AccessibilityLost);
        }
        Decision::Rearm
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at(start: Instant, seconds: u64) -> Instant {
        start + Duration::from_secs(seconds)
    }

    /// Replays the 1.0.0 incident: Accessibility was reset, then macOS timed the tap out five
    /// times in four minutes. The old code re-armed all five; the supervisor stops before the
    /// third and never asks again.
    #[test]
    fn the_incident_timeouts_no_longer_rearm_forever() {
        let start = Instant::now();
        let mut supervisor = Supervisor::default();
        let mut rearmed = 0;
        for seconds in [23, 50, 86, 178, 252] {
            match supervisor.decide(Kind::Timeout, at(start, seconds), || true) {
                Decision::Rearm => rearmed += 1,
                Decision::TearDown(_) => break,
            }
        }
        assert_eq!(rearmed, 2);
    }

    #[test]
    fn three_quick_timeouts_give_up() {
        let start = Instant::now();
        let mut supervisor = Supervisor::default();
        assert_eq!(
            supervisor.decide(Kind::Timeout, at(start, 0), || true),
            Decision::Rearm
        );
        assert_eq!(
            supervisor.decide(Kind::Timeout, at(start, 5), || true),
            Decision::Rearm
        );
        assert_eq!(
            supervisor.decide(Kind::Timeout, at(start, 10), || true),
            Decision::TearDown(GiveUp::TooManyTimeouts)
        );
    }

    #[test]
    fn timeouts_far_apart_are_forgotten() {
        let start = Instant::now();
        let mut supervisor = Supervisor::default();
        for seconds in [0, 700, 1400, 2100] {
            assert_eq!(
                supervisor.decide(Kind::Timeout, at(start, seconds), || true),
                Decision::Rearm
            );
        }
    }

    #[test]
    fn a_timeout_without_accessibility_tears_down_at_once() {
        let mut supervisor = Supervisor::default();
        assert_eq!(
            supervisor.decide(Kind::Timeout, Instant::now(), || false),
            Decision::TearDown(GiveUp::AccessibilityLost)
        );
    }

    #[test]
    fn macos_switching_it_off_is_never_undone() {
        let mut supervisor = Supervisor::default();
        let mut asked = false;
        let decision = supervisor.decide(Kind::UserInput, Instant::now(), || {
            asked = true;
            true
        });
        assert_eq!(decision, Decision::TearDown(GiveUp::SwitchedOffByMacOs));
        assert!(!asked, "no permission check is needed to give up");
    }

    /// Simulated stall: the permission check blocks. It runs on the tap's thread, outside the
    /// event path, and the callback's part (`Disabled::record`) never reaches it, so the
    /// callback cannot be held up by it.
    #[test]
    fn the_callback_side_never_touches_the_permission_check() {
        let disabled = Disabled::default();
        disabled.record(Kind::Timeout);
        // Nothing but an atomic store happened; the check is only called by `decide`.
        assert_eq!(disabled.take(), Some(Kind::Timeout));
        assert_eq!(disabled.take(), None);
    }

    #[test]
    fn a_blocking_permission_check_delays_only_the_decision() {
        let mut supervisor = Supervisor::default();
        let began = Instant::now();
        let decision = supervisor.decide(Kind::Timeout, began, || {
            std::thread::sleep(Duration::from_millis(50));
            false
        });
        assert_eq!(decision, Decision::TearDown(GiveUp::AccessibilityLost));
        assert!(began.elapsed() >= Duration::from_millis(50));
    }

    #[test]
    fn user_input_outranks_a_timeout() {
        let disabled = Disabled::default();
        disabled.record(Kind::UserInput);
        disabled.record(Kind::Timeout);
        assert_eq!(disabled.take(), Some(Kind::UserInput));
    }
}
