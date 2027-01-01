//! Forgetting the signed-in session on this PC.

use tauri::{AppHandle, Emitter};

use super::{store, EVENT_AUTH_CHANGED};
use crate::error::AppResult;
use crate::state::{AppState, Session};

/// Drops `asked` from memory; false when another session (or none) is there.
pub(super) async fn drop_session(state: &AppState, asked: &Session) -> bool {
    let mut current = state.session.write().await;
    let same = current.as_ref() == Some(asked);
    if same {
        *current = None;
    }
    same
}

/// Forgets the local session (memory, keyring and the titan.tf page inside
/// the window) and tells the UI.
pub(crate) async fn forget_session(app: &AppHandle, state: &AppState) -> AppResult<()> {
    *state.session.write().await = None;
    forget_account(app, state).await
}

/// The rest of `forget_session`, once the session is out of memory.
pub(super) async fn forget_account(app: &AppHandle, state: &AppState) -> AppResult<()> {
    state.offline.forget_account().await;
    crate::unload::forget_typed(app);
    {
        let mut settings = state.settings.write().await;
        if crate::favorite_sync::leave_behind(&mut settings) {
            if let Err(e) = settings.save(&state.settings_path).await {
                log::warn!("cannot save whose favourites wait: {e}");
            }
        }
    }
    let origin = state.settings.read().await.site_origin();
    crate::site_view::signed_out(app, &origin);
    let deleted = store::delete().await;
    // Also when the keyring failed: nobody is signed in here any more.
    let _ = app.emit(EVENT_AUTH_CHANGED, false);
    deleted
}
