//! What can go wrong while the launcher updates itself: a server that stops
//! answering, and an install that says why it failed.

use std::future::Future;
use std::io::ErrorKind;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use crate::error::AppError;
use crate::friendly::DRIVE_FULL;

/// The feed is a few lines: no answer after this long is no answer.
pub const CHECK_LIMIT: Duration = Duration::from_secs(30);
/// A download may take long, but not without a single byte for this long.
pub const STALL_LIMIT: Duration = Duration::from_secs(60);

/// Runs `work` for as long as something is `heard` from it: `None` once
/// `limit` has passed since the last time. The plugin's own download waits for
/// ever on a connection that went quiet.
pub async fn unless_stalled<T>(work: impl Future<Output = T>, heard: &Mutex<Instant>, limit: Duration) -> Option<T> {
    let mut work = std::pin::pin!(work);
    loop {
        let quiet = heard.lock().map(|at| at.elapsed()).unwrap_or_default();
        let left = limit.checked_sub(quiet).filter(|left| !left.is_zero())?;
        tokio::select! {
            done = &mut work => return Some(done),
            () = tokio::time::sleep(left) => {}
        }
    }
}

/// What the app says about a failed step.
pub fn advice(step: &str) -> &'static str {
    match step {
        "download" => "The update didn't finish downloading. Check your internet and try again.",
        "signature" => "The update arrived damaged. Try again.",
        "install" => "The update couldn't be installed. Restart the launcher and try again.",
        _ => "Couldn't check for updates. Check your internet and try again.",
    }
}

/// Download errors from a bad or missing minisign signature.
pub fn download_step(error: &tauri_plugin_updater::Error) -> &'static str {
    use tauri_plugin_updater::Error;
    match error {
        Error::Minisign(_) | Error::Base64(_) | Error::SignatureUtf8(_) => "signature",
        _ => "download",
    }
}

/// Why an update couldn't be installed, when the player can do something about
/// it. `portable`: the launcher replaces its own file.
pub fn install_advice(kind: Option<ErrorKind>, portable: bool) -> Option<&'static str> {
    match kind? {
        ErrorKind::StorageFull => Some(DRIVE_FULL),
        ErrorKind::PermissionDenied | ErrorKind::ReadOnlyFilesystem if portable => {
            Some("The launcher isn't allowed to change its own folder. Move it to another folder and try again.")
        }
        ErrorKind::PermissionDenied => Some(
            "Another program, such as your antivirus, stopped the update. Try again, or get the launcher from titan.tf.",
        ),
        _ => None,
    }
}

/// The file error behind a failed install of the portable launcher.
pub fn portable_kind(error: &AppError) -> Option<ErrorKind> {
    match error {
        AppError::Io(e) => Some(e.kind()),
        _ => None,
    }
}

/// The file error behind a failed install by the plugin.
pub fn installer_kind(error: &tauri_plugin_updater::Error) -> Option<ErrorKind> {
    match error {
        tauri_plugin_updater::Error::Io(e) => Some(e.kind()),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const LIMIT: Duration = Duration::from_millis(200);

    #[tokio::test]
    async fn a_quiet_download_ends() {
        let heard = Mutex::new(Instant::now());
        let done = unless_stalled(std::future::pending::<()>(), &heard, LIMIT).await;
        assert!(done.is_none());
    }

    #[tokio::test]
    async fn a_slow_download_that_still_moves_goes_on() {
        let heard = Mutex::new(Instant::now());
        let work = async {
            for _ in 0..6 {
                tokio::time::sleep(LIMIT / 4).await;
                *heard.lock().expect("heard") = Instant::now();
            }
            "done"
        };
        assert_eq!(unless_stalled(work, &heard, LIMIT).await, Some("done"));
    }

    #[test]
    fn a_failed_install_says_what_helps() {
        let full = AppError::Io(ErrorKind::StorageFull.into());
        assert_eq!(install_advice(portable_kind(&full), true), Some(DRIVE_FULL));
        let refused = tauri_plugin_updater::Error::Io(ErrorKind::PermissionDenied.into());
        let stopped = install_advice(installer_kind(&refused), false).expect("advice");
        assert!(stopped.contains("your antivirus"), "{stopped}");
        let own_folder = install_advice(Some(ErrorKind::PermissionDenied), true).expect("advice");
        assert!(own_folder.contains("Move it to another folder"), "{own_folder}");
        assert_eq!(install_advice(portable_kind(&AppError::Cancelled), true), None);
    }
}
