//! Whether the launcher is the window in front.
//!
//! A window that opens behind the game counts as focused inside its own
//! process: Tauri and WebView2 both say so until somebody clicks into it once
//! (#2734). Only Windows itself knows which window the player has in front.

use tauri::{Runtime, Window};

/// The player has a window of the launcher (its file dialogs count) in front
/// of everything else.
pub fn is_in_front<R: Runtime>(window: &Window<R>) -> bool {
    #[cfg(windows)]
    if let Some(process) = process_in_front() {
        return process == std::process::id();
    }
    window.is_focused().unwrap_or(true)
}

/// None while no window is in front, such as when one is just closing.
#[cfg(windows)]
fn process_in_front() -> Option<u32> {
    use windows_sys::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, GetWindowThreadProcessId};

    let mut process = 0;
    // SAFETY: plain calls; a window that is gone by the second one only gives 0.
    let thread = unsafe {
        let window = GetForegroundWindow();
        if window.is_null() {
            return None;
        }
        GetWindowThreadProcessId(window, &mut process)
    };
    (thread != 0).then_some(process)
}

/// For the page, whose own `document.hasFocus()` can be wrong.
#[tauri::command]
pub fn window_in_front<R: Runtime>(window: Window<R>) -> bool {
    is_in_front(&window)
}
