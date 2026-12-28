//! The one sign-in that waits in the browser.

use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::Mutex;
use std::time::Duration;

use url::Url;

use crate::state::PendingSignIn;

/// How long a started sign-in accepts its callback.
pub const SIGN_IN_TTL: Duration = Duration::from_secs(10 * 60);
/// Until this age "Open browser again" opens the same sign-in: enough time is
/// left to finish it.
const REOPEN_FOR: Duration = Duration::from_secs(5 * 60);

/// How often Cancel was pressed: one that turns its code into a session by
/// then isn't in the slot any more (#4124).
static CANCELS: AtomicU32 = AtomicU32::new(0);

pub fn cancels() -> u32 {
    CANCELS.load(Ordering::SeqCst)
}

/// Gives up the sign-in that waits, or is being finished.
pub fn cancel(slot: &Mutex<Option<PendingSignIn>>) {
    CANCELS.fetch_add(1, Ordering::SeqCst);
    if let Ok(mut slot) = slot.lock() {
        *slot = None;
    }
}

fn constant_time_eq(a: &str, b: &str) -> bool {
    a.len() == b.len() && a.bytes().zip(b.bytes()).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

/// Takes the pending sign-in if `state` matches and it hasn't expired
/// (single use either way once matched).
pub fn take_pending(slot: &Mutex<Option<PendingSignIn>>, state: &str) -> Option<PendingSignIn> {
    let mut slot = slot.lock().ok()?;
    let matches = slot.as_ref().is_some_and(|p| constant_time_eq(&p.state, state));
    if !matches {
        return None;
    }
    let pending = slot.take()?;
    (pending.started.elapsed() <= SIGN_IN_TTL).then_some(pending)
}

/// The page of the sign-in that already waits for `origin`. Opened again, so the
/// first tab stays good too (#3893); `None` when a new one has to start.
pub fn waiting_url(slot: &Mutex<Option<PendingSignIn>>, origin: &str) -> Option<Url> {
    let slot = slot.lock().ok()?;
    slot.as_ref()
        .filter(|p| p.origin == origin && p.started.elapsed() < REOPEN_FOR)
        .map(|p| p.url.clone())
}
