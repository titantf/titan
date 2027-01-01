//! Whether TF2 is running, and Stop: the PLAY button's other face.
//!
//! Running comes from Steam's own note (`steam/running.rs`). Stop posts the
//! same "close" message Windows sends when you click a window's X, to TF2's
//! window only. Nothing opens, reads or ends the game's process, so there is
//! nothing here for an anti-cheat to mind. The one exception is Idle mode's
//! TF2 (`idle.rs`): its window is minimized while it loads, like its own
//! button does, Windows is asked once which options it got and to run it at
//! low power while it is minimized (what Task Manager calls efficiency mode),
//! and its Stop ends the process when it ignores the close message.

use serde::Serialize;
use tauri::AppHandle;

use crate::content::before_play::{self, Updating};
use crate::error::{AppError, AppResult};
use crate::idle::{self, auto, IdlePhase};
use crate::join;
use crate::steam::running;

/// Stop ends Idle mode's start here, not the one Steam was asked for (#4123).
const MAY_STILL_OPEN: &str = "Idle mode is off, but Steam may still open TF2. Cancel it in Steam if you don't want that.";

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GameRun {
    pub running: bool,
    /// Whether Stop can close TF2's window here (Windows only).
    pub can_stop: bool,
    /// Idle mode's TF2: starting, joining, on its server, or what went wrong.
    pub idle: Option<IdlePhase>,
    /// The player had that TF2 open already, so Stop leaves it open.
    pub kept: bool,
    /// Where Auto (#1691) has that TF2, and why.
    pub auto: Option<auto::Shown>,
    /// The packs updated first; TF2 starts after them (#1442).
    pub updating: Vec<Updating>,
}

impl GameRun {
    /// `None`: Steam keeps no note here, so the button stays PLAY.
    fn of(note: Option<bool>, idle: impl FnOnce(bool) -> Option<IdlePhase>) -> Self {
        let running = note == Some(true);
        Self {
            running,
            can_stop: cfg!(target_os = "windows"),
            idle: idle(running),
            kept: false,
            auto: None,
            updating: Vec::new(),
        }
    }
}

#[tauri::command]
pub async fn tf2_state() -> AppResult<GameRun> {
    let run = tokio::task::spawn_blocking(|| GameRun::of(running::tf2_running(), idle::observe)).await?;
    Ok(GameRun {
        kept: idle::is_kept(),
        auto: run.idle.and_then(|_| auto::shown()),
        updating: before_play::shown(),
        ..run
    })
}

/// Asks TF2 to close, like its X; Idle mode's TF2 is ended when it ignores
/// that, and left open when the player had opened it. The UI then waits for
/// Steam's note to clear.
#[tauri::command]
pub async fn stop_tf2(app: AppHandle) -> AppResult<()> {
    tokio::task::spawn_blocking(move || {
        if running::tf2_running() != Some(true) && !idle::is_open_unnoted() {
            // It closed by itself between two looks, or Steam never started
            // it for Idle mode: that start is over too.
            let starting = idle::is_starting();
            idle::forget();
            if starting {
                join::tell(&app, MAY_STILL_OPEN);
            }
            Ok(())
        } else if idle::is_kept() {
            log::info!("idle mode: stopped, TF2 stays open");
            idle::forget();
            Ok(())
        } else if idle::is_running() {
            idle::stop().inspect(|()| auto::end())
        } else {
            // TF2 closes because the player asked for it (`join/ended.rs`).
            window::close().inspect(|()| {
                join::forget();
            })
        }
    })
    .await?
}

/// PLAY's Stop: `WM_CLOSE` to TF2's game window (Windows).
pub fn close_window() -> AppResult<()> {
    window::close()
}

/// Idle mode: minimizes TF2's window without giving it the focus. False while
/// TF2 has no window yet.
pub fn minimize_window() -> bool {
    window::minimize()
}

/// Whether TF2's window is minimized; `None` while it has none (Windows).
pub fn window_state() -> Option<bool> {
    window::minimized()
}

/// Whether TF2's window is there and minimized (Windows).
pub fn window_minimized() -> bool {
    window_state() == Some(true)
}

/// Whether TF2's window has stopped answering Windows; `None` while it has none
/// (Windows). A map that loads does this for a while too.
pub fn window_hangs() -> Option<bool> {
    window::hangs()
}

/// Every Source game's window has the class `Valve001`; the title says which
/// game it is ("Team Fortress 2 - Direct3D 9 - 64 Bit").
#[cfg(any(target_os = "windows", test))]
fn is_tf2_title(title: &str) -> bool {
    title
        .strip_prefix("Team Fortress 2")
        .is_some_and(|rest| rest.is_empty() || rest.starts_with(" - "))
}

#[cfg(target_os = "windows")]
mod window {
    use std::ptr::{null, null_mut};

    use windows_sys::Win32::Foundation::{GetLastError, ERROR_ACCESS_DENIED, HWND};
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        FindWindowExW, GetWindowTextW, IsHungAppWindow, IsIconic, PostMessageW, ShowWindowAsync, SW_SHOWMINNOACTIVE,
        WM_CLOSE,
    };

    use super::{is_tf2_title, AppError, AppResult};

    fn title(window: HWND) -> String {
        let mut text = [0u16; 128];
        // SAFETY: `text` is ours and its length is passed along; for another
        // program's window Windows answers from its own copy of the title.
        let len = unsafe { GetWindowTextW(window, text.as_mut_ptr(), text.len() as i32) };
        String::from_utf16_lossy(&text[..usize::try_from(len).unwrap_or(0)])
    }

    fn find() -> Option<HWND> {
        let class: Vec<u16> = "Valve001\0".encode_utf16().collect();
        let mut window: HWND = null_mut();
        loop {
            // SAFETY: `class` ends in a zero and outlives the call; a null
            // title means any title.
            window = unsafe { FindWindowExW(null_mut(), window, class.as_ptr(), null()) };
            if window.is_null() {
                return None;
            }
            if is_tf2_title(&title(window)) {
                return Some(window);
            }
        }
    }

    pub fn minimize() -> bool {
        let Some(window) = find() else { return false };
        // SAFETY: no pointers; a window that is gone by now makes it fail.
        unsafe { ShowWindowAsync(window, SW_SHOWMINNOACTIVE) };
        true
    }

    pub fn minimized() -> Option<bool> {
        // SAFETY: no pointers; a window that is gone by now is not minimized.
        find().map(|window| unsafe { IsIconic(window) } != 0)
    }

    pub fn hangs() -> Option<bool> {
        // SAFETY: no pointers; Windows answers from its own notes, TF2 isn't asked.
        find().map(|window| unsafe { IsHungAppWindow(window) } != 0)
    }

    pub fn close() -> AppResult<()> {
        let window = find().ok_or_else(|| {
            AppError::invalid("TF2 hasn't opened its window yet. Try again in a moment.")
        })?;
        // SAFETY: posts a message without pointers; a window that is gone by
        // now only makes the call fail.
        if unsafe { PostMessageW(window, WM_CLOSE, 0, 0) } != 0 {
            log::info!("asked TF2 to close");
            return Ok(());
        }
        // SAFETY: reads this thread's last error.
        let code = unsafe { GetLastError() };
        log::warn!("TF2 refused the close message: error {code}");
        Err(AppError::invalid(if code == ERROR_ACCESS_DENIED {
            "TF2 runs as administrator, so Windows doesn't let the launcher close it. Close it in the game."
        } else {
            "Couldn't close TF2. Close it in the game."
        }))
    }
}

#[cfg(not(target_os = "windows"))]
mod window {
    use super::{AppError, AppResult};

    pub fn close() -> AppResult<()> {
        Err(AppError::invalid("Close TF2 in the game."))
    }

    /// Nothing to wait for: only Windows minimizes it.
    pub fn minimize() -> bool {
        true
    }

    pub fn minimized() -> Option<bool> {
        None
    }

    pub fn hangs() -> Option<bool> {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_tf2s_own_window_is_closed() {
        for title in [
            "Team Fortress 2",
            "Team Fortress 2 - Direct3D 9 - 64 Bit",
            "Team Fortress 2 - Vulkan - 64 Bit",
        ] {
            assert!(is_tf2_title(title), "{title}");
        }
        for title in ["", "Counter-Strike Source", "Team Fortress 2 Classic", "Team Fortress 2: guide"] {
            assert!(!is_tf2_title(title), "{title}");
        }
    }

    #[test]
    fn without_a_note_the_button_stays_play() {
        let not_idle = |_: bool| None;
        assert!(!GameRun::of(None, not_idle).running);
        assert!(!GameRun::of(Some(false), not_idle).running);
        assert!(GameRun::of(Some(true), not_idle).running);
        let run = GameRun { can_stop: true, ..GameRun::of(Some(true), not_idle) };
        let json = serde_json::to_value(run).expect("json");
        assert_eq!(
            json,
            serde_json::json!({
                "running": true, "canStop": true, "idle": null, "kept": false, "auto": null, "updating": []
            })
        );
    }

    #[test]
    fn idle_mode_is_told_whether_tf2_runs() {
        let run = GameRun::of(Some(true), |running| running.then_some(IdlePhase::Running));
        assert_eq!(run.idle, Some(IdlePhase::Running));
        let json = serde_json::to_value(run).expect("json");
        assert_eq!(json["idle"], "running");
        assert_eq!(GameRun::of(None, |running| running.then_some(IdlePhase::Running)).idle, None);
    }
}
