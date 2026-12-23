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
//! Installs never stop: the queue runs in Rust (`content::queue`) and its
//! results wait for the next page.
//!
//! When TF2 starts, the window goes to the tray as soon as the game takes the
//! focus; a window the player opens during the match stays until it is
//! hidden or minimized again. Idle mode's TF2 shows nothing, so the window
//! stays where it is, with the server and Stop on it (#1593).
//!
//! Windows only: macOS and Linux keep the window (and `rest`).

use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Mutex, MutexGuard};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, PhysicalPosition, PhysicalSize, Runtime, State, WebviewWindowBuilder, Window};

use crate::window_chrome::{main_window, Revealed};

const LABEL: &str = "main";

/// How long a hidden window waits before it goes: a quick reopen keeps it.
const LET_GO_AFTER: Duration = Duration::from_secs(5);

/// How often the game and the taskbar theme are looked at.
const WATCH_EVERY: Duration = Duration::from_secs(5);

/// The platforms whose window is let go (WebView2).
const ENABLED: bool = cfg!(windows);

/// The longest route kept (a hash such as `#/content/maps`).
const MAX_HASH: usize = 512;

/// Where the player was: the page's route and how far its body was scrolled.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct View {
    pub hash: String,
    pub scroll: f64,
}

impl View {
    /// A view the page sent, or None for one that is not a route.
    pub fn checked(hash: &str, scroll: f64) -> Option<Self> {
        if !hash.starts_with('#') || hash.len() > MAX_HASH || hash.chars().any(char::is_control) {
            return None;
        }
        let scroll = if scroll.is_finite() { scroll.clamp(0.0, 1e7) } else { 0.0 };
        Some(Self { hash: hash.to_owned(), scroll })
    }

    /// The saved view, with the route the window really showed when it went
    /// (`url_hash`); the scroll belongs to the saved route only.
    pub fn settled(self, url_hash: Option<&str>) -> Self {
        match url_hash.and_then(|hash| Self::checked(&format!("#{hash}"), 0.0)) {
            Some(shown) if shown.hash != self.hash => shown,
            _ => self,
        }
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
    /// keeps the size it had before, since that is where it restores to.
    pub fn seen(self, rect: Option<(PhysicalSize<u32>, PhysicalPosition<i32>)>, maximized: bool, minimized: bool) -> Self {
        if minimized {
            return self;
        }
        let rect = if maximized { self.rect } else { rect.or(self.rect) };
        Self { rect, maximized }
    }
}

/// What the watch saw of the window.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Seen {
    pub visible: bool,
    pub minimized: bool,
    pub focused: bool,
}

/// TF2 as the watch knows it.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Game {
    /// TF2 runs and is played, so not Idle mode's.
    pub playing: bool,
    /// The game started and the window has not gone to the tray yet.
    hide_pending: bool,
}

impl Game {
    /// One look at the game (`None`: Steam could not tell) and the window;
    /// true when the window should go to the tray now. `idle`: Idle mode
    /// started the TF2 that runs.
    pub fn tick(&mut self, running: Option<bool>, idle: bool, window: Option<Seen>) -> bool {
        let Some(running) = running.map(|running| running && !idle) else { return false };
        if running && !self.playing {
            self.hide_pending = true;
        }
        self.playing = running;
        if !running {
            self.hide_pending = false;
            return false;
        }
        let Some(seen) = window.filter(|seen| seen.visible) else {
            self.hide_pending = false;
            return false;
        };
        let hide = seen.minimized || (self.hide_pending && !seen.focused);
        if hide {
            self.hide_pending = false;
        }
        hide
    }
}

/// Managed state.
#[derive(Default)]
pub struct Unload {
    /// Bumped by every hide and open, so only the latest hide lets go.
    generation: AtomicU64,
    /// The window was destroyed on purpose: the app stays in the tray.
    gone: AtomicBool,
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
}

/// The page tells where it is when it is hidden.
#[tauri::command]
pub fn save_view(unload: State<'_, Unload>, hash: String, scroll: f64) {
    if let Some(view) = View::checked(&hash, scroll) {
        *locked(&unload.view) = view;
    }
}

/// After the main window was hidden, closed to the tray or minimized.
pub fn window_changed<R: Runtime>(window: &Window<R>) {
    if !ENABLED || window.label() != LABEL {
        return;
    }
    let Some(unload) = window.try_state::<Unload>() else { return };
    let visible = window.is_visible().unwrap_or(true);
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
        if !app.state::<Unload>().current(ticket) {
            return;
        }
        if let Some(window) = main_window(&app) {
            if !window.is_visible().unwrap_or(true) {
                let_go(&app, &window);
            }
        }
    });
}

/// Saves the view and frame, ends what the page had running, destroys the window.
fn let_go<R: Runtime>(app: &AppHandle<R>, window: &Window<R>) {
    let unload = app.state::<Unload>();
    // Not `get_webview_window`: it finds nothing while a titan.tf page sits
    // in the window (`site_view`); `get_webview` needs `unstable`.
    #[cfg(any(windows, target_os = "macos"))]
    let url = window.get_webview(LABEL).and_then(|page| page.url().ok());
    #[cfg(not(any(windows, target_os = "macos")))]
    let url = app.get_webview_window(LABEL).and_then(|page| page.url().ok());
    {
        let mut view = locked(&unload.view);
        *view = std::mem::take(&mut *view).settled(url.as_ref().and_then(|url| url.fragment()));
    }
    let rect = window.inner_size().ok().zip(window.outer_position().ok());
    {
        let mut frame = locked(&unload.frame);
        *frame = frame.seen(rect, window.is_maximized().unwrap_or(false), window.is_minimized().unwrap_or(false));
    }
    app.state::<crate::live::LiveSlot>().end();
    app.state::<crate::chat::ChatStreamSlot>().0.end();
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
    if let Some((size, position)) = frame.rect {
        let _ = window.set_size(size);
        let _ = window.set_position(position);
    }
    if frame.maximized {
        let _ = window.maximize();
    }
    unload.gone.store(false, Ordering::SeqCst);
    log::info!("window opened again");
    Ok(())
}

/// Watches TF2 (and the tray icon's theme) every few seconds.
pub fn spawn_watch(app: &AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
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
                focused: w.is_focused().unwrap_or(true),
            });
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
mod tests {
    use super::*;

    const SHOWN: Seen = Seen { visible: true, minimized: false, focused: true };

    #[test]
    fn only_routes_are_kept() {
        assert_eq!(View::checked("#/content", 120.5).map(|v| v.scroll), Some(120.5));
        assert_eq!(View::checked("#/x", f64::NAN).map(|v| v.scroll), Some(0.0));
        assert_eq!(View::checked("#/x", -4.0).map(|v| v.scroll), Some(0.0));
        assert!(View::checked("/content", 0.0).is_none());
        assert!(View::checked(&format!("#{}", "a".repeat(600)), 0.0).is_none());
        assert!(View::checked("#/a\nb", 0.0).is_none());
    }

    #[test]
    fn the_route_shown_wins_over_an_old_save() {
        let saved = View::checked("#/content", 300.0).unwrap_or_default();
        assert_eq!(saved.clone().settled(Some("/content")), saved);
        assert_eq!(saved.clone().settled(None), saved);
        let moved = saved.settled(Some("/servers"));
        assert_eq!((moved.hash.as_str(), moved.scroll), ("#/servers", 0.0));
    }

    #[test]
    fn the_script_hands_the_view_to_the_page() {
        let view = View::checked("#/a\"b", 2.0).unwrap_or_default();
        assert_eq!(view.script(), r##"window.__TITAN_VIEW__ = {"hash":"#/a\"b","scroll":2.0};"##);
    }

    #[test]
    fn a_maximized_or_minimized_window_keeps_its_restore_frame() {
        let rect = Some((PhysicalSize::new(1180, 760), PhysicalPosition::new(10, 20)));
        let other = Some((PhysicalSize::new(900, 600), PhysicalPosition::new(0, 0)));
        let frame = Frame::default().seen(rect, false, false);
        assert_eq!(frame, Frame { rect, maximized: false });
        assert_eq!(frame.seen(other, true, false), Frame { rect, maximized: true });
        assert_eq!(frame.seen(other, false, true), frame);
        assert_eq!(frame.seen(other, false, false).rect, other);
    }

    #[test]
    fn the_window_goes_once_the_game_has_the_focus() {
        let mut game = Game::default();
        assert!(!game.tick(Some(true), false, Some(SHOWN)), "the player just pressed Play");
        let behind = Seen { focused: false, ..SHOWN };
        assert!(game.tick(Some(true), false, Some(behind)));
        assert!(!game.tick(Some(true), false, Some(behind)), "opened again during the match: it stays");
        assert!(game.tick(Some(true), false, Some(Seen { minimized: true, ..SHOWN })), "minimized while playing");
        assert!(!game.tick(Some(false), false, Some(behind)));
        assert!(!game.playing);
    }

    #[test]
    fn the_game_watch_leaves_a_hidden_or_gone_window_and_unknown_states() {
        let mut game = Game::default();
        assert!(!game.tick(Some(true), false, None));
        assert!(!game.tick(Some(true), false, Some(Seen { focused: false, ..SHOWN })), "the start was seen without a window");
        let mut game = Game::default();
        assert!(!game.tick(None, false, Some(Seen { focused: false, ..SHOWN })));
        assert!(!game.playing);
        assert!(!game.tick(Some(true), false, Some(Seen { visible: false, minimized: true, focused: false })));
    }

    #[test]
    fn the_window_stays_open_in_idle_mode() {
        let mut game = Game::default();
        let behind = Seen { focused: false, ..SHOWN };
        for window in [SHOWN, behind, Seen { minimized: true, ..behind }] {
            assert!(!game.tick(Some(true), true, Some(window)));
        }
        assert!(!game.playing, "minimizing it keeps it in the taskbar");
        // Closed, then PLAY: as always.
        assert!(!game.tick(Some(false), false, Some(behind)));
        assert!(game.tick(Some(true), false, Some(behind)));
    }

    #[test]
    fn only_the_latest_hide_lets_go() {
        let unload = Unload::default();
        let first = unload.bump();
        assert!(unload.current(first));
        let second = unload.bump();
        assert!(!unload.current(first));
        assert!(unload.current(second));
        assert!(!unload.keeps_running());
        unload.building.store(true, Ordering::SeqCst);
        assert!(unload.keeps_running());
    }
}
