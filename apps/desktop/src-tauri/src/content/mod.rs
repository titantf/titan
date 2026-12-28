//! Titan content packs: list / install / update / verify / repair / uninstall
//! into `tf/custom/titan-<key>/`, or into the Pictures folder for packs whose
//! target is `pictures` (see [`pictures`]).
//!
//! Install pipeline: fetch manifest → validate → delta plan against the
//! installed state → disk-space check → stage into
//! `tf/titan_staging/packs/<key>` (unchanged files, and files another installed
//! pack already has ([`shared`]), hard-linked or copied and re-hashed; the rest
//! downloaded in parallel with resume/retry and sha256 verification) → atomic
//! swap (rename current → `.old`, staging → target, delete `.old`; an
//! interrupted swap is recovered at the next job or auto-update look). A pack
//! that is turned off waits in `tf/custom_disabled` instead
//! ([`PackPaths::aside`]). Files TF2 may have open are swapped once it has
//! closed.

mod auto_update;
pub mod before_play;
pub mod cancel;
mod collections;
mod damage;
mod disk;
pub mod download;
mod fetch;
pub mod files;
mod lanes;
pub mod leave;
mod listing;
pub mod manifest;
pub mod mods;
mod moved;
pub mod pictures;
pub mod queue;
mod report;
pub mod shared;
pub mod speed;
mod staged;
mod uninstall;
mod verify;

use std::collections::HashSet;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::Serialize;
use tauri::{AppHandle, Manager, Runtime, State};
use tokio_util::sync::CancellationToken;

use self::disk::{
    available_space, check_replace, drop_staging, hard_links_supported, other_drive_has_room, prune, read_local,
    remove_dir_if_exists, scan_disk, swap_into_place, write_state, PackPaths,
};
pub use self::files::PackFile;
pub use self::listing::{ContentOverview, PackView};
use self::listing::{list_content_packs_in, local_info, local_packs, PacksResponse};
use self::queue::emit;
use self::staged::{not_staged, stage_reused, until_cancelled};
use self::manifest::{is_valid_key, join_safe, InstallMode, LocalFile, LocalPack, Manifest, PackTarget};
use crate::api;
use crate::error::{AppError, AppResult};
use crate::fsutil;
use crate::offline::Keep;
use crate::state::AppState;
use crate::steam::running::tf2_running;

pub const EVENT_PROGRESS: &str = "content://progress";
/// Free space kept in reserve on top of the download size.
const DISK_MARGIN: u64 = 64 * 1024 * 1024;
const TICK: Duration = Duration::from_millis(200);

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Phase {
    Fetching,
    Planning,
    Staging,
    Downloading,
    Verifying,
    Installing,
    Done,
    Cancelled,
    Failed,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProgressEvent {
    pub key: String,
    pub phase: Phase,
    pub bytes_done: u64,
    pub bytes_total: u64,
    pub files_done: u64,
    pub files_total: u64,
    /// 0 while it isn't known, and while TF2 runs.
    pub bytes_per_sec: u64,
    /// The data centre the files come from ("SIN"), once one said so.
    pub served_from: Option<String>,
    pub message: Option<String>,
}

impl ProgressEvent {
    fn new(key: &str, phase: Phase) -> Self {
        Self {
            key: key.to_owned(),
            phase,
            bytes_done: 0,
            bytes_total: 0,
            files_done: 0,
            files_total: 0,
            bytes_per_sec: 0,
            served_from: None,
            message: None,
        }
    }
}

pub fn job_key(key: &str) -> String {
    format!("content:{key}")
}

fn now_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or_default()
}

#[tauri::command]
pub async fn list_content_packs(state: State<'_, AppState>) -> AppResult<ContentOverview> {
    list_content_packs_in(&state).await
}

/* ----------------------------- install/update ----------------------------- */

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallReport {
    pub key: String,
    pub version: String,
    pub downloaded_files: u64,
    pub downloaded_bytes: u64,
    pub reused_files: u64,
    pub removed_files: u64,
    pub up_to_date: bool,
    /// Packs that took over files this update drops (see [`moved`]).
    pub moved: Vec<moved::MovedPack>,
    /// HUDs that a newly installed HUD took the place of (see [`mods`]).
    pub turned_off: Vec<String>,
    /// Edited files that this version replaced, now in `#your-edits`.
    pub saved_edits: u64,
}

fn manifest_path(key: &str) -> String {
    format!("/content/packs/{key}/manifest")
}

/// A pack's file list; the last known one while titan.tf can't be reached.
async fn fetch_manifest(state: &AppState, key: &str) -> AppResult<api::Kept<Manifest>> {
    let kept: api::Kept<Manifest> = api::get_kept(state, &manifest_path(key), manifest::MAX_MANIFEST_BYTES, Keep::Public).await?;
    manifest::validate_manifest(&kept.value)?;
    if kept.value.summary.key != key {
        return Err(AppError::invalid("manifest key mismatch"));
    }
    Ok(kept)
}

fn local_state(manifest: &Manifest, files: Vec<LocalFile>) -> LocalPack {
    LocalPack {
        key: manifest.summary.key.clone(),
        name: manifest.summary.name.clone(),
        version: manifest.summary.version.clone(),
        tree_hash: manifest.summary.tree_hash.clone(),
        installed_at: now_secs(),
        files,
    }
}

/// [`install_files`], and what is left when it fills the drive.
async fn run_install<R: Runtime>(
    app: &AppHandle<R>,
    state: &AppState,
    key: &str,
    mode: InstallMode,
    cancel: &CancellationToken,
    donor: Option<&moved::Donor>,
) -> AppResult<InstallReport> {
    let result = install_files(app, state, key, mode, cancel, donor).await;
    if result.as_ref().is_err_and(AppError::is_drive_full) {
        if let Ok(tf2) = state.tf2().await {
            drop_staging(&PackPaths::new(&tf2, key).staging).await;
        }
    }
    result
}

async fn install_files<R: Runtime>(
    app: &AppHandle<R>,
    state: &AppState,
    key: &str,
    mode: InstallMode,
    cancel: &CancellationToken,
    donor: Option<&moved::Donor>,
) -> AppResult<InstallReport> {
    emit(app, ProgressEvent::new(key, Phase::Fetching));
    if let Some(m) = mods::find(key) {
        return mods::install(app, state, m, mode, cancel).await;
    }
    let kept = fetch::manifest_for(state, key, mode, cancel).await?;
    if kept.value.summary.target == PackTarget::Pictures && donor.is_none() {
        return pictures::install(app, state, kept, mode, cancel).await;
    }
    let api::Kept { value: manifest, stale } = kept;
    let tf2 = state.tf2().await?;
    let paths = PackPaths::new(&tf2, key);
    paths.recover().await?;
    let (target, disabled) = paths.current();
    let target = target.to_path_buf();

    emit(app, ProgressEvent::new(key, Phase::Planning));
    let recorded = read_local(&target).await;
    let local_files = match (&recorded, mode) {
        _ if donor.is_some() => donor.map(|d| d.files.clone()).unwrap_or_default(),
        (_, InstallMode::Fresh) => Vec::new(),
        (Some(local), InstallMode::Install) if local.key == key => damage::kept(&target, &local.files).await,
        _ => {
            let (app, key_owned) = (app.clone(), key.to_owned());
            scan_disk(target.clone(), cancel.clone(), move |files_done, files_total| {
                emit(
                    &app,
                    ProgressEvent {
                        files_done,
                        files_total,
                        ..ProgressEvent::new(&key_owned, Phase::Planning)
                    },
                );
            })
            .await?
        }
    };
    let mut plan = manifest::plan(&manifest, &local_files);
    if mode == InstallMode::Repair {
        damage::leave_rewritten(&mut plan, &local_files);
    }
    // The saved list can't say that there is nothing newer (#3581).
    if let Some(e) = stale.filter(|_| mode != InstallMode::Repair && plan.is_noop() && target.is_dir()) {
        return Err(e);
    }
    // Unchanged files come from the current install.
    let source = donor.map_or(&target, |d| &d.dir).clone();
    let own = shared::files_in(key, &source, &local_files);
    if cancel.is_cancelled() {
        return Err(AppError::Cancelled);
    }
    let mut moved = Vec::new();
    if donor.is_some() {
        // The donor's other files are not this pack's to remove.
        plan.remove.clear();
    } else {
        let files = recorded.as_ref().map_or(local_files, |l| l.files.clone());
        let old = moved::Donor { dir: target.clone(), files, disabled };
        moved = moved::install_moved_packs(app, state, &tf2, &manifest, &old, cancel).await?;
    }

    let up_to_date = plan.is_noop()
        && recorded
            .as_ref()
            .is_some_and(|l| l.tree_hash == manifest.summary.tree_hash);
    if plan.is_noop() && target.is_dir() {
        // Files match; refresh the state file (version label may differ).
        let files = manifest.files.iter().cloned().map(LocalFile::from).collect();
        write_state(&target, &local_state(&manifest, files)).await?;
        return Ok(InstallReport {
            key: key.to_owned(),
            version: manifest.summary.version,
            downloaded_files: 0,
            downloaded_bytes: 0,
            reused_files: plan.keep.len() as u64,
            removed_files: 0,
            up_to_date,
            moved,
            turned_off: Vec::new(),
            saved_edits: 0,
        });
    }

    // Files already fully staged by an interrupted run are reused.
    fsutil::create_dir_all(&paths.staging).await?;
    if let Some(parent) = target.parent() {
        fsutil::check_access(parent).await?;
    }
    let mut pending = not_staged(app, key, &plan.download, &paths.staging, cancel).await?;

    // Files that only got another name, or that another installed pack has,
    // come from there (not in a clean copy).
    let mut reuse = shared::in_dir(&plan.keep, &source)?;
    let mut copied = plan.keep_bytes();
    if mode != InstallMode::Fresh {
        let mut places = shared::installed_files(&tf2, Some(key)).await;
        places.extend(own);
        let found = shared::take(&mut pending, &places);
        copied = found.iter().map(|(f, _)| f.size).fold(copied, u64::saturating_add);
        reuse.extend(found);
    }
    // A file that is in the pack twice is downloaded once.
    let twins = shared::twins(&manifest.files, &mut pending);
    copied = twins.iter().map(|(f, _)| f.size).fold(copied, u64::saturating_add);

    // Disk space: what is left to download, plus the reused files when they have
    // to be copied (no hard links on exFAT / FAT32 or from another drive), plus
    // a margin. A `tf/custom` on another drive needs room for the whole pack.
    let whole = manifest.files.iter().map(|f| f.size).fold(DISK_MARGIN, u64::saturating_add);
    let across = other_drive_has_room(&paths.staging, &target, whole).await?;
    let links = !across && hard_links_supported(paths.staging.clone()).await;
    let needed = download::bytes_left(&pending, &paths.staging)
        .await?
        .saturating_add(if links { 0 } else { copied })
        .saturating_add(DISK_MARGIN);
    let available = available_space(&paths.staging)?;
    if available < needed {
        return Err(AppError::DiskSpace { needed, available });
    }

    // Stage the reused files and re-hash them: the recorded state is not
    // trusted, anything that doesn't match is fetched.
    let refetch = stage_reused(app, key, &reuse, &paths.staging, cancel).await?;
    let mut reused_files = (reuse.len() - refetch.len()) as u64;
    pending.extend(refetch);
    fetch::download_pending(app, state, key, &pending, &paths.staging, cancel).await?;

    if !twins.is_empty() {
        let twins = twins
            .into_iter()
            .map(|(file, same)| Ok((file, join_safe(&paths.staging, &same)?)))
            .collect::<AppResult<Vec<_>>>()?;
        let refetch = stage_reused(app, key, &twins, &paths.staging, cancel).await?;
        reused_files += (twins.len() - refetch.len()) as u64;
        if !refetch.is_empty() {
            fetch::download_pending(app, state, key, &refetch, &paths.staging, cancel).await?;
            pending.extend(refetch);
        }
    }
    let bytes_total: u64 = pending.iter().map(|f| f.size).fold(0, u64::saturating_add);
    let files_total = pending.len() as u64;

    // Final layout check: every manifest file present with the right size
    // (contents were hashed while downloading / staging).
    emit(app, ProgressEvent::new(key, Phase::Verifying));
    for file in &manifest.files {
        let path = join_safe(&paths.staging, &file.path)?;
        let size = tokio::fs::metadata(&path).await.map(|m| m.len()).map_err(|_| AppError::Removed {
            path: file.path.clone(),
        })?;
        if size != file.size {
            return Err(AppError::Checksum { path: file.path.clone() });
        }
    }
    let keep: HashSet<String> = manifest.files.iter().map(|f| f.path.clone()).collect();
    prune(paths.staging.clone(), keep).await?;
    let files = manifest.files.iter().cloned().map(LocalFile::from).collect();
    write_state(&paths.staging, &local_state(&manifest, files)).await?;
    if cancel.is_cancelled() {
        return Err(AppError::Cancelled);
    }

    emit(app, ProgressEvent::new(key, Phase::Installing));
    // Resolved again right before the swap (the job lock keeps custom-folder
    // commands from moving the pack meanwhile).
    let (target, disabled) = paths.current();
    let off = donor.is_some_and(|d| d.disabled);
    let target = if off { &paths.disabled } else { target };
    // What was downloaded waits in staging, so the next try only swaps.
    let dir = target.to_path_buf();
    tokio::task::spawn_blocking(move || check_replace(&dir, disabled || off, tf2_running)).await??;
    swap_into_place(&paths.staging, target, &paths.aside(target)).await?;

    Ok(InstallReport {
        key: key.to_owned(),
        version: manifest.summary.version,
        downloaded_files: files_total,
        downloaded_bytes: bytes_total,
        reused_files,
        removed_files: plan.remove.len() as u64,
        up_to_date: false,
        moved,
        turned_off: Vec::new(),
        saved_edits: 0,
    })
}

/// Install, update (delta) or repair a pack. Progress arrives as
/// `content://progress` events; the final event has phase done/failed/cancelled.
#[tauri::command]
pub async fn install_content_pack(
    app: AppHandle,
    state: State<'_, AppState>,
    key: String,
    mode: Option<InstallMode>,
) -> AppResult<InstallReport> {
    if !is_valid_key(&key) {
        return Err(AppError::invalid("invalid pack key"));
    }
    install_pack(&app, &state, &key, mode.unwrap_or_default()).await
}

async fn install_pack<R: Runtime>(
    app: &AppHandle<R>,
    state: &AppState,
    key: &str,
    mode: InstallMode,
) -> AppResult<InstallReport> {
    let guard = state.begin_job(&job_key(key))?;
    log::info!("content {key}: {mode:?} started");
    moved::set_uninstalled(state, key, false).await?;
    let result = run_install(app, state, key, mode, &guard.token, None).await;
    if matches!(result, Err(AppError::Cancelled)) {
        if let Some(queue) = app.try_state::<queue::Queue>() {
            queue.decline(key);
        }
    }
    finish(app, key, &result);
    result
}

/// Logs how an install ended and sends its last progress event.
fn finish<R: Runtime>(app: &AppHandle<R>, key: &str, result: &AppResult<InstallReport>) {
    let mut done = ProgressEvent::new(key, Phase::Done);
    match result {
        Ok(report) => {
            log::info!(
                "content {key}: {} ({} files / {} bytes downloaded, {} reused)",
                report.version,
                report.downloaded_files,
                report.downloaded_bytes,
                report.reused_files
            );
            done.bytes_done = report.downloaded_bytes;
            done.bytes_total = report.downloaded_bytes;
        }
        Err(AppError::Cancelled) => {
            log::info!("content {key}: cancelled");
            done.phase = Phase::Cancelled;
        }
        Err(e) => {
            // Not a fault: the update waits for TF2 to close.
            let level = if matches!(e, AppError::GameRunning) { log::Level::Info } else { log::Level::Error };
            log::log!(level, "content {key}: {e}");
            done.phase = Phase::Failed;
            done.message = Some(e.friendly());
        }
    }
    emit(app, done);
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VerifyReport {
    pub key: String,
    pub ok: bool,
    pub checked: u64,
    pub missing: Vec<String>,
    pub corrupted: Vec<String>,
    pub extra: Vec<String>,
}

/// Read-only integrity check of an installed pack (see [`verify::run_verify`]).
/// Like installs, it always ends with a done / failed / cancelled event.
#[tauri::command]
pub async fn verify_content_pack(
    app: AppHandle,
    state: State<'_, AppState>,
    key: String,
) -> AppResult<VerifyReport> {
    if !is_valid_key(&key) {
        return Err(AppError::invalid("invalid pack key"));
    }
    let guard = state.begin_job(&job_key(&key))?;
    let result = verify::run_verify(&app, &state, &key, &guard.token).await;
    let mut last = ProgressEvent::new(&key, Phase::Done);
    match &result {
        Ok(_) => {}
        Err(AppError::Cancelled) => last.phase = Phase::Cancelled,
        Err(e) => {
            log::warn!("content {key}: verify failed: {e}");
            last.phase = Phase::Failed;
            last.message = Some(e.friendly());
        }
    }
    emit(&app, last);
    result
}

#[tauri::command]
pub async fn uninstall_content_pack(app: AppHandle, state: State<'_, AppState>, key: String) -> AppResult<()> {
    if !is_valid_key(&key) {
        return Err(AppError::invalid("invalid pack key"));
    }
    uninstall::uninstall(&app, &state, &key).await
}

#[cfg(test)]
mod tests;
