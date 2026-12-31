//! When Auto asks titan.tf again.

use std::time::{Duration, SystemTime, UNIX_EPOCH};

/// `AUTO_SEED_MIN_ASK_SECONDS`: never asked more often.
pub const MIN_ASK: Duration = Duration::from_secs(60);
/// titan.tf takes the account back after 10 minutes without a question.
const MAX_ASK: Duration = Duration::from_secs(8 * 60);

/// Seconds since 1970 of the API's times ("2026-12-23T14:00:00.000Z").
fn unix_seconds(iso: &str) -> Option<i64> {
    let (date, time) = iso.strip_suffix('Z')?.split_once('T')?;
    let numbers = |text: &str, mark: char| -> Option<[i64; 3]> {
        let parts: Vec<i64> = text.split(mark).map(|part| part.parse().ok()).collect::<Option<_>>()?;
        parts.try_into().ok()
    };
    let [year, month, day] = numbers(date, '-')?;
    let [hour, minute, second] = numbers(time.split('.').next()?, ':')?;
    if !(1970..=9999).contains(&year) || !(1..=12).contains(&month) || !(1..=31).contains(&day) {
        return None;
    }
    // Years that start in March, so the leap day comes last.
    let year = if month <= 2 { year - 1 } else { year };
    let day_of_year = (153 * ((month + 9) % 12) + 2) / 5 + day - 1;
    let days = year * 365 + year / 4 - year / 100 + year / 400 + day_of_year - 719_468;
    Some(days * 86_400 + hour * 3600 + minute * 60 + second)
}

/// How long until the next question. A PC with a wrong clock still asks
/// between [`MIN_ASK`] and [`MAX_ASK`].
pub fn wait_until(check_again_at: &str, now: SystemTime) -> Duration {
    let now = now.duration_since(UNIX_EPOCH).map_or(0, |since| since.as_secs());
    unix_seconds(check_again_at)
        .and_then(|at| u64::try_from(at).ok())
        .map_or(MIN_ASK, |at| Duration::from_secs(at.saturating_sub(now)))
        .clamp(MIN_ASK, MAX_ASK)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_apis_times() {
        assert_eq!(unix_seconds("1970-01-01T00:00:00Z"), Some(0));
        assert_eq!(unix_seconds("2024-02-29T12:00:00.000Z"), Some(1_709_208_000));
        assert_eq!(unix_seconds("2026-12-23T14:00:00.123Z"), Some(1_798_034_400));
        for bad in ["", "soon", "2026-12-23", "2026-13-01T00:00:00Z", "2026-12-23T14:00Z", "2026-12-23T14:00:00+08:00"] {
            assert_eq!(unix_seconds(bad), None, "{bad}");
        }
    }

    #[test]
    fn asks_again_when_told_within_its_limits() {
        let at = |seconds: u64| UNIX_EPOCH + Duration::from_secs(1_798_034_400 - seconds);
        let wait = |now| wait_until("2026-12-23T14:00:00.000Z", now);
        assert_eq!(wait(at(120)), Duration::from_secs(120));
        assert_eq!(wait(at(5)), MIN_ASK);
        assert_eq!(wait(at(3600)), MAX_ASK);
        assert_eq!(wait(at(0) + Duration::from_secs(900)), MIN_ASK, "a clock that is ahead");
        assert_eq!(wait_until("soon", at(0)), MIN_ASK);
    }
}
