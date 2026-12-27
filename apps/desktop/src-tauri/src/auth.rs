//! Sign in with Steam via the website + `titan-desktop://auth` deep link,
//! using a one-time code bound to this app (PKCE, RFC 7636 / RFC 8252).
//!
//! 1. `start_sign_in` creates a random `state` and a PKCE verifier (kept in
//!    memory) and opens `${site}/api/auth/steam/sign-in?callbackURL=
//!    titan-desktop://auth?state=<state>&codeChallenge=S256(verifier)`.
//! 2. After Steam OpenID the server redirects to
//!    `titan-desktop://auth?state=<state>&code=<one-time code>` — no session
//!    in the URL, so whoever else sees the link (other apps claiming the
//!    scheme, process lists, browser history) gets nothing usable.
//! 3. Links are ignored unless `state` matches the sign-in this app started.
//!    The app POSTs `{code, codeVerifier}` to `/api/auth/steam/desktop/
//!    exchange` and keeps only the session cookie pair(s) from the response,
//!    stored in the OS keyring together with the origin that issued them.
//!
//! A portable launcher (#961) registers no link: the code comes back to a
//! loopback address instead (`loopback`), and the session is kept in its
//! own folder (`store`).

mod loopback;
mod store;

use std::time::{Duration, Instant};

use base64::Engine;
use reqwest::header::SET_COOKIE;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_opener::OpenerExt;

use crate::api;
use crate::error::{AppError, AppResult};
use crate::offline::{check_now, Keep, Reach};
use crate::settings::moved_site;
use crate::state::{AppState, PendingSignIn, Session};

pub const DEEP_LINK_SCHEME: &str = "titan-desktop";
/// Origin sent on API POSTs; matches the server's pinned trusted origin.
pub const DEEP_LINK_ORIGIN: &str = "titan-desktop://auth";
const CALLBACK_URL: &str = "titan-desktop://auth";
const EXCHANGE_PATH: &str = "/auth/steam/desktop/exchange";
/// How long a started sign-in accepts its callback.
const SIGN_IN_TTL: Duration = Duration::from_secs(10 * 60);
/// How long titan.tf gets to turn the code into a session (#2473).
const EXCHANGE_LIMIT: Duration = Duration::from_secs(20);

pub const EVENT_AUTH_CHANGED: &str = "auth://changed";
pub const EVENT_AUTH_ERROR: &str = "auth://error";

/// Extracts `name=value` pairs of Better Auth session cookies from a
/// (possibly comma-joined) `Set-Cookie` header value.
pub fn parse_session_cookies(set_cookie: &str) -> Option<String> {
    let mut pairs: Vec<String> = Vec::new();
    for part in set_cookie.split([';', ',']) {
        let Some((name, value)) = part.trim().split_once('=') else {
            continue;
        };
        let name = name.trim();
        let value = value.trim();
        let is_session = name.ends_with(".session_token") || name.ends_with(".session_data");
        let valid = !value.is_empty()
            && value
                .bytes()
                .all(|b| b.is_ascii_graphic() && b != b';' && b != b',' && b != b'"');
        if is_session && valid && !pairs.iter().any(|p| p.starts_with(&format!("{name}="))) {
            pairs.push(format!("{name}={value}"));
        }
    }
    pairs
        .iter()
        .any(|p| p.contains(".session_token="))
        .then(|| pairs.join("; "))
}

#[derive(Debug, PartialEq, Eq)]
pub enum DeepLinkAuth {
    /// Successful sign-in: one-time code to exchange.
    Code { state: String, code: String },
    /// Sign-in failed on the server (`error` is a short code).
    Error { state: String, code: String },
    Ignored,
}

fn is_token(value: &str, min: usize, max: usize) -> bool {
    (min..=max).contains(&value.len()) && value.bytes().all(|b| b.is_ascii_alphanumeric())
}

/// Interprets a `titan-desktop://auth?state=…&code=…` URL. Links without a
/// well-formed `state` are ignored (they can't belong to our sign-in).
pub fn parse_auth_deep_link(raw: &str) -> DeepLinkAuth {
    let Ok(url) = url::Url::parse(raw) else {
        return DeepLinkAuth::Ignored;
    };
    if url.scheme() != DEEP_LINK_SCHEME || url.host_str() != Some("auth") {
        return DeepLinkAuth::Ignored;
    }
    let (mut state, mut code, mut error) = (None, None, None);
    for (key, value) in url.query_pairs() {
        match key.as_ref() {
            "state" => state = Some(value.into_owned()),
            "code" => code = Some(value.into_owned()),
            "error" => error = Some(value.into_owned()),
            _ => {}
        }
    }
    let Some(state) = state.filter(|s| is_token(s, 32, 64)) else {
        return DeepLinkAuth::Ignored;
    };
    if let Some(error) = error {
        let ok = !error.is_empty()
            && error.len() <= 64
            && error.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_');
        let code = if ok { error.to_ascii_lowercase() } else { "unknown".to_owned() };
        return DeepLinkAuth::Error { state, code };
    }
    match code.filter(|c| is_token(c, 32, 128)) {
        Some(code) => DeepLinkAuth::Code { state, code },
        None => DeepLinkAuth::Error {
            state,
            code: "missing_code".into(),
        },
    }
}

fn constant_time_eq(a: &str, b: &str) -> bool {
    a.len() == b.len() && a.bytes().zip(b.bytes()).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

/// Takes the pending sign-in if `state` matches and it hasn't expired
/// (single use either way once matched).
pub fn take_pending(slot: &std::sync::Mutex<Option<PendingSignIn>>, state: &str) -> Option<PendingSignIn> {
    let mut slot = slot.lock().ok()?;
    let matches = slot.as_ref().is_some_and(|p| constant_time_eq(&p.state, state));
    if !matches {
        return None;
    }
    let pending = slot.take()?;
    (pending.started.elapsed() <= SIGN_IN_TTL).then_some(pending)
}

fn random_bytes<const N: usize>() -> AppResult<[u8; N]> {
    let mut bytes = [0u8; N];
    getrandom::fill(&mut bytes).map_err(|e| AppError::invalid(format!("no secure randomness: {e}")))?;
    Ok(bytes)
}

fn b64(bytes: &[u8]) -> String {
    base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(bytes)
}

/// PKCE S256 challenge of a verifier.
pub fn code_challenge(verifier: &str) -> String {
    b64(&Sha256::digest(verifier.as_bytes()))
}

/// Loads the stored session into memory (startup). Never overwrites a
/// session set meanwhile (e.g. by a sign-in completing at launch).
pub async fn restore_session(state: &AppState) {
    let restored = match store::get().await {
        Ok(Some(raw)) => match serde_json::from_str::<Session>(&raw) {
            Ok(session) => Some(moved_session(session).await),
            Err(_) => {
                log::info!("discarding a stored session without origin binding");
                None
            }
        },
        Ok(None) => None,
        Err(e) => {
            log::warn!("cannot read session from keyring: {e}");
            None
        }
    };
    let mut current = state.session.write().await;
    if current.is_none() {
        *current = restored;
    }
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

fn rebind_moved(session: &Session) -> Option<Session> {
    let origin = moved_site(&session.origin)?.to_owned();
    Some(Session { origin, cookie: session.cookie.clone() })
}

/// The session, when it belongs to the configured site.
async fn session_for_site(state: &AppState) -> Option<Session> {
    let origin = state.settings.read().await.site_origin();
    state.session.read().await.clone().filter(|session| session.origin == origin)
}

pub(crate) async fn has_session_for_site(state: &AppState) -> bool {
    session_for_site(state).await.is_some()
}

/// Ends `session` on titan.tf in the background (best effort), `auto`: with its
/// Auto idle. Nothing on this PC waits for it (#2474).
fn revoke(app: &AppHandle, session: Session, auto: bool) {
    let http = app.state::<AppState>().http.clone();
    tauri::async_runtime::spawn(async move {
        for path in auto.then_some(crate::idle::auto::STOP).into_iter().chain(["/auth/sign-out"]) {
            if let Err(e) = api::post_as(&http, &session, path).await {
                log::warn!("sign-out: titan.tf didn't take {path}: {e}");
            }
        }
    });
}

/// Exchanges the one-time code (+ PKCE verifier) for the session cookie.
async fn exchange_code(state: &AppState, pending: &PendingSignIn, code: &str) -> AppResult<Session> {
    let url = format!("{}/api{EXCHANGE_PATH}", pending.origin);
    let response = state
        .http
        .post(url)
        .timeout(EXCHANGE_LIMIT)
        .header("origin", DEEP_LINK_ORIGIN)
        .json(&serde_json::json!({ "code": code, "codeVerifier": pending.verifier }))
        .send()
        .await?;
    let response = api::check(response).await?;
    let set_cookie = response
        .headers()
        .get_all(SET_COOKIE)
        .iter()
        .filter_map(|v| v.to_str().ok())
        .collect::<Vec<_>>()
        .join(", ");
    let cookie = parse_session_cookies(&set_cookie).ok_or_else(|| AppError::invalid("sign-in returned no session"))?;
    Ok(Session {
        origin: pending.origin.clone(),
        cookie,
    })
}

async fn complete_sign_in(app: &AppHandle, pending: PendingSignIn, code: String) {
    let state = app.state::<AppState>();
    let session = match exchange_code(&state, &pending, &code).await {
        Ok(session) => session,
        Err(e) => {
            log::warn!("sign-in exchange failed: {e}");
            let reason = if e.is_unreachable() { "unreachable" } else { "exchange_failed" };
            let _ = app.emit(EVENT_AUTH_ERROR, reason);
            return;
        }
    };
    let replaced = session_for_site(&state).await;
    let stored = match serde_json::to_string(&session) {
        Ok(json) => store::set(json).await,
        Err(e) => Err(e.into()),
    };
    match stored {
        Ok(()) => {
            *state.session.write().await = Some(session);
            state.offline.forget_account().await;
            log::info!("signed in");
            if let Some(replaced) = replaced {
                revoke(app, replaced, false);
            }
            let _ = app.emit(EVENT_AUTH_CHANGED, true);
            crate::favorite_sync::spawn(app, true);
            crate::account_settings::spawn(app, true);
        }
        Err(e) => {
            log::error!("cannot store session: {e}");
            let _ = app.emit(EVENT_AUTH_ERROR, "keyring");
        }
    }
    crate::tray::show_main_window(app);
}

/// Handles deep links delivered at launch or via single-instance. Only
/// links answering the sign-in this app started are acted on.
pub fn handle_deep_links(app: &AppHandle, urls: Vec<url::Url>) {
    for url in urls {
        let (link_state, outcome) = match parse_auth_deep_link(url.as_str()) {
            DeepLinkAuth::Ignored => {
                // A click on a Windows notification (#1532).
                if crate::notices::open_link(app, &url) {
                    continue;
                }
                log::debug!("ignoring deep link {}", url.scheme());
                continue;
            }
            DeepLinkAuth::Code { state, code } => (state, Ok(code)),
            DeepLinkAuth::Error { state, code } => (state, Err(code)),
        };
        let Some(pending) = take_pending(&app.state::<AppState>().pending_sign_in, &link_state) else {
            log::warn!("ignoring a sign-in link this app did not start (or that expired)");
            continue;
        };
        match outcome {
            Err(code) => {
                log::warn!("sign-in failed: {code}");
                let _ = app.emit(EVENT_AUTH_ERROR, code);
            }
            Ok(code) => {
                let app = app.clone();
                tauri::async_runtime::spawn(async move { complete_sign_in(&app, pending, code).await });
            }
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountUser {
    pub id: String,
    pub name: String,
    pub image: Option<String>,
    pub role: String,
    pub steam_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Account {
    pub user: AccountUser,
    #[serde(default)]
    pub balances: std::collections::BTreeMap<String, f64>,
    #[serde(default)]
    pub unread_notifications: u64,
    #[serde(default)]
    pub plus: bool,
    #[serde(default)]
    pub level: serde_json::Value,
    /// 0 to 1 inside the level; none from an older server.
    #[serde(default)]
    pub level_progress: Option<f64>,
    /// The 16+ question; none from a site that doesn't ask it.
    #[serde(default)]
    pub age: Option<crate::age::AccountAge>,
    /// The zone the player picked on titan.tf ("Asia/Singapore"), for every
    /// time the launcher shows (#960); none when unset or from an older server.
    #[serde(default)]
    pub timezone: Option<String>,
    /// The game server the player is on right now (#758); none when not in a
    /// game or from an older server.
    #[serde(default)]
    pub playing: Option<AccountPlaying>,
    /// The ban that locks the account out of titan.tf (#835); none without one.
    #[serde(default)]
    pub ban: Option<AccountBan>,
    /// The worn hat, frame and backdrop (#1604), as the API sends them; left
    /// out when there are none, so the window looks them up by SteamID64.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub flair: Option<serde_json::Value>,
    /// The Contributor mark (#766), as the API sends it; left out without one.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub contributor: Option<serde_json::Value>,
    /// For Titan+ of their own (#1502): `plus` is also true for staff without it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub profile: Option<AccountProfile>,
    /// Staff only (#484): the role behind the second step; none for a player.
    #[serde(default)]
    pub two_step: Option<AccountTwoStep>,
}

/// The part of `Account.profile` the launcher shows.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountProfile {
    #[serde(default)]
    pub plus_until: Option<String>,
}

/// The part of `Account.twoStep` the launcher shows.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountTwoStep {
    pub role: String,
}

/// `Account.ban`, as titan.tf sends it.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct AccountBan {
    pub created_at: String,
    /// None while permanent.
    pub expires_at: Option<String>,
    pub id: String,
    pub permanent: bool,
    pub reason: String,
}

/// `Account.playing`: the server's address, region prefix and name.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountPlaying {
    #[serde(default)]
    pub address: String,
    #[serde(default)]
    pub country: String,
    pub server: String,
}

#[tauri::command]
pub async fn start_sign_in(app: AppHandle, state: State<'_, AppState>) -> AppResult<()> {
    // Better a message here than a browser tab that can't load.
    if check_now(&app, &state).await.state != Reach::Online {
        return Err(AppError::Offline);
    }
    let settings = state.settings().await;
    let origin = settings.site_origin();
    let verifier = b64(&random_bytes::<32>()?);
    let link_state = hex::encode(random_bytes::<16>()?);
    let listener = if crate::portable::is_portable() { Some(loopback::bind().await?) } else { None };
    let callback = listener.as_ref().map_or_else(|| CALLBACK_URL.to_owned(), |l| loopback::callback_url(l.port));
    let mut url = url::Url::parse(&settings.api_url("/auth/steam/sign-in")).map_err(|e| AppError::invalid(e.to_string()))?;
    url.query_pairs_mut()
        .append_pair("callbackURL", &format!("{callback}?state={link_state}"))
        .append_pair("codeChallenge", &code_challenge(&verifier))
        .append_pair("codeChallengeMethod", "S256");
    if let Ok(mut slot) = state.pending_sign_in.lock() {
        *slot = Some(PendingSignIn {
            state: link_state.clone(),
            verifier,
            origin,
            started: Instant::now(),
        });
    }
    if let Some(listener) = listener {
        loopback::spawn(app.clone(), listener, link_state);
    }
    app.opener()
        .open_url(url.as_str(), None::<&str>)
        .map_err(|e| AppError::open("your browser", e))
}

/// Drops the sign-in waiting in the browser: a link for it is ignored after.
#[tauri::command]
pub fn cancel_sign_in(state: State<'_, AppState>) {
    if let Ok(mut slot) = state.pending_sign_in.lock() {
        *slot = None;
    }
}

/// The signed-in account, or `null` when signed out / the session expired
/// (or belongs to a different site than the configured one). While titan.tf
/// can't be reached: what it last answered (#1380).
#[tauri::command]
pub async fn get_account(app: AppHandle, state: State<'_, AppState>) -> AppResult<Option<Account>> {
    if !has_session_for_site(&state).await {
        return Ok(None);
    }
    match api::get_kept::<Account>(&state, "/core/me", api::MAX_JSON_BYTES, Keep::Account).await {
        Ok(kept) => Ok(Some(kept.value)),
        Err(AppError::Api { status: 401, .. }) => {
            // Signed out on another device: the window's titan.tf page and what
            // the UI holds of the account go too.
            forget_session(&app, &state).await?;
            Ok(None)
        }
        Err(e) => Err(e),
    }
}

/// Forgets the local session (memory, keyring and the titan.tf page inside
/// the window) and tells the UI.
pub(crate) async fn forget_session(app: &AppHandle, state: &AppState) -> AppResult<()> {
    *state.session.write().await = None;
    state.offline.forget_account().await;
    let origin = state.settings.read().await.site_origin();
    crate::site_view::signed_out(app, &origin);
    store::delete().await?;
    let _ = app.emit(EVENT_AUTH_CHANGED, false);
    Ok(())
}

#[tauri::command]
pub async fn sign_out(app: AppHandle, state: State<'_, AppState>) -> AppResult<()> {
    let session = session_for_site(&state).await;
    let auto = session.is_some() && crate::idle::auto::leave();
    let forgotten = forget_session(&app, &state).await;
    if let Some(session) = session {
        revoke(&app, session, auto);
    }
    forgotten
}

#[cfg(test)]
mod tests;
