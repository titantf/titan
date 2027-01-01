//! The saved session, read once at the start.

use std::future::Future;
use std::time::Duration;

use super::{store, Session};
use crate::error::AppResult;
use crate::settings::moved_site;
use crate::state::AppState;

/// Waits before the keyring is read again: right after Windows starts it may
/// not answer yet. On macOS each try can show the keychain's question again.
const WAITS: &[Duration] =
    if cfg!(target_os = "macos") { &[] } else { &[Duration::from_secs(1), Duration::from_secs(3)] };

/// Loads the stored session into memory (startup). Never overwrites a
/// session set meanwhile (e.g. by a sign-in completing at launch). `false`
/// when it couldn't be read, so nobody knows whether there is one.
pub async fn restore_session(state: &AppState) -> bool {
    let (restored, readable) = match read(store::get, WAITS).await {
        Ok(Some(raw)) => match serde_json::from_str::<Session>(&raw) {
            Ok(session) => (Some(moved_session(session).await), true),
            Err(_) => {
                log::info!("discarding a stored session without origin binding");
                (None, true)
            }
        },
        Ok(None) => (None, true),
        Err(e) => {
            log::warn!("cannot read session from keyring: {e}");
            (None, false)
        }
    };
    let mut current = state.session.write().await;
    if current.is_none() {
        *current = restored;
    }
    readable
}

/// What `get` answers, asked again after each of `waits` while it fails.
async fn read<T, F: Future<Output = AppResult<T>>>(get: impl Fn() -> F, waits: &[Duration]) -> AppResult<T> {
    for wait in waits {
        match get().await {
            Ok(value) => return Ok(value),
            Err(e) => log::info!("cannot read the saved session yet: {e}"),
        }
        tokio::time::sleep(*wait).await;
    }
    get().await
}

/// A session from a site address that moved belongs to the new address: the
/// same site issued it (#677). Saved again so this happens once.
async fn moved_session(session: Session) -> Session {
    let session = match rebind_moved(&session) {
        Some(moved) => moved,
        None => return session,
    };
    match serde_json::to_string(&session) {
        Ok(json) => {
            if let Err(e) = store::set(json).await {
                log::warn!("cannot save the session for the new site address: {e}");
            }
        }
        Err(e) => log::warn!("cannot save the session for the new site address: {e}"),
    }
    log::info!("the saved session moved to {}", session.origin);
    session
}

pub(super) fn rebind_moved(session: &Session) -> Option<Session> {
    let origin = moved_site(&session.origin)?.to_owned();
    Some(Session { origin, cookie: session.cookie.clone() })
}

#[cfg(test)]
mod tests {
    use std::sync::atomic::{AtomicUsize, Ordering};

    use super::*;
    use crate::error::AppError;

    /// Reads that fail `failures` times first, and how often it was asked.
    async fn tried(failures: usize) -> (Option<&'static str>, usize) {
        let asked = AtomicUsize::new(0);
        let get = || {
            let nth = asked.fetch_add(1, Ordering::SeqCst);
            async move {
                if nth < failures { Err(AppError::invalid("locked")) } else { Ok("session") }
            }
        };
        let answer = read(get, &[Duration::ZERO, Duration::ZERO]).await.ok();
        (answer, asked.load(Ordering::SeqCst))
    }

    #[tokio::test]
    async fn a_keyring_that_is_not_ready_is_asked_again() {
        assert_eq!(tried(0).await, (Some("session"), 1));
        assert_eq!(tried(2).await, (Some("session"), 3));
        assert_eq!(tried(9).await, (None, 3), "then the player hears of it");
    }
}
