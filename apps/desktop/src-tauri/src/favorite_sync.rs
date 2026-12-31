//! Favourite servers on the player's titan.tf account (issue #574), the same
//! list as the stars on the website:
//!
//! - `GET /api/servers/favorites` → `{ items: [{ serverId, address, name }] }`
//! - `PUT /api/servers/:id/favorite` with `{ favorited }`
//!
//! Signed in, the account is the one source of truth and `settings.favorites`
//! is its copy on this PC: for the tray's Quick connect and for when titan.tf
//! can't be reached. A change made here is kept in `favorites_pending` until
//! the account has saved it, so nothing is lost offline. The first sign-in
//! adds the favourites of this PC to the account. Signed out, the list stays
//! on this PC.

use std::time::{Duration, Instant};

use reqwest::Method;
use serde::{Deserialize, Serialize};
use serde_json::json;
use tauri::{AppHandle, Emitter, Manager};
use tokio::sync::{Mutex, MutexGuard};

use crate::api;
use crate::auth::has_session_for_site;
use crate::error::{AppError, AppResult};
use crate::favorites::{heal_settings, validate_server_id, EVENT_FAVORITES_CHANGED};
use crate::settings::{FavoriteServer, Settings};
use crate::state::AppState;

const PATH: &str = "/servers/favorites";
/// Window focus and server list refreshes ask at most this often.
const MIN_INTERVAL: Duration = Duration::from_secs(15);

/// A favourite added or removed here that the account has not saved yet.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FavoriteChange {
    pub server_id: String,
    pub favorited: bool,
    /// Made while its account was signed in, which has signed out since: no
    /// other account gets it.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub left_behind: bool,
}

/// One sync at a time; remembers whose session it last asked about.
#[derive(Debug, Default)]
pub struct SyncSlot {
    /// (session cookie, `user.id`)
    user: Option<(String, String)>,
    pub(crate) last: Option<Instant>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountFavorite {
    server_id: String,
    address: String,
    #[serde(default)]
    name: String,
}

#[derive(Deserialize)]
struct AccountFavorites {
    items: Vec<AccountFavorite>,
}

#[derive(Deserialize)]
struct Me {
    user: MeUser,
}

#[derive(Deserialize)]
struct MeUser {
    id: String,
}

/// Remembers a change for the account; the last one per server counts. A list
/// no account owns yet needs none: its first sync adds every favourite.
pub fn note_change(settings: &mut Settings, server_id: &str, favorited: bool) {
    if settings.favorites_account.is_none() || server_id.is_empty() {
        return;
    }
    settings.favorites_pending.retain(|c| c.server_id != server_id);
    settings.favorites_pending.push(FavoriteChange {
        server_id: server_id.to_owned(),
        favorited,
        left_behind: false,
    });
}

/// The account signed out: what it has not saved yet waits for that account.
/// False when nothing changed.
pub fn leave_behind(settings: &mut Settings) -> bool {
    let mut changed = false;
    for change in &mut settings.favorites_pending {
        changed |= !change.left_behind;
        change.left_behind = true;
    }
    changed
}

/// Makes the saved list the copy of `user_id`'s favourites. A list that was
/// only on this PC is added to the account; another account's copy is not,
/// only what was starred here since it signed out.
pub fn adopt(settings: &mut Settings, user_id: &str) {
    match settings.favorites_account.as_deref() {
        Some(owner) if owner == user_id => return,
        None => {
            settings.favorites_pending = settings
                .favorites
                .iter()
                .filter(|f| !f.server_id.is_empty())
                .map(|f| FavoriteChange {
                    server_id: f.server_id.clone(),
                    favorited: true,
                    left_behind: false,
                })
                .collect();
        }
        Some(_) => {
            settings.favorites_pending.retain(|c| c.favorited && !c.left_behind);
            let pending = &settings.favorites_pending;
            settings
                .favorites
                .retain(|f| f.server_id.is_empty() || pending.iter().any(|c| c.server_id == f.server_id));
        }
    }
    settings.favorites_account = Some(user_id.to_owned());
}

/// The account's list with the changes it has not saved yet on top. Keeps the
/// order on this PC; new ones go last, oldest first. A favourite without a
/// server id (no titan.tf server matches it) can only live here: it stays.
pub fn merged(account: &[AccountFavorite], settings: &Settings) -> Vec<FavoriteServer> {
    let pending = |id: &str| {
        settings
            .favorites_pending
            .iter()
            .find(|c| c.server_id == id)
            .map(|c| c.favorited)
    };
    let on_account = |id: &str| account.iter().any(|a| a.server_id == id);
    let keep = |id: &str| pending(id).unwrap_or_else(|| on_account(id));
    let mut list: Vec<FavoriteServer> = settings
        .favorites
        .iter()
        .filter(|f| f.server_id.is_empty() || keep(&f.server_id))
        .cloned()
        .collect();
    for item in account.iter().rev() {
        if !keep(&item.server_id) || list.iter().any(|f| f.server_id == item.server_id) {
            continue;
        }
        let Ok(favorite) = FavoriteServer::new(&item.address, &item.name, &item.server_id) else {
            continue;
        };
        match list.iter_mut().find(|f| f.server_id.is_empty() && f.address == favorite.address) {
            Some(same) => same.server_id = favorite.server_id,
            None => list.push(favorite),
        }
    }
    list
}

/// What titan.tf refuses every change with until the player answered "Are you 16
/// or older", or while a ban lasts.
const NOT_YET: [&str; 2] = ["AGE_CONFIRMATION_REQUIRED", "BANNED"];

/// The account said no for good (the server is gone, the list is full): asking
/// again can't help. Signed out, throttled or down: the change waits, and so it
/// does while the account has to answer its age or is banned (#3892).
pub(crate) fn is_refusal(error: &AppError) -> bool {
    match error {
        AppError::Api { status: 401 | 408 | 429, .. } => false,
        AppError::Api { status: 400..=499, code, .. } => !NOT_YET.contains(&code.as_str()),
        _ => false,
    }
}

/// Drops a change that is settled, unless a newer one took its place. A
/// refused new favourite also leaves the list.
fn settle(settings: &mut Settings, change: &FavoriteChange, refused: bool) {
    let before = settings.favorites_pending.len();
    settings.favorites_pending.retain(|c| c != change);
    let current = settings.favorites_pending.len() != before;
    if current && refused && change.favorited {
        settings.favorites.retain(|f| f.server_id != change.server_id);
    }
}

async fn cookie(state: &AppState) -> Option<String> {
    state.session.read().await.as_ref().map(|s| s.cookie.clone())
}

/// The signed-in player's id, asked once per session.
pub(crate) async fn user_id(state: &AppState, slot: &mut SyncSlot) -> AppResult<String> {
    let cookie = cookie(state).await.ok_or(AppError::NotSignedIn)?;
    if let Some((known, id)) = &slot.user {
        if *known == cookie {
            return Ok(id.clone());
        }
    }
    let me: Me = api::get_json_limited(state, "/core/me", api::MAX_JSON_BYTES).await?;
    slot.user = Some((cookie, me.user.id.clone()));
    Ok(me.user.id)
}

/// True while the session is still the one [`user_id`] answered for.
pub(crate) async fn same_session(state: &AppState, slot: &SyncSlot) -> bool {
    cookie(state).await.as_deref() == slot.user.as_ref().map(|(c, _)| c.as_str())
}

/// The turn to sync: with `now` after a running one, else none when one is
/// running or was just done.
pub(crate) async fn claim(slot: &Mutex<SyncSlot>, now: bool) -> Option<MutexGuard<'_, SyncSlot>> {
    if now {
        return Some(slot.lock().await);
    }
    let slot = slot.try_lock().ok()?;
    let recent = slot.last.is_some_and(|at| at.elapsed() < MIN_INTERVAL);
    (!recent).then_some(slot)
}

/// Sends every waiting change. `Ok(Some(_))`: the account refused one.
async fn push_changes(state: &AppState) -> AppResult<Option<AppError>> {
    let mut refused = None;
    let changes = state.settings.read().await.favorites_pending.clone();
    for change in changes {
        let sent = match validate_server_id(&change.server_id) {
            Ok(id) => {
                let body = json!({ "favorited": change.favorited });
                let path = format!("/servers/{id}/favorite");
                api::send(state, Method::PUT, &path, Some(&body), &api::new_idempotency_key()).await
            }
            Err(e) => Err(e),
        };
        match sent {
            Ok(()) => settle(&mut *state.settings.write().await, &change, false),
            Err(e) if is_refusal(&e) || matches!(e, AppError::Invalid(_)) => {
                log::warn!("favourite {} refused: {e}", change.server_id);
                settle(&mut *state.settings.write().await, &change, true);
                refused = Some(e);
            }
            Err(e) => return Err(e),
        }
    }
    Ok(refused)
}

/// Brings the account and this PC in line; does nothing signed out. With
/// `now` it waits for a running sync and always asks, else it may skip.
/// Returns an error when the account can't be reached or refused a change (a
/// refused favourite is already off the list again).
async fn sync_state(state: &AppState, now: bool) -> AppResult<()> {
    if !has_session_for_site(state).await {
        return Ok(());
    }
    let Some(mut slot) = claim(&state.favorites_sync, now).await else {
        return Ok(());
    };
    slot.last = Some(Instant::now());
    let user = user_id(state, &mut slot).await?;

    // Favourites saved by address get their server id first, so that the
    // account can take them too.
    let (adopted, missing_ids) = {
        let settings = state.settings.read().await;
        (
            settings.favorites_account.as_deref() == Some(user.as_str()),
            settings.favorites.iter().any(|f| f.server_id.is_empty()),
        )
    };
    if !adopted && missing_ids {
        let servers = crate::launcher::fetch_servers(state).await?;
        heal_settings(&mut *state.settings.write().await, &servers);
    }

    adopt(&mut *state.settings.write().await, &user);
    let pushed = push_changes(state).await;
    let account = match &pushed {
        Ok(_) => api::get_json_limited::<AccountFavorites>(state, PATH, api::MAX_JSON_BYTES).await.map(Some),
        Err(_) => Ok(None),
    };
    // Signed out or someone else meanwhile: that answer is not theirs.
    let same_session = same_session(state, &slot).await;
    let (account, failed) = match account {
        Ok(account) => (account.filter(|_| same_session), None),
        Err(e) => (None, Some(e)),
    };
    {
        let mut settings = state.settings.write().await;
        if let Some(account) = account {
            settings.favorites = merged(&account.items, &settings);
        }
        settings.save(&state.settings_path).await?;
    }
    match (pushed?, failed) {
        (Some(refused), _) => Err(refused),
        (None, Some(e)) => Err(e),
        (None, None) => Ok(()),
    }
}

/// [`sync_state`], then the tray and the UI when the list looks different.
pub async fn sync(app: &AppHandle, state: &AppState, now: bool) -> AppResult<()> {
    let before = state.settings.read().await.favorites.clone();
    let result = sync_state(state, now).await;
    let favorites = state.settings.read().await.favorites.clone();
    if favorites != before {
        crate::tray::refresh(app, &favorites);
        let _ = app.emit(EVENT_FAVORITES_CHANGED, &favorites);
    }
    result
}

/// [`sync`] after a star was pressed here. Only a refusal is an error for the
/// player: anything else is saved on this PC and sent later.
pub async fn sync_change(app: &AppHandle, state: &AppState) -> AppResult<()> {
    match sync(app, state, true).await {
        Err(e) if is_refusal(&e) => Err(e),
        Err(e) => {
            log::info!("favourite saved here, the account gets it later: {e}");
            Ok(())
        }
        Ok(()) => Ok(()),
    }
}

/// [`sync`] in the background; a failure is only logged (the next one retries).
pub fn spawn(app: &AppHandle, now: bool) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let state = app.state::<AppState>();
        if let Err(e) = sync(&app, &state, now).await {
            log::info!("favourites not synced: {e}");
        }
    });
}

#[cfg(test)]
mod tests;
