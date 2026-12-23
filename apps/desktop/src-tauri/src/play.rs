//! Whether TF2 is running, and Stop: the PLAY button's other face.
//!
//! Running comes from Steam's own note (`steam/running.rs`). Stop posts the
//! same "close" message Windows sends when you click a window's X, to TF2's
//! window only. Nothing opens, reads or ends the game's process, so there is
//! nothing here for an anti-cheat to mind. The one exception is the text-mode
//! TF2 Idle mode started (`idle.rs`): Windows is asked once which options it
//! got, and as it may have no window to close, its Stop ends the process when
//! it ignores the close message.

use serde::Serialize;

use crate::error::{AppError, AppResult};
use crate::idle::{self, IdlePhase};
use crate::steam::running;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GameRun {
    pub running: bool,
    /// Whether Stop can close TF2's window here (Windows only).
    pub can_stop: bool,
    /// Idle mode's TF2: starting, running, or open without text mode.
    pub idle: Option<IdlePhase>,
}

impl GameRun {
    /// `None`: Steam keeps no note here, so the button stays PLAY.
    fn of(note: Option<bool>, idle: impl FnOnce(bool) -> Option<IdlePhase>) -> Self {
        let running = note == Some(true);
        Self {
            running,
            can_stop: cfg!(target_os = "windows"),
            idle: idle(running),
        }
    }
}

#[tauri::command]
pub async fn tf2_state() -> AppResult<GameRun> {
    Ok(tokio::task::spawn_blocking(|| GameRun::of(running::tf2_running(), idle::observe)).await?)
}

/// Asks TF2 to close, like its X; Idle mode's TF2 is ended when it ignores
/// that. The UI then waits for Steam's note to clear.
#[tauri::command]
pub async fn stop_tf2() -> AppResult<()> {
    tokio::task::spawn_blocking(|| {
        if running::tf2_running() != Some(true) {
            // It closed by itself between two looks: nothing left to do.
            Ok(())
        } else if idle::is_running() {
            idle::stop()
        } else {
            window::close()
        }
    })
    .await?
}

/// PLAY's Stop: `WM_CLOSE` to TF2's game window (Windows).
pub fn close_window() -> AppResult<()> {
    window::close()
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
        FindWindowExW, GetWindowTextW, PostMessageW, WM_CLOSE,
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
        let json = serde_json::to_value(GameRun { running: true, can_stop: true, idle: None }).expect("json");
        assert_eq!(json, serde_json::json!({ "running": true, "canStop": true, "idle": null }));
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
