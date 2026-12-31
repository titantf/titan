//! The backup or restore that runs now, also for a page that loads meanwhile
//! (#5651): the window comes back from the tray, or the player returns to
//! Installations.

use std::sync::Mutex;

use serde::Serialize;
use tauri::{AppHandle, Emitter, Runtime};

/// The progress ([`BackupProgress`]), and `null` once nothing runs.
pub const EVENT_BACKUP: &str = "custom://backup";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupProgress {
    pub files_done: u64,
    /// 0 while the files are being counted.
    pub files_total: u64,
    pub restoring: bool,
}

/// `AppState` lets one run at a time (`JOB_BACKUP`).
static NOW: Mutex<Option<BackupProgress>> = Mutex::new(None);

pub fn now() -> Option<BackupProgress> {
    *NOW.lock().unwrap_or_else(|e| e.into_inner())
}

/// Shown from its start until it is dropped, however it ends.
pub struct Run<R: Runtime> {
    app: AppHandle<R>,
    restoring: bool,
}

impl<R: Runtime> Run<R> {
    pub fn start(app: &AppHandle<R>, restoring: bool) -> Self {
        let run = Self { app: app.clone(), restoring };
        run.step(0, 0);
        run
    }

    pub fn step(&self, files_done: u64, files_total: u64) {
        self.show(Some(BackupProgress { files_done, files_total, restoring: self.restoring }));
    }

    fn show(&self, progress: Option<BackupProgress>) {
        *NOW.lock().unwrap_or_else(|e| e.into_inner()) = progress;
        if let Err(e) = self.app.emit(EVENT_BACKUP, progress) {
            log::debug!("backup progress emit failed: {e}");
        }
    }
}

impl<R: Runtime> Drop for Run<R> {
    fn drop(&mut self) {
        self.show(None);
    }
}

#[cfg(test)]
mod tests {
    use std::sync::Arc;

    use tauri::Listener;

    use super::*;

    #[test]
    fn a_page_that_loads_meanwhile_sees_it_until_it_ends() {
        let app = tauri::test::mock_app();
        let told = Arc::new(Mutex::new(Vec::new()));
        let seen = Arc::clone(&told);
        app.listen(EVENT_BACKUP, move |event| seen.lock().expect("lock").push(event.payload().to_owned()));
        let run = Run::start(app.handle(), true);
        assert_eq!(now(), Some(BackupProgress { files_done: 0, files_total: 0, restoring: true }));
        run.step(2, 5);
        assert_eq!(now(), Some(BackupProgress { files_done: 2, files_total: 5, restoring: true }));
        drop(run);
        assert_eq!(now(), None);
        let told = told.lock().expect("lock");
        assert_eq!(told.len(), 3);
        assert_eq!(told[1], r#"{"filesDone":2,"filesTotal":5,"restoring":true}"#);
        assert_eq!(told[2], "null");
    }
}
