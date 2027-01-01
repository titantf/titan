//! The one sign-in that waits in the browser.

use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use url::Url;

use crate::state::PendingSignIn;

/// How long a sign-in accepts its callback after the browser was opened for it,
/// the last time counts.
pub const SIGN_IN_TTL: Duration = Duration::from_secs(10 * 60);

/// How often Cancel was pressed: a sign-in that turns its code into a session
/// was taken from the slot before (#4124).
static CANCELS: AtomicU32 = AtomicU32::new(0);

pub fn cancels() -> u32 {
    CANCELS.load(Ordering::SeqCst)
}

/// Gives up the sign-in that waits, or is being finished.
pub fn cancel(slot: &Mutex<Option<PendingSignIn>>) {
    CANCELS.fetch_add(1, Ordering::SeqCst);
    if let Ok(mut slot) = slot.lock() {
        if let Some(pending) = slot.as_mut() {
            pending.over = true;
        }
    }
}

/// Makes `pending` the one that waits. Not when Cancel was pressed since
/// `before`, while titan.tf was being asked: no browser opens then.
pub fn begin(slot: &Mutex<Option<PendingSignIn>>, pending: PendingSignIn, before: u32) -> bool {
    let Ok(mut slot) = slot.lock() else { return true };
    if cancels() != before {
        return false;
    }
    *slot = Some(pending);
    true
}

fn waits(pending: &PendingSignIn) -> bool {
    !pending.over && pending.started.elapsed() <= SIGN_IN_TTL
}

/// Whether the sign-in of `state` still accepts its callback.
pub fn waits_for(slot: &Mutex<Option<PendingSignIn>>, state: &str) -> bool {
    slot.lock()
        .is_ok_and(|slot| slot.as_ref().is_some_and(|p| waits(p) && p.state == state))
}

fn constant_time_eq(a: &str, b: &str) -> bool {
    a.len() == b.len() && a.bytes().zip(b.bytes()).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

/// Takes the pending sign-in if `state` matches and it still waits (single use).
pub fn take_pending(slot: &Mutex<Option<PendingSignIn>>, state: &str) -> Option<PendingSignIn> {
    let mut slot = slot.lock().ok()?;
    let pending = slot.as_mut().filter(|p| waits(p) && constant_time_eq(&p.state, state))?;
    pending.over = true;
    Some(pending.clone())
}

/// Whether a link that `take_pending` refused came too late (#5398): its
/// sign-in ran out of time, or the launcher restarted since. Not while another
/// one waits or is being finished, nor for one that was used or cancelled.
pub fn is_late(slot: &Mutex<Option<PendingSignIn>>, state: &str) -> bool {
    slot.lock().is_ok_and(|slot| {
        slot.as_ref()
            .is_none_or(|p| p.started.elapsed() > SIGN_IN_TTL && !(p.over && constant_time_eq(&p.state, state)))
    })
}

/// The page of the sign-in that already waits for `origin`, which gets its full
/// time again (#5397). Opened again, so the first tab stays good too (#3893);
/// `None` when a new one has to start.
pub fn waiting_url(slot: &Mutex<Option<PendingSignIn>>, origin: &str) -> Option<Url> {
    let mut slot = slot.lock().ok()?;
    let pending = slot.as_mut().filter(|p| waits(p) && p.origin == origin)?;
    pending.started = Instant::now();
    Some(pending.url.clone())
}
