//! The window let go (#1101): while the launcher sits in the tray, or TF2 is
//! running, the window and its WebView2 are destroyed, and only the native
//! process stays (tray, install queue, automatic pack updates, Steam watch).
//!
//! `rest` makes a hidden page stop drawing, but WebView2 still holds a
//! browser, a GPU and a renderer process, around 120 MB. Five seconds after
//! the window is hidden to the tray (or minimized while TF2 runs) this saves
//! where the player was, ends the page's live streams and destroys the
//! window. Opening it again (tray, a second launch, a deep link) builds it
//! anew from tauri.conf.json at the same size and place, and the page starts
//! on the screen it showed, scrolled where it was (`window.__TITAN_VIEW__`).
//! A page with a party or a place in a queue on titan.tf keeps its window,
//! hidden: the place ends when the page goes silent (`keep_window`, #2202).
//! Installs never stop: the queue runs in Rust (`content::queue`) and its
//! results wait for the next page.
//!
//! When TF2 starts, the window goes to the tray as soon as the game takes the
//! focus; a window the player opens during the match, or a launcher that starts
//! in it, stays until it is hidden or minimized again. Idle mode's TF2 is minimized, so the window
//! stays where it is, with the server and Stop on it (#1593).
//!
//! Windows only: macOS and Linux keep the window (and `rest`).

mod game;

use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Mutex, MutexGuard};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, PhysicalPosition, PhysicalSize, Runtime, State, WebviewWindowBuilder, Window};

use self::game::{Game, Seen};
use crate::window_chrome::{main_window, Revealed};

const LABEL: &str = "main";

/// How long a hidden window waits before it goes: a quick reopen keeps it.
const LET_GO_AFTER: Duration = Duration::from_secs(5);

/// How often the game and the taskbar theme are looked at.
const WATCH_EVERY: Duration = Duration::from_secs(5);

/// The platforms whose window is let go (WebView2).
const ENABLED: bool = cfg!(windows);

/// Nothing smaller is the window's own size (its minimum is 900 x 600): a
/// minimized one is a stub of about 160 x 28, parked off the screen.
const SMALLEST: PhysicalSize<u32> = PhysicalSize::new(400, 300);

/// The part of the window it is moved by, counted from its top.
const TITLE_BAR: u32 = 40;
/// How much of the title bar must be on a monitor to take hold of it.
const GRIP: (i64, i64) = (100, 20);

/// Place and size of a monitor.
type Screen = (PhysicalPosition<i32>, PhysicalSize<u32>);

/// The longest route kept (a hash such as `#/content/maps`).
const MAX_HASH: usize = 512;
/// The most typed text kept, in bytes (the page sends 200,000 characters at most).
const MAX_MEMORY: usize = 1_000_000;

/// Where the player was: the page's route and how far its body was scrolled.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct View {
    pub hash: String,
    pub scroll: f64,
    /// What was typed and not sent (`src/lib/page-memory.ts`, #6396). Only in
    /// this process's memory, and only for the account that typed it.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub memory: Option<String>,
}

impl View {
    /// A view the page sent, or None for one that is not a route.
    pub fn checked(hash: &str, scroll: f64) -> Option<Self> {
        if !hash.starts_with('#') || hash.len() > MAX_HASH || hash.chars().any(char::is_control) {
            return None;
        }
        let scroll = if scroll.is_finite() { scroll.clamp(0.0, 1e7) } else { 0.0 };
        Some(Self { hash: hash.to_owned(), scroll, memory: None })
    }

    /// The saved view, with the route the window really showed when it went
    /// (`url_hash`); the scroll belongs to the saved route only.
    pub fn settled(self, url_hash: Option<&str>) -> Self {
        match url_hash.and_then(|hash| Self::checked(&format!("#{hash}"), 0.0)) {
            Some(shown) if shown.hash != self.hash => Self { memory: self.memory, ..shown },
            _ => self,
        }
    }

    /// The view on the titan.tf page the player really was on: links on those
    /// pages do not change the launcher's own route (#6398).
    pub fn on_site(self, route: Option<&str>) -> Self {
        if !["#site", "#servers"].iter().any(|page| self.hash.starts_with(page)) {
            return self;
        }
        self.settled(route.and_then(|route| route.strip_prefix('#')))
    }

    /// The script the new page runs first.
    pub fn script(&self) -> String {
        let json = serde_json::to_string(self).unwrap_or_else(|_| "null".into());
        format!("window.__TITAN_VIEW__ = {json};")
    }
}

/// Size and place of the window, kept while it is gone.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct Frame {
    pub rect: Option<(PhysicalSize<u32>, PhysicalPosition<i32>)>,
    pub maximized: bool,
}

impl Frame {
    /// The frame after looking at the window: a maximized or minimized window
    /// keeps the size it had before, since that is where it restores to. The
    /// size tells too: Windows forgets that a window is minimized when it is
    /// hidden after Win+D or a full-screen game minimized it (#1457).
    pub fn seen(self, rect: Option<(PhysicalSize<u32>, PhysicalPosition<i32>)>, maximized: bool, minimized: bool) -> Self {
        let stub = rect.is_some_and(|(size, _)| size.width < SMALLEST.width || size.height < SMALLEST.height);
        if minimized || stub {
            return self;
        }
        let rect = if maximized { self.rect } else { rect.or(self.rect) };
        Self { rect, maximized }
    }

    /// Where to open again: `None` (the middle, at the usual size) when the top
    /// of the window would be on none of `screens`, such as after a monitor was
    /// unplugged (#3895). No known screen: the saved place.
    pub fn reachable(self, screens: &[Screen]) -> Option<(PhysicalSize<u32>, PhysicalPosition<i32>)> {
        let shared = |from: i32, length: u32, start: i32, size: u32| {
            let end = (i64::from(from) + i64::from(length)).min(i64::from(start) + i64::from(size));
            end - i64::from(from.max(start))
        };
        self.rect.filter(|(size, at)| {
            screens.is_empty()
                || screens.iter().any(|(start, screen)| {
                    shared(at.x, size.width, start.x, screen.width) >= GRIP.0
                        && shared(at.y, TITLE_BAR, start.y, screen.height) >= GRIP.1
                })
        })
    }
}

/// Managed state.
#[derive(Default)]
pub struct Unload {
    /// Bumped by every hide and open, so only the latest hide lets go.
    generation: AtomicU64,
    /// The window was destroyed on purpose: the app stays in the tray.
    gone: AtomicBool,
    /// The page keeps a place on titan.tf that ends when it goes silent.
    kept: AtomicBool,
    /// A new window is being built.
    building: AtomicBool,
    view: Mutex<View>,
    frame: Mutex<Frame>,
    game: Mutex<Game>,
}

fn locked<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(std::sync::PoisonError::into_inner)
}

impl Unload {
    /// The app must not end although no window is left.
    pub fn keeps_running(&self) -> bool {
        self.gone.load(Ordering::SeqCst) || self.building.load(Ordering::SeqCst)
    }

    pub fn playing(&self) -> bool {
        locked(&self.game).playing
    }

    fn bump(&self) -> u64 {
        self.generation.fetch_add(1, Ordering::SeqCst) + 1
    }

    fn current(&self, ticket: u64) -> bool {
        self.generation.load(Ordering::SeqCst) == ticket
    }

    /// Nothing happened since this hide, and nothing hangs on the page.
    fn may_go(&self, ticket: u64) -> bool {
        self.current(ticket) && !self.kept.load(Ordering::SeqCst)
    }
}

/// The page tells where it is when it is hidden.
#[tauri::command]
pub fn save_view(unload: State<'_, Unload>, hash: String, scroll: f64, memory: Option<String>) {
    if let Some(view) = View::checked(&hash, scroll) {
        let memory = memory.filter(|text| text.len() <= MAX_MEMORY);
        *locked(&unload.view) = View { memory, ..view };
    }
}

/// Another account, or none: what was typed is not theirs.
pub fn forget_typed<R: Runtime>(app: &AppHandle<R>) {
    if let Some(unload) = app.try_state::<Unload>() {
        locked(&unload.view).memory = None;
    }
}

/// The page has a party or a place in a queue on titan.tf, or no longer: the
/// window that hides meanwhile stays, and goes once they are over.
#[tauri::command]
pub fn keep_window(app: AppHandle, unload: State<'_, Unload>, keep: bool) {
    unload.kept.store(keep, Ordering::SeqCst);
    if keep || !ENABLED {
        return;
    }
    if main_window(&app).is_some_and(|window| !window.is_visible().unwrap_or(true)) {
        schedule(&app);
    }
}

/// Remembers the size and place of the window, unless it is minimized.
fn note_frame<R: Runtime>(unload: &Unload, window: &Window<R>) {
    let rect = window.inner_size().ok().zip(window.outer_position().ok());
    let (maximized, minimized) = (window.is_maximized().unwrap_or(false), window.is_minimized().unwrap_or(false));
    let mut frame = locked(&unload.frame);
    *frame = frame.seen(rect, maximized, minimized);
}

/// After the main window was resized, hidden, closed to the tray or minimized.
pub fn window_changed<R: Runtime>(window: &Window<R>) {
    if !ENABLED || window.label() != LABEL {
        return;
    }
    let Some(unload) = window.try_state::<Unload>() else { return };
    let visible = window.is_visible().unwrap_or(true);
    if visible {
        note_frame(&unload, window);
    }
    if visible && unload.playing() && window.is_minimized().unwrap_or(false) {
        to_tray(window);
    } else if !visible {
        schedule(window.app_handle());
    }
}

/// Hides the window to the tray and lets it go a little later.
fn to_tray<R: Runtime>(window: &Window<R>) {
    let _ = window.hide();
    crate::rest::sync(window);
    schedule(window.app_handle());
}

/// Lets the window go after `LET_GO_AFTER` unless it is shown again first.
pub fn schedule<R: Runtime>(app: &AppHandle<R>) {
    let Some(unload) = app.try_state::<Unload>() else { return };
    let ticket = unload.bump();
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(LET_GO_AFTER).await;
        if hidden(&app, ticket).is_none() {
            return;
        }
        let site = crate::site_view::before_gone(&app).await;
        // It may have been opened while the titan.tf page answered.
        if let Some(window) = hidden(&app, ticket) {
            let_go(&app, &window, site.as_deref());
        }
    });
}

/// The window, when it is still hidden and may go.
fn hidden<R: Runtime>(app: &AppHandle<R>, ticket: u64) -> Option<Window<R>> {
    main_window(app).filter(|window| app.state::<Unload>().may_go(ticket) && !window.is_visible().unwrap_or(true))
}

/// Saves the view and frame, ends what the page had running, destroys the
/// window. `site`: the route of the titan.tf page in it.
fn let_go<R: Runtime>(app: &AppHandle<R>, window: &Window<R>, site: Option<&str>) {
    let unload = app.state::<Unload>();
    // Not `get_webview_window`: it finds nothing while a titan.tf page sits
    // in the window (`site_view`); `get_webview` needs `unstable`.
    #[cfg(any(windows, target_os = "macos"))]
    let url = window.get_webview(LABEL).and_then(|page| page.url().ok());
    #[cfg(not(any(windows, target_os = "macos")))]
    let url = app.get_webview_window(LABEL).and_then(|page| page.url().ok());
    {
        let mut view = locked(&unload.view);
        *view = std::mem::take(&mut *view).settled(url.as_ref().and_then(|url| url.fragment())).on_site(site);
    }
    note_frame(&unload, window);
    app.state::<crate::live::LiveSlot>().end();
    app.state::<crate::chat::ChatStreamSlot>().end();
    app.state::<crate::content::queue::Queue>().page_gone();
    app.state::<crate::rest::Rest>().forget();
    unload.gone.store(true, Ordering::SeqCst);
    if let Err(e) = window.destroy() {
        unload.gone.store(false, Ordering::SeqCst);
        log::warn!("cannot let the window go: {e}");
        return;
    }
    log::info!("window let go; it comes back when opened");
    tauri::async_runtime::spawn(async {
        tokio::time::sleep(Duration::from_secs(2)).await;
        platform::trim();
    });
}

/// Shows the main window, building it again if it was let go.
pub fn open<R: Runtime>(app: &AppHandle<R>) {
    let unload = app.try_state::<Unload>();
    if let Some(unload) = &unload {
        unload.bump();
    }
    let gone = unload.as_ref().is_some_and(|unload| unload.keeps_running());
    if !gone {
        if let Some(window) = main_window(app) {
            // Not shown yet (starting): the page shows it when it is ready.
            if window.try_state::<Revealed>().is_none_or(|revealed| revealed.done()) {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
                crate::rest::sync(&window);
            }
            return;
        }
    }
    let Some(unload) = unload else { return };
    if unload.building.swap(true, Ordering::SeqCst) {
        return;
    }
    let app = app.clone();
    // Off the main thread: building a webview there waits on itself (Windows).
    tauri::async_runtime::spawn(async move {
        if let Err(e) = rebuild(&app).await {
            log::error!("cannot open the window again: {e}");
        }
        let unload = app.state::<Unload>();
        unload.building.store(false, Ordering::SeqCst);
    });
}

async fn rebuild<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<()> {
    // The old window may still be closing.
    for _ in 0..40 {
        if main_window(app).is_none() {
            break;
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    let Some(config) = app.config().app.windows.iter().find(|w| w.label == LABEL).cloned() else {
        log::error!("no main window in the config");
        return Ok(());
    };
    let unload = app.state::<Unload>();
    let script = locked(&unload.view).script();
    let built = WebviewWindowBuilder::from_config(app, &config)?.initialization_script(script).build()?;
    let window = built.as_ref().window();
    crate::window_chrome::init(&window);
    let frame = *locked(&unload.frame);
    let monitors = window.available_monitors().unwrap_or_default();
    let screens: Vec<Screen> = monitors.iter().map(|m| (*m.position(), *m.size())).collect();
    if let Some((size, position)) = frame.reachable(&screens) {
        put_back(&window, size, position);
        if !frame.maximized {
            keep_size(&window, size);
        }
    }
    if frame.maximized {
        let _ = window.maximize();
    }
    unload.gone.store(false, Ordering::SeqCst);
    log::info!("window opened again");
    Ok(())
}

/// Windows may tell a hidden window about its screen's scale only once it is
/// shown, and that changes the size: then it is set once more.
fn keep_size<R: Runtime>(window: &Window<R>, size: PhysicalSize<u32>) {
    let window = window.clone();
    tauri::async_runtime::spawn(async move {
        let hidden = window.scale();
        // The page shows it, or `window_chrome` after five seconds.
        for _ in 0..200 {
            if window.is_visible().unwrap_or(true) {
                break;
            }
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
        size_after_shown(&window, size, hidden);
    });
}

/// What a window that opens again needs. Moved to a screen with another scale,
/// it is resized by Windows, at once or when it is shown.
trait Placed {
    fn place(&self, position: PhysicalPosition<i32>);
    fn resize(&self, size: PhysicalSize<u32>);
    fn scale(&self) -> Option<f64>;
}

impl<R: Runtime> Placed for Window<R> {
    fn place(&self, position: PhysicalPosition<i32>) {
        let _ = self.set_position(position);
    }

    fn resize(&self, size: PhysicalSize<u32>) {
        let _ = self.set_size(size);
    }

    fn scale(&self) -> Option<f64> {
        self.scale_factor().ok()
    }
}

/// The place first: a screen with another scale changes the size.
fn put_back(window: &impl Placed, size: PhysicalSize<u32>, position: PhysicalPosition<i32>) {
    window.place(position);
    window.resize(size);
}

/// The size once more when the window got another scale since it was `hidden`.
fn size_after_shown(window: &impl Placed, size: PhysicalSize<u32>, hidden: Option<f64>) {
    if window.scale() != hidden {
        window.resize(size);
    }
}

/// Watches TF2 (and the tray icon's theme) every few seconds.
pub fn spawn_watch(app: &AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        *locked(&app.state::<Unload>().game) = Game::found(crate::steam::running::tf2_running());
        loop {
            tokio::time::sleep(WATCH_EVERY).await;
            crate::tray::sync_icon(&app);
            if !ENABLED {
                continue;
            }
            let window = main_window(&app).filter(|_| !app.state::<Unload>().keeps_running());
            let seen = window.as_ref().map(|w| Seen {
                visible: w.is_visible().unwrap_or(true),
                minimized: w.is_minimized().unwrap_or(false),
                focused: crate::front::is_in_front(w),
            });
            if let (Some(window), Some(Seen { visible: true, .. })) = (&window, seen) {
                note_frame(&app.state::<Unload>(), window);
            }
            let running = crate::steam::running::tf2_running();
            // Idle mode's TF2 is told apart also while no page asks (#1532).
            if let Some(running) = running {
                crate::idle::observe(running);
            }
            let hide = locked(&app.state::<Unload>().game).tick(running, crate::idle::is_on(), seen);
            if let (true, Some(window)) = (hide, window) {
                log::info!("TF2 is running: the window goes to the tray");
                to_tray(&window);
            }
        }
    });
}

#[cfg(windows)]
mod platform {
    use windows_sys::Win32::System::Threading::{GetCurrentProcess, SetProcessWorkingSetSize};

    /// Hands the pages Windows kept for the gone window back to the system.
    pub fn trim() {
        // SAFETY: the pseudo handle of this process; (MAX, MAX) only empties
        // its working set, which Windows refills on demand.
        unsafe {
            SetProcessWorkingSetSize(GetCurrentProcess(), usize::MAX, usize::MAX);
        }
    }
}

#[cfg(not(windows))]
mod platform {
    pub fn trim() {}
}

#[cfg(test)]
mod tests;
