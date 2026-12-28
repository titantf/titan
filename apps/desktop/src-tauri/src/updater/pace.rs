//! When the launcher looks for an update, and what it does with the answer.

use std::time::Duration;

use super::Phase;

/// Background checks after the first one.
const CHECK_INTERVAL: Duration = Duration::from_secs(6 * 60 * 60);
/// Waits after a failed check or download, one per failure in a row; then
/// `CHECK_INTERVAL` again, so a lasting fault costs few downloads.
const RETRY_AFTER: [Duration; 4] = [
    Duration::from_secs(60),
    Duration::from_secs(5 * 60),
    Duration::from_secs(15 * 60),
    Duration::from_secs(60 * 60),
];

/// What to do after a check that got an answer.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Next {
    /// What waits for the restart is what titan.tf offers.
    Keep,
    /// The offered version is downloaded.
    Fetch,
    /// This version is the newest: nothing waits any longer.
    Clear,
}

impl Next {
    /// `waiting` is downloaded and waits for the restart, `offered` is the
    /// version titan.tf has for this launcher.
    pub fn after(waiting: Option<&str>, offered: Option<&str>) -> Self {
        match offered {
            None => Self::Clear,
            offered if offered == waiting => Self::Keep,
            Some(_) => Self::Fetch,
        }
    }
}

/// Failures in a row after a check that ended in `phase`. `None` (the player's
/// own check was running) counts as before.
pub fn count_failures(before: usize, phase: Option<&Phase>) -> usize {
    match phase {
        Some(Phase::Error { .. }) => before + 1,
        Some(_) => 0,
        None => before,
    }
}

/// The wait until the next background check. One that found the player's own
/// check running looks again soon: that one may fail.
pub fn next_check(failures: usize, was_busy: bool) -> Duration {
    if was_busy {
        return RETRY_AFTER[0];
    }
    failures
        .checked_sub(1)
        .and_then(|failed| RETRY_AFTER.get(failed).copied())
        .unwrap_or(CHECK_INTERVAL)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_newer_update_takes_the_place_of_the_one_that_waits() {
        assert_eq!(Next::after(Some("0.2.55"), Some("0.2.56")), Next::Fetch);
        assert_eq!(Next::after(Some("0.2.56"), Some("0.2.56")), Next::Keep);
        assert_eq!(Next::after(None, Some("0.2.56")), Next::Fetch);
        assert_eq!(Next::after(Some("0.2.56"), None), Next::Clear);
        assert_eq!(Next::after(None, None), Next::Clear);
    }

    #[test]
    fn a_failed_update_is_tried_again_soon_and_then_less_often() {
        let failed = Phase::Error { message: "cut".into() };
        let mut failures = 0;
        let mut waits = Vec::new();
        for _ in 0..6 {
            failures = count_failures(failures, Some(&failed));
            waits.push(next_check(failures, false).as_secs() / 60);
        }
        assert_eq!(waits, [1, 5, 15, 60, 360, 360]);
        assert_eq!(count_failures(failures, None), failures);
        assert_eq!(count_failures(failures, Some(&Phase::UpToDate)), 0);
        assert_eq!(next_check(0, false), CHECK_INTERVAL);
        assert_eq!(next_check(0, true), RETRY_AFTER[0]);
    }
}
