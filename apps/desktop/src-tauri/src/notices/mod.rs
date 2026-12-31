//! Windows notifications for what is new in the bell (#1532), also while the
//! launcher is minimized or in the tray.
//!
//! The page can't do this: in the tray and while TF2 runs it is gone
//! (`unload.rs`). So one task here follows the account for as long as somebody
//! is signed in:
//!
//! - [`stream`] listens to `GET /api/live?launcher=1`, which also tells
//!   titan.tf to keep the browsers on this PC quiet;
//! - on each hint `GET /api/core/notifications/launcher` says what is new.
//!   titan.tf applies the account's switches, quiet hours and hidden private
//!   text, so the words are shown as they come;
//! - [`feed`] picks what to show, one toast per group, and nothing while TF2
//!   runs unless the player wants it;
//! - [`toast`] hands it to Windows, which never gives a toast the focus.
//!
//! A click comes back as `titan-desktop://notice/<key>` or straight from the
//! toast. It shows the window and opens the page in it: the page asks for it
//! with [`take_notice_page`], now or once the window is built again.
//!
//! Signed out or quit: the toasts go. Windows only; elsewhere nothing starts.

pub mod feed;
pub mod settings;
pub mod stream;
pub mod toast;

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};

use serde_json::json;
use tauri::{AppHandle, Emitter, Listener, Manager, State};
use tokio::sync::Notify;

use self::feed::{Answer, Click, Feed, Step};
use self::stream::Signal;
use crate::api;
use crate::error::AppError;
use crate::portable;
use crate::state::{AppState, Session};

/// The page to open waits ([`take_notice_page`]).
pub const EVENT_OPEN: &str = "notices://open";

const ENABLED: bool = cfg!(windows);
const PATH: &str = "/core/notifications/launcher";
const MAX_BODY_BYTES: u64 = 1024 * 1024;
/// How often the notifier looks whether it should run (sign-in and sign-out
/// wake it at once).
const LOOK_EVERY: Duration = Duration::from_secs(60);
/// The bell's own timer, for while there are no live updates.
const POLL: Duration = Duration::from_secs(60);
/// With live updates: a safety net.
const POLL_LIVE: Duration = Duration::from_secs(5 * 60);
/// A server without the route, or one that refused the session.
const NOT_THERE: Duration = Duration::from_secs(5 * 60);
/// Several notifications at once make several hints: one question for all.
const GATHER: Duration = Duration::from_millis(400);
/// A stream that lasted this long was a good one: the next retry is quick.
const STEADY: Duration = Duration::from_secs(10);

/// The notifier's state (managed by Tauri).
#[derive(Default)]
pub struct Notices {
    feed: Mutex<Feed>,
    /// Page of the last click, until the window takes it.
    page: Mutex<Option<String>>,
    /// Counts up when the toasts are taken away. Held while toasts are shown,
    /// so an answer that comes late can't put one back.
    run: Mutex<u64>,
    /// The live stream is connected.
    live: AtomicBool,
    /// Something may be new.
    dirty: Notify,
    /// Signed in, signed out or a setting changed.
    wake: Notify,
}

fn locked<T>(slot: &Mutex<T>) -> MutexGuard<'_, T> {
    slot.lock().unwrap_or_else(PoisonError::into_inner)
}

/// Windows calls take a moment: off the async threads.
async fn blocking<T: Send + 'static>(work: impl FnOnce() -> T + Send + 'static) -> Option<T> {
    tauri::async_runtime::spawn_blocking(work).await.ok()
}

/// Starts the notifier (Windows).
pub fn spawn(app: &AppHandle) {
    if !ENABLED {
        return;
    }
    let handle = app.clone();
    app.listen_any(crate::auth::EVENT_AUTH_CHANGED, move |_| wake(&handle));
    let app = app.clone();
    tauri::async_runtime::spawn(async move { run(&app).await });
}

/// Looks again now whether the notifier should run.
pub fn wake(app: &AppHandle) {
    app.state::<Notices>().wake.notify_one();
}

/// Takes every toast away (signed out, switched off, quitting).
pub fn stop(app: &AppHandle) {
    let Some(notices) = app.try_state::<Notices>().filter(|_| ENABLED) else {
        return;
    };
    let mut run = locked(&notices.run);
    *run += 1;
    *locked(&notices.feed) = Feed::default();
    toast::clear();
}

/// An installed launcher always; a portable one leaves nothing on the PC
/// unless the player wants it (Windows needs a key in the registry).
async fn wanted(state: &AppState) -> bool {
    !portable::is_portable() || state.settings.read().await.windows_notifications
}

/// The session of the site in use.
async fn current_session(state: &AppState) -> Option<Session> {
    let site = state.settings.read().await.site_origin();
    state.session.read().await.clone().filter(|session| session.origin == site)
}

async fn allowed() -> bool {
    blocking(toast::allowed).await.unwrap_or(false)
}

async fn run(app: &AppHandle) {
    let state = app.state::<AppState>();
    let notices = app.state::<Notices>();
    let mut prepared = None;
    // A session titan.tf no longer knows; asked again now and then.
    let mut refused: Option<(Session, Instant)> = None;
    loop {
        let wanted = wanted(&state).await;
        if prepared != Some(wanted) {
            prepared = Some(wanted);
            let app = app.clone();
            blocking(move || {
                if wanted {
                    toast::prepare(&app);
                } else {
                    toast::unregister(&app);
                }
            })
            .await;
        }
        let session = if wanted { current_session(&state).await } else { None };
        let session = session
            .filter(|session| !refused.as_ref().is_some_and(|(old, at)| old == session && at.elapsed() < NOT_THERE));
        let session = match session {
            Some(session) => allowed().await.then_some(session),
            None => None,
        };
        let Some(session) = session else {
            tokio::select! {
                () = notices.wake.notified() => {}
                () = tokio::time::sleep(LOOK_EVERY) => {}
            }
            continue;
        };
        let turned_away = tokio::select! {
            () = listen(&state, &notices) => false,
            () = refresh(app, &session) => true,
            () = until_over(&state, &notices, &session) => false,
        };
        notices.live.store(false, Ordering::Relaxed);
        let handle = app.clone();
        blocking(move || stop(&handle)).await;
        refused = turned_away.then(|| (session, Instant::now()));
    }
}

/// Until the session, Windows' permission or the portable switch is gone.
async fn until_over(state: &AppState, notices: &Notices, session: &Session) {
    loop {
        tokio::select! {
            () = notices.wake.notified() => {}
            () = tokio::time::sleep(LOOK_EVERY) => {}
        }
        if current_session(state).await.as_ref() != Some(session) || !wanted(state).await || !allowed().await {
            return;
        }
    }
}

/// Keeps the live stream open; never ends.
async fn listen(state: &AppState, notices: &Notices) {
    let mut last_id = None;
    let mut failures = 0;
    loop {
        let mut ready: Option<Instant> = None;
        let end = stream::follow(state, &mut last_id, |signal| match signal {
            Signal::Ready { resumed } => {
                ready = Some(Instant::now());
                notices.live.store(true, Ordering::Relaxed);
                if !resumed {
                    notices.dirty.notify_one();
                }
            }
            Signal::Account | Signal::Reset => notices.dirty.notify_one(),
        })
        .await;
        if notices.live.swap(false, Ordering::Relaxed) {
            // Back to the timer.
            notices.dirty.notify_one();
        }
        if ready.is_some_and(|at| at.elapsed() >= STEADY) {
            failures = 0;
        }
        tokio::time::sleep(stream::retry_delay(&end, failures, spread())).await;
        failures += 1;
    }
}

/// Between 0 and 1, different for each launcher.
pub(crate) fn spread() -> f64 {
    let mut bytes = [0u8; 4];
    if getrandom::fill(&mut bytes).is_err() {
        return 0.5;
    }
    f64::from(u32::from_le_bytes(bytes)) / f64::from(u32::MAX)
}

/// Asks what is new, now and whenever something may be, one question at a
/// time. Ends when titan.tf no longer knows the session.
async fn refresh(app: &AppHandle, session: &Session) {
    let state = app.state::<AppState>();
    let notices = app.state::<Notices>();
    let run = *locked(&notices.run);
    loop {
        let shown = blocking({
            let app = app.clone();
            move || shown_ids(&app)
        })
        .await
        .unwrap_or_default();
        let answer = api::get_json_limited::<Answer>(&state, &items_path(&shown), MAX_BODY_BYTES).await;
        let next = match answer {
            Ok(answer) => {
                // Another account signed in while this was on its way.
                if current_session(&state).await.as_ref() == Some(session) {
                    let with_link = !portable::is_portable() || state.settings.read().await.link_handler;
                    let app = app.clone();
                    blocking(move || apply(&app, run, answer, with_link)).await;
                }
                if notices.live.load(Ordering::Relaxed) {
                    POLL_LIVE
                } else {
                    POLL
                }
            }
            Err(AppError::Api { status: 401, .. }) => return,
            Err(AppError::Api { status: 404, .. }) => {
                // The hints of the stream change nothing about that.
                tokio::time::sleep(NOT_THERE).await;
                continue;
            }
            Err(e) => {
                log::debug!("notifications: cannot ask what is new: {e}");
                POLL
            }
        };
        tokio::select! {
            () = notices.dirty.notified() => tokio::time::sleep(GATHER).await,
            () = tokio::time::sleep(next) => {}
        }
    }
}

fn items_path(shown: &[String]) -> String {
    if shown.is_empty() {
        PATH.to_owned()
    } else {
        format!("{PATH}?shown={}", shown.join(","))
    }
}

/// The notifications whose toasts Windows still has.
fn shown_ids(app: &AppHandle) -> Vec<String> {
    let notices = app.state::<Notices>();
    let up = toast::up();
    let mut feed = locked(&notices.feed);
    if let Some(up) = up {
        feed.keep(&up, Instant::now());
        toast::retain(|key| feed.has(key));
    }
    feed.shown_ids()
}

/// TF2 with a window. Idle mode's TF2 has none, so it covers nothing; other
/// games are left to Windows' own do not disturb.
fn game_runs() -> bool {
    crate::steam::running::tf2_running() == Some(true) && crate::idle::observe(true).is_none()
}

fn apply(app: &AppHandle, run: u64, answer: Answer, with_link: bool) {
    let notices = app.state::<Notices>();
    let current = locked(&notices.run);
    if *current != run {
        return;
    }
    let playing = game_runs();
    let steps = locked(&notices.feed).take(answer, playing, Instant::now(), api::new_idempotency_key);
    for step in steps {
        match step {
            Step::Remove(key) => toast::remove(&key),
            Step::Show(toast) => {
                if let Err(e) = toast::show(app, &toast, with_link) {
                    log::warn!("notifications: Windows did not take one: {e}");
                    closed(app, &toast.key);
                }
            }
        }
    }
}

/// The player closed the toast.
pub fn closed(app: &AppHandle, key: &str) {
    locked(&app.state::<Notices>().feed).closed(key);
}

/// `titan-desktop://notice/<key>`. False when the link is not one of these.
pub fn open_link(app: &AppHandle, url: &url::Url) -> bool {
    let Some(key) = toast::link_key(url) else {
        return false;
    };
    clicked(app, key);
    true
}

/// A click on the toast `key`: shows the window with its page open. Does
/// nothing the second time (Windows may tell it both ways) or for a key that
/// was never given out.
fn clicked(app: &AppHandle, key: &str) {
    let notices = app.state::<Notices>();
    let Some(Click { page, read }) = locked(&notices.feed).clicked(key) else {
        return;
    };
    *locked(&notices.page) = Some(page);
    crate::tray::show_main_window(app);
    let _ = app.emit(EVENT_OPEN, ());
    let (app, key) = (app.clone(), key.to_owned());
    tauri::async_runtime::spawn(async move {
        blocking(move || toast::remove(&key)).await;
        let Some(id) = read else { return };
        let state = app.state::<AppState>();
        if let Err(e) = crate::account::mark_read(&state, &json!({ "ids": [id] })).await {
            log::debug!("notifications: cannot mark one read: {e}");
        }
    });
}

/// The page of the last clicked notification, once.
#[tauri::command]
pub fn take_notice_page(notices: State<'_, Notices>) -> Option<String> {
    locked(&notices.page).take()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn asks_about_the_toasts_that_are_up() {
        assert_eq!(items_path(&[]), "/core/notifications/launcher");
        let ids = ["a1".to_owned(), "b2".to_owned()];
        assert_eq!(items_path(&ids), "/core/notifications/launcher?shown=a1,b2");
    }

    #[test]
    fn launchers_spread_their_retries() {
        for _ in 0..50 {
            assert!((0.0..=1.0).contains(&spread()));
        }
    }
}
