//! Says why a sign-in didn't work.

use tauri::{AppHandle, Emitter, Manager, State};

use super::has_session_for_site;
use super::pending::is_late;
use crate::state::AppState;

/// A sign-in didn't work; why waits ([`take_sign_in_error`]).
const EVENT_AUTH_ERROR: &str = "auth://error";

/// Shows `code` in the window, in front of the browser. The page takes it when
/// it is there: the window may still have to open.
pub fn sign_in_failed(app: &AppHandle, code: &str) {
    let state = app.state::<AppState>();
    if let Ok(mut error) = state.sign_in_error.lock() {
        *error = Some(code.to_owned());
    }
    crate::tray::show_main_window(app);
    let _ = app.emit(EVENT_AUTH_ERROR, ());
}

/// After a link with `link_state` that no sign-in waits for: one that came too
/// late gets an answer (#5398), unless the player is signed in by now.
pub fn link_refused(app: &AppHandle, link_state: &str) {
    if !is_late(&app.state::<AppState>().pending_sign_in, link_state) {
        log::warn!("ignoring a sign-in link that was used or cancelled, or that this app did not start");
        return;
    }
    log::warn!("a sign-in link came too late");
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let signed_in = has_session_for_site(&app.state::<AppState>()).await;
        if !signed_in {
            sign_in_failed(&app, "expired");
        }
    });
}

/// Why the last sign-in didn't work (a short code), once.
#[tauri::command]
pub fn take_sign_in_error(state: State<'_, AppState>) -> Option<String> {
    state.sign_in_error.lock().ok()?.take()
}
