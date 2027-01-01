//! In-app updates (tauri-plugin-updater), quiet by default.
//!
//! The app checks shortly after start and then every few hours. A new
//! version downloads in the background (minisign verified) and waits in
//! memory, and on disk for the next start (`saved`); the UI then shows a small
//! "Restart to update" prompt. A newer version that comes out before the
//! restart takes its place, so one restart is enough (`pace`). Restart runs the
//! installer with no window where that needs no elevation (see `install_kind`)
//! and opens the new version.
//!
//! The update endpoint and minisign public key are baked in at build time:
//! `TITAN_UPDATER_PUBKEY` (desktop.yml sets it to `plugins.updater.pubkey`
//! of `tauri.conf.json`) and optionally `TITAN_UPDATER_ENDPOINT`
//! (defaults to the endpoint in `tauri.conf.json`). Without a pubkey the
//! updater reports itself as not configured instead of failing.
//!
//! A portable launcher (#961) reads its own feed, `latest-portable.json`,
//! signed with the same key, and replaces its exe in place (`portable`).

pub mod install_kind;
mod pace;
pub mod portable;
mod report;
mod saved;
mod trouble;

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, Runtime};
use tauri_plugin_updater::{Update, UpdaterExt};

use crate::error::{AppError, AppResult};
use crate::notices::spread;
use crate::state::{describe_job, AppState};

pub use install_kind::configure;
use pace::{after_failure, after_outage, count_failures, next_check, spread_out, Next};
use trouble::{advice, download_step};

/// Every change of [`UpdateStatus`], with the whole status as payload.
pub const EVENT_UPDATE_STATUS: &str = "updater://status";
/// First check after start: late enough not to compete with the first
/// screen's requests.
const FIRST_CHECK_DELAY: Duration = Duration::from_secs(20);
/// Download progress events at most this often.
const PROGRESS_EVERY: Duration = Duration::from_millis(250);

/// Build-time values; CI exports unset repository variables as empty
/// strings, so empty means "not set".
fn non_empty(value: Option<&'static str>) -> Option<&'static str> {
    value.map(str::trim).filter(|v| !v.is_empty())
}

pub fn pubkey() -> Option<&'static str> {
    non_empty(option_env!("TITAN_UPDATER_PUBKEY"))
}

/// Endpoint override; `None` uses the one in `tauri.conf.json`.
fn endpoint() -> Option<&'static str> {
    non_empty(option_env!("TITAN_UPDATER_ENDPOINT"))
}

fn updater(app: &AppHandle) -> AppResult<tauri_plugin_updater::Updater> {
    let key = pubkey().ok_or_else(|| AppError::Updater("This launcher can't update itself.".into()))?;
    let leaving = app.clone();
    let mut builder = app.updater_builder().pubkey(key).on_before_exit(move || {
        leaving.state::<UpdaterSlot>().left.store(true, Ordering::Release);
        crate::leave(&leaving);
        // What the plugin does here when it is not told otherwise.
        leaving.cleanup_before_exit();
    });
    let endpoint = if crate::portable::is_portable() {
        Some(portable::endpoint())
    } else {
        endpoint()
    };
    if let Some(endpoint) = endpoint {
        let url = url::Url::parse(endpoint).map_err(|e| AppError::Updater(e.to_string()))?;
        builder = builder
            .endpoints(vec![url])
            .map_err(|e| AppError::Updater(e.to_string()))?;
    }
    builder.build().map_err(|e| AppError::Updater(e.to_string()))
}

/// Where the update flow is. Serialized flat into [`UpdateStatus`] with a
/// `phase` field (`idle`, `checking`, `upToDate`, `downloading`, `ready`,
/// `error`).
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(tag = "phase", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum Phase {
    /// Not checked yet in this run.
    #[default]
    Idle,
    Checking,
    UpToDate,
    Downloading { version: String, downloaded: u64, total: Option<u64> },
    /// Downloaded and verified; a restart installs it.
    Ready { version: String, notes: Option<String> },
    /// The last check or download failed; the next check retries. The message
    /// is for people, what happened is in the log.
    Error { message: String },
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct UpdateStatus {
    pub configured: bool,
    pub current_version: String,
    /// The player chose "Later": the prompt stays away until the next start.
    pub later: bool,
    #[serde(flatten)]
    pub phase: Phase,
}

/// A verified download waiting for the restart.
struct Ready {
    update: Update,
    bytes: Vec<u8>,
}

/// Updater state, managed by Tauri.
#[derive(Default)]
pub struct UpdaterSlot {
    phase: Mutex<Phase>,
    ready: Mutex<Option<Ready>>,
    /// A check or download is running.
    busy: AtomicBool,
    /// The plugin said goodbye for the installer: no window or tray icon is left.
    left: AtomicBool,
    /// See [`UpdateStatus::later`]. Kept here: the window goes while in the tray.
    later: AtomicBool,
    /// The last check, download or install failed, also one out of sight.
    failed: AtomicBool,
    /// Steps already reported in this update attempt (#854).
    reported: Mutex<Vec<&'static str>>,
}

impl UpdaterSlot {
    fn phase(&self) -> Phase {
        self.phase.lock().map(|p| p.clone()).unwrap_or_default()
    }

    /// The version that waits for the restart.
    fn waiting(&self) -> Option<String> {
        self.ready.lock().ok()?.as_ref().map(|ready| ready.update.version.clone())
    }
}

fn status<R: Runtime>(app: &AppHandle<R>, phase: Phase) -> UpdateStatus {
    UpdateStatus {
        configured: pubkey().is_some(),
        current_version: app.package_info().version.to_string(),
        later: app.state::<UpdaterSlot>().later.load(Ordering::Acquire),
        phase,
    }
}

fn set_phase<R: Runtime>(app: &AppHandle<R>, phase: Phase) {
    let slot = app.state::<UpdaterSlot>();
    if let Ok(mut current) = slot.phase.lock() {
        *current = phase.clone();
    }
    let _ = app.emit(EVENT_UPDATE_STATUS, status(app, phase));
}

/// Checks and, when a new version exists, downloads it. Returns the phase
/// it ended in, `Error` after any failure. While a finished download waits for
/// the restart this happens out of sight: that one stays ready until a newer
/// one takes its place.
async fn check_and_download(app: &AppHandle) -> Phase {
    if pubkey().is_none() {
        return Phase::Idle;
    }
    let slot = app.state::<UpdaterSlot>();
    let out_of_sight = slot.waiting().is_some();
    // A try after a failed one is still the same attempt: reported once.
    if !slot.failed.swap(false, Ordering::AcqRel) {
        if let Ok(mut reported) = slot.reported.lock() {
            reported.clear();
        }
    }
    if !out_of_sight {
        set_phase(app, Phase::Checking);
    }
    let checked = match updater(app) {
        Ok(updater) => match tokio::time::timeout(trouble::CHECK_LIMIT, updater.check()).await {
            Ok(checked) => checked.map_err(|e| e.to_string()),
            Err(_) => Err(format!("no answer in {} s", trouble::CHECK_LIMIT.as_secs())),
        },
        Err(e) => Err(e.to_string()),
    };
    let offered = match checked {
        Ok(offered) => offered,
        Err(message) => return fail(app, "check", message),
    };
    let next = Next::after(slot.waiting().as_deref(), offered.as_ref().map(|update| update.version.as_str()));
    let update = match offered {
        Some(_) if next == Next::Keep => return slot.phase(),
        Some(update) => update,
        None => {
            if let Ok(mut ready) = slot.ready.lock() {
                *ready = None;
            }
            saved::clear(app).await;
            set_phase(app, Phase::UpToDate);
            return Phase::UpToDate;
        }
    };
    let version = update.version.clone();
    if let Some(bytes) = saved::load(app, &update).await {
        log::info!("update {version} was downloaded before");
        return ready(app, update, bytes);
    }
    log::info!("update {version} found; downloading in the background");
    if !out_of_sight {
        set_phase(app, downloading(&version, 0, None));
    }
    let mut downloaded = 0u64;
    let mut last = Instant::now();
    let progress = app.clone();
    let progress_version = version.clone();
    let heard = Arc::new(Mutex::new(Instant::now()));
    let chunk_heard = Arc::clone(&heard);
    let download = update.download(
        move |chunk, total| {
            if let Ok(mut at) = chunk_heard.lock() {
                *at = Instant::now();
            }
            downloaded += chunk as u64;
            if !out_of_sight && last.elapsed() >= PROGRESS_EVERY {
                last = Instant::now();
                set_phase(&progress, downloading(&progress_version, downloaded, total));
            }
        },
        || {},
    );
    let Some(result) = trouble::unless_stalled(download, &heard, trouble::STALL_LIMIT).await else {
        return fail(app, "download", format!("nothing arrived for {} s", trouble::STALL_LIMIT.as_secs()));
    };
    match result {
        Ok(bytes) => {
            log::info!("update {version} downloaded and verified ({} bytes)", bytes.len());
            saved::save(app, &version, &bytes).await;
            ready(app, update, bytes)
        }
        Err(e) => fail(app, download_step(&e), e.to_string()),
    }
}

/// The update waits for the restart.
fn ready<R: Runtime>(app: &AppHandle<R>, update: Update, bytes: Vec<u8>) -> Phase {
    let phase = Phase::Ready { version: update.version.clone(), notes: update.body.clone() };
    if let Ok(mut ready) = app.state::<UpdaterSlot>().ready.lock() {
        *ready = Some(Ready { update, bytes });
    }
    set_phase(app, phase.clone());
    phase
}

fn downloading(version: &str, downloaded: u64, total: Option<u64>) -> Phase {
    Phase::Downloading { version: version.to_owned(), downloaded, total }
}

fn fail<R: Runtime>(app: &AppHandle<R>, step: &'static str, message: String) -> Phase {
    fail_saying(app, step, message, advice(step))
}

/// [`fail`] with words of its own for what the player can do.
fn fail_saying<R: Runtime>(app: &AppHandle<R>, step: &'static str, message: String, shown: &str) -> Phase {
    log::warn!("update {step} failed: {message}");
    if step == "download" {
        // Perhaps the internet is gone: then the next try is when it is back.
        app.state::<AppState>().offline.suspect();
    }
    let first = app
        .state::<UpdaterSlot>()
        .reported
        .lock()
        .map(|mut reported| report::should_report(&mut reported, step))
        .unwrap_or(false);
    if first {
        report::report_failure(app, step, &message);
    }
    let slot = app.state::<UpdaterSlot>();
    slot.failed.store(true, Ordering::Release);
    let (ended, shown) = after_failure(slot.waiting().is_some(), shown);
    if let Some(phase) = shown {
        set_phase(app, phase);
    }
    ended
}

/// Checks unless a check is running already (`None`).
async fn run_check(app: &AppHandle) -> Option<Phase> {
    let slot = app.state::<UpdaterSlot>();
    if slot.busy.swap(true, Ordering::AcqRel) {
        return None;
    }
    let phase = check_and_download(app).await;
    slot.busy.store(false, Ordering::Release);
    Some(phase)
}

/// The background loop: a first check after start, then one every
/// few hours, sooner after a failure (`pace`) and when titan.tf is back
/// after an outage. Nothing runs in builds without an update key.
pub fn spawn_background_checks(app: &AppHandle) {
    if pubkey().is_none() {
        log::info!("updates are not configured for this build");
        return;
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(FIRST_CHECK_DELAY).await;
        let state = app.state::<AppState>();
        let mut failures = 0;
        loop {
            let ended = run_check(&app).await;
            failures = count_failures(failures, ended.as_ref());
            tokio::select! {
                () = tokio::time::sleep(spread_out(next_check(failures, ended.is_none()), spread())) => {}
                () = state.offline.back_online() => {
                    failures = 0;
                    tokio::time::sleep(after_outage(spread())).await;
                }
            }
        }
    });
}

#[tauri::command]
pub fn update_status(app: AppHandle) -> UpdateStatus {
    let phase = app.state::<UpdaterSlot>().phase();
    status(&app, phase)
}

/// "Check for updates" in Settings: starts a check (and download) now. The
/// result arrives as `updater://status` events.
#[tauri::command]
pub fn check_for_update(app: AppHandle) -> UpdateStatus {
    let checking = app.clone();
    tauri::async_runtime::spawn(async move { run_check(&checking).await });
    let phase = app.state::<UpdaterSlot>().phase();
    status(&app, phase)
}

/// "Later" on the prompt.
#[tauri::command]
pub fn dismiss_update(app: AppHandle) -> UpdateStatus {
    put_off(&app)
}

fn put_off<R: Runtime>(app: &AppHandle<R>) -> UpdateStatus {
    let slot = app.state::<UpdaterSlot>();
    slot.later.store(true, Ordering::Release);
    status(app, slot.phase())
}

/// Installs the downloaded update and restarts into the new version. On
/// Windows the plugin starts the installer and exits; the installer opens
/// the app again when it is done. Refused while content work is running,
/// so a restart never cuts a pack install or a backup in half.
#[tauri::command]
pub fn install_update(app: AppHandle, state: tauri::State<'_, AppState>) -> AppResult<()> {
    if let Some(job) = state.running_jobs().first() {
        return Err(AppError::Busy(describe_job(job)));
    }
    let slot = app.state::<UpdaterSlot>();
    let ready = slot
        .ready
        .lock()
        .map_err(|_| AppError::Updater("The update isn't ready yet. Try again.".into()))?
        .take()
        .ok_or_else(|| AppError::Updater("There is no update to install.".into()))?;
    log::info!("installing update {}", ready.update.version);
    let installed = if crate::portable::is_portable() {
        portable::install(&ready.bytes).map_err(|e| (trouble::portable_kind(&e), e.to_string()))
    } else {
        ready.update.install(&ready.bytes).map_err(|e| (trouble::installer_kind(&e), e.to_string()))
    };
    if let Err((kind, message)) = installed {
        let shown = trouble::install_advice(kind, crate::portable::is_portable()).unwrap_or(advice("install"));
        fail_saying(&app, "install", message, shown);
        if slot.left.load(Ordering::Acquire) {
            // The installer never started (#3894): say why, then open again.
            crate::portable::alert(shown);
            app.restart();
        }
        return Err(AppError::Updater(shown.into()));
    }
    crate::leave(&app);
    app.restart()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn empty_build_values_are_unset() {
        assert_eq!(non_empty(Some("")), None);
        assert_eq!(non_empty(Some("  \n")), None);
        assert_eq!(non_empty(None), None);
        assert_eq!(non_empty(Some(" https://x/latest.json ")), Some("https://x/latest.json"));
    }

    fn json_of(phase: Phase) -> serde_json::Value {
        serde_json::to_value(UpdateStatus {
            configured: true,
            current_version: "0.1.0".into(),
            later: false,
            phase,
        })
        .unwrap()
    }

    #[test]
    fn status_is_flat_with_a_phase_tag() {
        assert_eq!(
            json_of(Phase::UpToDate),
            json!({ "configured": true, "currentVersion": "0.1.0", "later": false, "phase": "upToDate" })
        );
        assert_eq!(
            json_of(downloading("0.1.1", 512, Some(2048))),
            json!({
                "configured": true,
                "currentVersion": "0.1.0",
                "later": false,
                "phase": "downloading",
                "version": "0.1.1",
                "downloaded": 512,
                "total": 2048
            })
        );
        assert_eq!(
            json_of(Phase::Ready { version: "0.1.1".into(), notes: None }),
            json!({
                "configured": true,
                "currentVersion": "0.1.0",
                "later": false,
                "phase": "ready",
                "version": "0.1.1",
                "notes": null
            })
        );
        assert_eq!(json_of(Phase::Error { message: "offline".into() })["message"], "offline");
    }

    #[test]
    fn signature_errors_are_their_own_step() {
        let bad = tauri_plugin_updater::Error::SignatureUtf8("x".into());
        assert_eq!(download_step(&bad), "signature");
        let offline = tauri_plugin_updater::Error::Network("timed out".into());
        assert_eq!(download_step(&offline), "download");
    }

    #[test]
    fn later_holds_for_a_page_that_loads_again() {
        let app = tauri::test::mock_app();
        app.manage(UpdaterSlot::default());
        let waiting = Phase::Ready { version: "0.1.1".into(), notes: None };
        assert!(!status(app.handle(), waiting.clone()).later);
        assert!(put_off(app.handle()).later);
        assert!(status(app.handle(), waiting).later);
    }

    #[test]
    fn slot_starts_idle() {
        assert_eq!(UpdaterSlot::default().phase(), Phase::Idle);
    }
}
