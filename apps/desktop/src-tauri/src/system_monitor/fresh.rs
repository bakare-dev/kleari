//! A short freshness cache: windows that ask for the same reading within moments of each other
//! (the popover, the Dashboard and the System page) share one sample instead of each taking
//! their own. The caller holds the sampler's lock, so only one sample is taken at a time.

use std::time::{Duration, Instant};

/// The last value taken and when.
pub struct Fresh<T> {
    last: Option<(Instant, T)>,
    max_age: Duration,
}

impl<T: Clone> Fresh<T> {
    pub const fn new(max_age: Duration) -> Self {
        Self {
            last: None,
            max_age,
        }
    }

    /// The last value, if it is younger than the maximum age at `now`.
    pub fn current(&self, now: Instant) -> Option<T> {
        let (at, value) = self.last.as_ref()?;
        (now.saturating_duration_since(*at) < self.max_age).then(|| value.clone())
    }

    /// Keeps a value sampled at `now`.
    pub fn store(&mut self, now: Instant, value: T) {
        self.last = Some((now, value));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_young_value_is_shared_and_an_old_one_is_resampled() {
        let start = Instant::now();
        let mut fresh = Fresh::new(Duration::from_millis(900));
        let mut taken = 0;
        let mut take = |at: Instant, fresh: &mut Fresh<u32>| {
            fresh.current(at).unwrap_or_else(|| {
                taken += 1;
                fresh.store(at, taken);
                taken
            })
        };
        // The first call samples.
        assert_eq!(take(start, &mut fresh), 1);
        // Within 900 ms the same value is returned.
        assert_eq!(take(start + Duration::from_millis(899), &mut fresh), 1);
        // At 900 ms it is no longer fresh.
        assert_eq!(take(start + Duration::from_millis(900), &mut fresh), 2);
        // The age counts from the new sample.
        assert_eq!(take(start + Duration::from_millis(1_500), &mut fresh), 2);
        assert_eq!(take(start + Duration::from_millis(1_800), &mut fresh), 3);
    }
}
