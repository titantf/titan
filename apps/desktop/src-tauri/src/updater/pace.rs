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

/// Launchers that saw titan.tf come back look within this time.
const BACK_WITHIN: Duration = Duration::from_secs(60);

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

/// What a failed check or download ends in: for the background loop always a
/// failure, so that it tries again soon, and for the screen (the second one)
/// only while no older update waits for the restart: that one stays ready.
pub fn after_failure(waiting: bool, message: &str) -> (Phase, Option<Phase>) {
    let failed = Phase::Error { message: message.to_owned() };
    let shown = (!waiting).then(|| failed.clone());
    (failed, shown)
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

/// `wait` and up to half of it more. `spread` (0 to 1) differs for each
/// launcher, so that they don't all ask at the same moment.
pub fn spread_out(wait: Duration, spread: f64) -> Duration {
    wait.mul_f64(1.0 + 0.5 * spread.clamp(0.0, 1.0))
}

/// The wait before the check once titan.tf is back after an outage, which every
/// launcher notices at about the same time.
pub fn after_outage(spread: f64) -> Duration {
    BACK_WITHIN.mul_f64(spread.clamp(0.0, 1.0))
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

    /// #6210: the older update stays ready on screen, and the newer one was
    /// tried again only 6 hours later.
    #[test]
    fn a_failure_behind_an_update_that_waits_is_tried_again_soon_too() {
        let (ended, shown) = after_failure(true, "cut");
        assert_eq!(shown, None);
        let failures = count_failures(0, Some(&ended));
        assert_eq!(next_check(failures, false), RETRY_AFTER[0]);
        assert_eq!(next_check(count_failures(failures, Some(&ended)), false), RETRY_AFTER[1]);
        let (ended, shown) = after_failure(false, "cut");
        assert_eq!(shown, Some(ended));
    }

    #[test]
    fn launchers_do_not_come_back_at_the_same_moment() {
        let minute = Duration::from_secs(60);
        assert_eq!(spread_out(minute, 0.0), minute);
        assert_eq!(spread_out(minute, 1.0), Duration::from_secs(90));
        assert_eq!(after_outage(0.0), Duration::ZERO);
        assert_eq!(after_outage(0.5), Duration::from_secs(30));
        assert_eq!(after_outage(7.0), BACK_WITHIN);
    }
}
