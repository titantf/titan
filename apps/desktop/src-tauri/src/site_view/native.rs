//! The webview itself (Windows and macOS); the rules are in `site_view.rs`.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::Duration;

use tauri::webview::{Color, Cookie, DownloadEvent, NewWindowResponse, PageLoadEvent};
use tauri::{
    AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, Rect, Runtime, Webview, WebviewBuilder, WebviewUrl,
};
use tauri_plugin_opener::OpenerExt;
use url::Url;

use super::drafts::{read_script, Drafts};
use super::{step, theme_pair, Area, Step, EVENT_CONNECT, EVENT_FAILED, EVENT_LOADING, EVENT_SIGN_IN, EVENT_TITLE, HAND_OFF_PATH};
use crate::error::{AppError, AppResult};

const LABEL: &str = super::VIEW_LABEL;

/// The launcher asked for a page and it has not finished loading. A move to
/// another site now is a redirect, not the player's click, so it never opens
/// the browser by itself (#677).
static OPENING: AtomicBool = AtomicBool::new(false);

/// The launcher session the open page was signed in with (#1136), so moving
/// to another page does not sign it in again. Each new view starts with an
/// empty private profile, and so with none.
static HELD: Mutex<Option<String>> = Mutex::new(None);

fn hold(session: Option<String>) {
    match HELD.lock() {
        Ok(mut held) => *held = session,
        Err(poisoned) => *poisoned.into_inner() = session,
    }
}

/// What was typed on the page that closed last (#6395).
static DRAFTS: Mutex<Drafts> = Mutex::new(Drafts::new());

fn drafts() -> MutexGuard<'static, Drafts> {
    DRAFTS.lock().unwrap_or_else(PoisonError::into_inner)
}

/// How long the page may take to say what was typed on it: nobody waits for it.
const TYPED_WAIT: Duration = Duration::from_millis(500);

/// Keeps what is typed on the open page for the next one.
pub async fn keep_drafts<R: Runtime>(app: &AppHandle<R>, origin: &Url) {
    let Some(view) = app.get_webview(LABEL) else { return };
    let ticket = drafts().ticket();
    let answer = ask(&view, read_script(origin), TYPED_WAIT).await.unwrap_or_else(|e| {
        log::warn!("cannot read what was typed on the titan.tf page: {e}");
        None
    });
    drafts().keep(ticket, origin, answer.as_deref());
}

/// Another account, or none: what was typed is not theirs.
pub fn forget_drafts() {
    drafts().forget();
}

/// The page on screen, when one is open.
pub fn page<R: Runtime>(app: &AppHandle<R>) -> Option<Url> {
    app.get_webview(LABEL)?.url().ok()
}

/// The session the open page holds; none when no page is open.
pub fn held(app: &AppHandle) -> Option<String> {
    app.get_webview(LABEL)?;
    HELD.lock().ok().and_then(|held| held.clone())
}

/// Removes the session cookies from the page's profile.
fn forget_session(view: &Webview, origin: &Url) {
    let host = origin.host_str().unwrap_or_default();
    for name in ["hype.session_token", "__Secure-hype.session_token"] {
        match cookie(&format!("{name}=; Domain={host}; Path=/")) {
            Ok(old) => {
                if let Err(e) = view.delete_cookie(old) {
                    log::debug!("no old session to remove: {e}");
                }
            }
            Err(e) => log::debug!("no old session to remove: {e}"),
        }
    }
}

/// The launcher signed out: the open page's session goes too. Its cookies
/// are removed and the view is closed, so its private profile (cookies and
/// the page's own storage) goes with it; the launcher opens a fresh, signed
/// out one on `auth://changed`.
pub fn signed_out(app: &AppHandle, origin: &Url) {
    hold(None);
    forget_drafts();
    if let Some(view) = app.get_webview(LABEL) {
        forget_session(&view, origin);
        if let Err(e) = view.close() {
            log::warn!("cannot close the signed-out titan.tf page: {e}");
        }
    }
}

/// A page the launcher opened went elsewhere before it showed. On Windows only
/// the page itself asks, so the page has failed; on macOS a frame inside it
/// may be what asks, so it is only not followed.
fn left_while_opening(app: &AppHandle, target: &Url) {
    let host = target.host_str().unwrap_or_default().to_owned();
    if cfg!(target_os = "macos") {
        log::info!("not following {host} while a titan.tf page opens");
        return;
    }
    OPENING.store(false, Ordering::SeqCst);
    log::warn!("a titan.tf page went to {host} while it opened; not shown");
    if let Err(e) = app.emit(EVENT_FAILED, host) {
        log::warn!("cannot tell the launcher a page failed: {e}");
    }
}

/// The site's theme follows the launcher's: before each page reads its
/// saved theme, the launcher's choice is put there.
const THEME_SCRIPT: &str = r#"(() => {
    try {
        const theme = document.cookie.match(/(?:^|; )titan_theme=(dark|light)/)?.[1];
        if (theme && localStorage.getItem("theme") !== theme) localStorage.setItem("theme", theme);
    } catch {}
})()"#;

/// `navigation` counts only the site's own pages, not the blank one the
/// view starts on; older macOS has no such object, there it is counted.
const BACK_SCRIPT: &str = r#"(() => {
    const can = window.navigation ? navigation.canGoBack : history.length > 2;
    if (can) history.back();
    return can;
})()"#;

/// On macOS a frame inside the page asks the same way as the page itself. The
/// browser opens only right after the player clicked, and not in a frame.
const CLICKED_SCRIPT: &str = r#"(() =>
    navigator.userActivation?.isActive !== false && document.activeElement?.tagName !== "IFRAME"
)()"#;

fn view(app: &AppHandle) -> AppResult<Webview> {
    app.get_webview(LABEL).ok_or_else(|| AppError::NotFound("no titan.tf page is open".into()))
}

fn rect(area: Area) -> Rect {
    Rect {
        position: LogicalPosition::new(area.x, area.y).into(),
        size: LogicalSize::new(area.width, area.height).into(),
    }
}

fn cookie(line: &str) -> AppResult<Cookie<'_>> {
    Cookie::parse(line).map_err(|_| AppError::invalid("not a cookie"))
}

/// Everything that isn't a page of the site. Runs off the main thread:
/// the webview asks from inside its own event.
fn act(app: &AppHandle, next: Step) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let done = match next {
            Step::SignIn => app.emit(EVENT_SIGN_IN, ()).map_err(AppError::from),
            Step::Connect(address) => {
                log::info!("a titan.tf page asks to join {address}");
                app.emit(EVENT_CONNECT, address).map_err(AppError::from)
            }
            Step::Outside(url) => browse(&app, &url),
            Step::Stay | Step::Refuse => Ok(()),
        };
        if let Err(e) = done {
            log::warn!("a link on a titan.tf page could not be followed: {e}");
        }
    });
}

/// [`act`] for a link elsewhere on macOS, where a video's own frames (adverts,
/// trackers) may be what asks.
fn act_if_clicked(app: &AppHandle, next: Step) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        match asks_true(&app, CLICKED_SCRIPT).await {
            Ok(true) => act(&app, next),
            Ok(false) => log::debug!("a frame on a titan.tf page may not open the browser"),
            Err(e) => log::warn!("a link on a titan.tf page could not be followed: {e}"),
        }
    });
}

/// Whether `script` answers `true` on the page; no answer is a no.
async fn asks_true(app: &AppHandle, script: &str) -> AppResult<bool> {
    let answer = ask(&view(app)?, script.to_owned(), Duration::from_secs(2)).await?;
    Ok(answer.as_deref() == Some("true"))
}

/// What `script` answers on the page, as JSON; none when it takes longer than `wait`.
async fn ask<R: Runtime>(view: &Webview<R>, script: String, wait: Duration) -> tauri::Result<Option<String>> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    let tx = Mutex::new(Some(tx));
    view.eval_with_callback(script, move |result| {
        if let Some(tx) = tx.lock().ok().and_then(|mut slot| slot.take()) {
            let _ = tx.send(result);
        }
    })?;
    Ok(tokio::time::timeout(wait, rx).await.ok().and_then(Result::ok))
}

fn browse(app: &AppHandle, url: &Url) -> AppResult<()> {
    app.opener()
        .open_url(url.as_str(), None::<&str>)
        .map_err(|e| AppError::open("your browser", e))
}

fn create(app: &AppHandle, origin: &Url, area: Area, background: u32) -> AppResult<Webview> {
    let window = app
        .get_window("main")
        .ok_or_else(|| AppError::NotFound("the launcher window".into()))?;
    let blank = Url::parse("about:blank").map_err(|_| AppError::invalid("about:blank"))?;
    let colour = Color((background & 0xff) as u8, ((background >> 8) & 0xff) as u8, ((background >> 16) & 0xff) as u8, 255);

    let (nav_app, nav_origin) = (app.clone(), origin.clone());
    let (new_app, new_origin) = (app.clone(), origin.clone());
    let mut builder = WebviewBuilder::new(LABEL, WebviewUrl::External(blank))
        .incognito(true)
        .focused(false)
        .background_color(colour)
        .initialization_script(THEME_SCRIPT)
        .on_navigation(move |url| match step(&nav_origin, url, cfg!(target_os = "macos")) {
            Step::Stay => true,
            Step::Outside(target) if OPENING.load(Ordering::SeqCst) => {
                left_while_opening(&nav_app, &target);
                false
            }
            next @ Step::Outside(_) if cfg!(target_os = "macos") => {
                act_if_clicked(&nav_app, next);
                false
            }
            next => {
                act(&nav_app, next);
                false
            }
        })
        // A link that asks for a new window stays in this one.
        .on_new_window(move |url, _features| {
            match step(&new_origin, &url, false) {
                Step::Stay if url.scheme() != "about" => {
                    let app = new_app.clone();
                    tauri::async_runtime::spawn(async move {
                        if let Err(e) = view(&app).and_then(|v| Ok(v.navigate(url)?)) {
                            log::warn!("cannot follow a titan.tf link: {e}");
                        }
                    });
                }
                next => act(&new_app, next),
            }
            NewWindowResponse::Deny
        })
        .on_download(|webview, event| {
            if let DownloadEvent::Requested { url, .. } = event {
                if matches!(url.scheme(), "http" | "https") {
                    act(webview.app_handle(), Step::Outside(url));
                }
            }
            false
        })
        .on_page_load(|webview, page| {
            if page.url().scheme() != "about" {
                let started = page.event() == PageLoadEvent::Started;
                if !started {
                    OPENING.store(false, Ordering::SeqCst);
                    // Still on the sign-in link: it never reached the site (an
                    // error page), so the next page tries again.
                    if page.url().path() == HAND_OFF_PATH {
                        log::warn!("the titan.tf sign-in for the page did not finish");
                        hold(None);
                    }
                    if let Some(script) = crate::ping::last_script() {
                        send_if_site(&webview, &script);
                    }
                }
                let _ = webview.app_handle().emit(EVENT_LOADING, started);
            }
        })
        .on_document_title_changed(|webview, title| {
            // A titled site page is up: clicks on it may open the browser
            // before its last picture has loaded.
            if webview.url().is_ok_and(|url| url.scheme() != "about") {
                OPENING.store(false, Ordering::SeqCst);
            }
            let _ = webview.app_handle().emit(EVENT_TITLE, title);
        });
    if let Some(typed) = drafts().start_script(origin) {
        builder = builder.initialization_script(typed);
    }
    let at = rect(area);
    hold(None);
    let view = window.add_child(builder, at.position, at.size)?;
    // The page shows itself once it has something to show (`place`).
    view.hide()?;
    Ok(view)
}

/// Opens `page`, the site's sign-in link when `session` is new to the page
/// (`site_view_open`). `session`: what the page holds once it is there.
pub fn open(
    app: &AppHandle,
    origin: &Url,
    page: Url,
    session: Option<String>,
    cookies: &[String],
    area: Area,
    background: u32,
) -> AppResult<()> {
    let view = match app.get_webview(LABEL) {
        Some(view) => {
            view.set_bounds(rect(area))?;
            view
        }
        None => create(app, origin, area, background)?,
    };
    // Signed out since the last page: the old session goes first.
    if session.is_none() {
        hold(None);
        forget_session(&view, origin);
    }
    for line in cookies {
        view.set_cookie(cookie(line)?)?;
    }
    OPENING.store(true, Ordering::SeqCst);
    view.navigate(page)?;
    hold(session);
    Ok(())
}

pub fn place(app: &AppHandle, area: Option<Area>) -> AppResult<()> {
    let Some(view) = app.get_webview(LABEL) else { return Ok(()) };
    match area {
        Some(area) => {
            view.set_bounds(rect(area))?;
            view.show()?;
        }
        None => view.hide()?,
    }
    Ok(())
}

pub fn theme(app: &AppHandle, dark: bool) -> AppResult<()> {
    let Some(view) = app.get_webview(LABEL) else { return Ok(()) };
    let pair = theme_pair(dark);
    let value = if dark { "dark" } else { "light" };
    // next-themes listens to `storage`, as if another tab had changed it.
    view.eval(format!(
        r#"document.cookie = "{pair}; path=/; samesite=lax" + (location.protocol === "https:" ? "; secure" : "");
        localStorage.setItem("theme", "{value}");
        dispatchEvent(new StorageEvent("storage", {{ key: "theme", newValue: "{value}" }}));"#
    ))?;
    Ok(())
}

pub async fn back(app: &AppHandle) -> AppResult<bool> {
    asks_true(app, BACK_SCRIPT).await
}

pub fn reload(app: &AppHandle) -> AppResult<()> {
    view(app)?.reload()?;
    Ok(())
}

pub fn open_in_browser(app: &AppHandle, origin: &str) -> AppResult<()> {
    let url = view(app)?.url()?;
    let site = Url::parse(origin).map_err(|_| AppError::invalid("not a site address"))?;
    // Still on the sign-in link: its one-time code stays in this view.
    if url.origin() != site.origin() || url.path() == HAND_OFF_PATH {
        return Err(AppError::invalid("The page is still loading. Try again in a moment."));
    }
    browse(app, &url)
}

/// Only a site page runs it, never the blank page before one loads.
fn send_if_site(view: &Webview, script: &str) {
    if view.url().is_ok_and(|url| matches!(url.scheme(), "http" | "https")) {
        let _ = view.eval(script);
    }
}

pub fn send_script(app: &AppHandle, script: &str) {
    if let Some(view) = app.get_webview(LABEL) {
        send_if_site(&view, script);
    }
}

/// Off the screen at once; what was typed on it goes to the next page.
pub async fn close(app: &AppHandle, origin: &Url) -> AppResult<()> {
    if let Some(view) = app.get_webview(LABEL) {
        let _ = view.hide();
        keep_drafts(app, origin).await;
    }
    hold(None);
    // Signing out may have closed it meanwhile.
    if let Some(view) = app.get_webview(LABEL) {
        view.close()?;
    }
    Ok(())
}
