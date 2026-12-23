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
//! interrupted swap is recovered at the next job or auto-update look). Files
//! TF2 may have open are swapped once it has closed.

mod auto_update;
pub mod cancel;
mod collections;
pub mod download;
mod fetch;
pub mod files;
mod lanes;
pub mod manifest;
pub mod mods;
mod moved;
pub mod pictures;
pub mod queue;
pub mod shared;
mod staged;
mod verify;

use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, Runtime, State};
use tokio_util::sync::CancellationToken;

pub use self::files::PackFile;
use self::queue::emit;
use self::staged::{not_staged, stage_reused, until_cancelled};
use self::manifest::{
    is_valid_key, join_safe, pack_dir_name, InstallMode, LocalFile, LocalPack, Manifest, PackStatus, PackSummary,
    PackTarget, PACK_PREFIX, STATE_FILE,
};
use crate::api;
use crate::error::{AppError, AppResult};
use crate::fsutil;
use crate::offline::Keep;
use crate::state::AppState;
use crate::steam::running::{check_closed, tf2_running, Running};
use crate::tf2::Tf2Install;

pub const EVENT_PROGRESS: &str = "content://progress";
/// Free space kept in reserve on top of the download size.
const DISK_MARGIN: u64 = 64 * 1024 * 1024;
const TICK: Duration = Duration::from_millis(200);
/// Window for the download speed (samples of `TICK`).
const SPEED_WINDOW: usize = 15;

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
    pub bytes_per_sec: u64,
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

/* ------------------------------ local layout ------------------------------ */

struct PackPaths {
    enabled: PathBuf,
    disabled: PathBuf,
    staging: PathBuf,
    old: PathBuf,
}

impl PackPaths {
    fn new(tf2: &Tf2Install, key: &str) -> Self {
        let dir = pack_dir_name(key);
        let staging_root = tf2.packs_staging_dir();
        Self {
            enabled: tf2.custom_dir.join(&dir),
            disabled: tf2.disabled_dir().join(&dir),
            staging: staging_root.join(key),
            old: staging_root.join(format!("{key}.old")),
        }
    }

    /// Where the pack currently lives (disabled packs are updated in place).
    fn current(&self) -> (&Path, bool) {
        if !self.enabled.exists() && self.disabled.exists() {
            (&self.disabled, true)
        } else {
            (&self.enabled, false)
        }
    }

    /// Undoes a swap interrupted between its two renames (crash / power
    /// loss): the pack folder is gone but `<key>.old` still holds it.
    async fn recover(&self) -> AppResult<()> {
        let exists = |p: &Path| p.try_exists().unwrap_or(true);
        if !exists(&self.enabled) && !exists(&self.disabled) && self.old.is_dir() {
            log::warn!("recovering {} from an interrupted update", self.enabled.display());
            if let Some(parent) = self.enabled.parent() {
                tokio::fs::create_dir_all(parent).await?;
            }
            fsutil::rename_retry_async(&self.old, &self.enabled).await?;
        }
        Ok(())
    }
}

async fn read_local(dir: &Path) -> Option<LocalPack> {
    let bytes = tokio::fs::read(dir.join(STATE_FILE)).await.ok()?;
    serde_json::from_slice(&bytes).ok()
}

/// Hashes every file actually on disk (repair / unknown state). Checks
/// `cancel` between files and between chunks of each file, and reports
/// `(files_done, files_total)`.
async fn scan_disk(
    dir: PathBuf,
    cancel: CancellationToken,
    progress: impl Fn(u64, u64) + Send + 'static,
) -> AppResult<Vec<LocalFile>> {
    crate::low_priority::spawn(move || -> AppResult<Vec<LocalFile>> {
        let mut out = Vec::new();
        if !dir.is_dir() {
            return Ok(out);
        }
        let mut paths = Vec::new();
        for entry in walkdir::WalkDir::new(&dir).follow_links(false) {
            let entry = entry.map_err(|e| AppError::Io(e.into()))?;
            if !entry.file_type().is_file() {
                continue;
            }
            let Ok(rel) = entry.path().strip_prefix(&dir) else { continue };
            let path = rel
                .components()
                .map(|c| c.as_os_str().to_string_lossy())
                .collect::<Vec<_>>()
                .join("/");
            if path == STATE_FILE || path.ends_with(".part") {
                continue;
            }
            paths.push((path, entry.path().to_path_buf()));
        }
        let total = paths.len() as u64;
        for (i, (path, full)) in paths.into_iter().enumerate() {
            let (sha256, size) = download::hash_file_blocking_cancellable(&full, &cancel)?;
            out.push(LocalFile { path, size, sha256 });
            progress(i as u64 + 1, total);
        }
        Ok(out)
    })
    .await?
}

/// Whether `dir`'s volume supports hard links (exFAT / FAT32 don't; kept
/// files are then copied and need disk space too).
async fn hard_links_supported(dir: PathBuf) -> bool {
    tokio::task::spawn_blocking(move || {
        let probe = dir.join(".titan-link-probe");
        let link = dir.join(".titan-link-probe-2");
        let _ = std::fs::remove_file(&link);
        let ok = std::fs::write(&probe, b"x").is_ok() && std::fs::hard_link(&probe, &link).is_ok();
        let _ = std::fs::remove_file(&probe);
        let _ = std::fs::remove_file(&link);
        ok
    })
    .await
    .unwrap_or(false)
}

fn available_space(path: &Path) -> AppResult<u64> {
    Ok(fs4::available_space(path)?)
}

/* -------------------------------- listing --------------------------------- */

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalInfo {
    pub version: String,
    pub tree_hash: String,
    pub installed_at: u64,
    pub size: u64,
    pub file_count: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PackView {
    pub key: String,
    pub name: String,
    pub description: String,
    pub remote: Option<PackSummary>,
    pub local: Option<LocalInfo>,
    pub status: PackStatus,
    pub busy: bool,
    pub target: PackTarget,
    /// Pictures packs: the folder they are in, or would go to.
    pub folder: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ContentOverview {
    pub packs: Vec<PackView>,
    /// The packs of one game mode on one card (#1542).
    pub collections: Vec<collections::Collection>,
    pub tf2_found: bool,
    /// Set when the server could not be reached (local data still listed).
    pub offline_reason: Option<String>,
    pub free_space: Option<u64>,
}

/// Asks for Pictures packs too: launchers that predate them get TF2 packs only.
const LIST_PATH: &str = "/content/packs?targets=tf,pictures";

#[derive(Deserialize)]
struct PacksResponse {
    packs: Vec<PackSummary>,
    /// Servers that predate collections send none.
    #[serde(default)]
    collections: Vec<collections::Collection>,
}

async fn local_packs(tf2: &Tf2Install) -> Vec<(LocalPack, bool)> {
    let mut out = Vec::new();
    for (dir, disabled) in [(tf2.custom_dir.clone(), false), (tf2.disabled_dir(), true)] {
        let Ok(mut entries) = tokio::fs::read_dir(&dir).await else { continue };
        while let Ok(Some(entry)) = entries.next_entry().await {
            let name = entry.file_name().to_string_lossy().into_owned();
            let Some(key) = name.strip_prefix(PACK_PREFIX) else { continue };
            if !is_valid_key(key) {
                continue;
            }
            if let Some(local) = read_local(&entry.path()).await {
                if local.key == key {
                    out.push((local, disabled));
                }
            }
        }
    }
    out
}

#[tauri::command]
pub async fn list_content_packs(state: State<'_, AppState>) -> AppResult<ContentOverview> {
    list_content_packs_in(&state).await
}

async fn list_content_packs_in(state: &AppState) -> AppResult<ContentOverview> {
    // mysthud's release is asked for at the same time; `mods::views` uses it.
    let list = api::get_kept::<PacksResponse>(state, LIST_PATH, api::MAX_JSON_BYTES, Keep::Public);
    let (listed, _) = tokio::join!(list, mods::release::latest(state));
    // While titan.tf can't be reached: the last known list (#1380).
    let (remote, collections, missing) = match listed {
        Ok(kept) => (kept.value.packs, collections::valid(kept.value.collections), kept.stale),
        Err(e) => (Vec::new(), Vec::new(), Some(e)),
    };
    let origin = state.settings.read().await.site_origin();
    match &missing {
        None => log::info!("content packs: {} from {origin}", remote.len()),
        Some(e) => log::warn!("cannot fetch content packs: {e}"),
    }
    let offline_reason = missing.map(|e| e.friendly());
    let tf2 = state.tf2().await.ok();
    let (mod_locals, locals): (Vec<_>, Vec<_>) = match &tf2 {
        Some(tf2) => local_packs(tf2).await.into_iter().partition(|(l, _)| mods::find(&l.key).is_some()),
        None => (Vec::new(), Vec::new()),
    };
    let running: HashSet<String> = state.running_jobs().into_iter().collect();

    let mut packs: Vec<PackView> = Vec::new();
    for r in remote.iter().filter(|r| mods::find(&r.key).is_none()) {
        let busy = running.contains(&job_key(&r.key));
        if r.target == PackTarget::Pictures {
            packs.push(pictures::view(state, r, busy).await);
            continue;
        }
        let local = locals.iter().find(|(l, _)| l.key == r.key);
        packs.push(PackView {
            key: r.key.clone(),
            name: r.name.clone(),
            description: r.description.clone(),
            remote: Some(r.clone()),
            local: local.map(|(l, _)| local_info(l)),
            status: manifest::status(Some(r), local.map(|(l, _)| l), local.is_some_and(|(_, d)| *d)),
            busy,
            target: PackTarget::Tf,
            folder: None,
        });
    }
    // Installed packs the server doesn't list. Only a live list says one was
    // removed, so an outage doesn't mark everything as gone.
    for (local, disabled) in locals.iter().filter(|(l, _)| !remote.iter().any(|r| r.key == l.key)) {
        packs.push(PackView {
            key: local.key.clone(),
            name: local.name.clone(),
            description: String::new(),
            remote: None,
            local: Some(local_info(local)),
            status: match (&offline_reason, disabled) {
                (None, _) => manifest::status(None, Some(local), *disabled),
                (Some(_), true) => PackStatus::Disabled,
                (Some(_), false) => PackStatus::Installed,
            },
            busy: running.contains(&job_key(&local.key)),
            target: PackTarget::Tf,
            folder: None,
        });
    }
    packs.extend(pictures::unlisted(state, &remote, offline_reason.is_some(), &running).await);
    packs.extend(mods::views(state, &mod_locals, &running).await);
    let free_space = tf2.as_ref().and_then(|t| available_space(&t.tf_dir).ok());
    Ok(ContentOverview {
        packs,
        collections,
        tf2_found: tf2.is_some(),
        offline_reason,
        free_space,
    })
}

fn local_info(local: &LocalPack) -> LocalInfo {
    LocalInfo {
        version: local.version.clone(),
        tree_hash: local.tree_hash.clone(),
        installed_at: local.installed_at,
        size: local.total_size(),
        file_count: local.files.len() as u64,
    }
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
}

/// A pack's file list; the last known one while titan.tf can't be reached.
async fn fetch_manifest(state: &AppState, key: &str) -> AppResult<api::Kept<Manifest>> {
    let path = format!("/content/packs/{key}/manifest");
    let kept: api::Kept<Manifest> = api::get_kept(state, &path, manifest::MAX_MANIFEST_BYTES, Keep::Public).await?;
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

async fn write_state(dir: &Path, local: &LocalPack) -> AppResult<()> {
    let tmp = dir.join(format!("{STATE_FILE}.tmp"));
    tokio::fs::write(&tmp, serde_json::to_vec_pretty(local)?).await?;
    fsutil::rename_retry_async(&tmp, &dir.join(STATE_FILE)).await?;
    Ok(())
}

/// Removes everything in `dir` that isn't one of `keep` (stale staging data).
async fn prune(dir: PathBuf, keep: HashSet<String>) -> AppResult<()> {
    tokio::task::spawn_blocking(move || -> AppResult<()> {
        if !dir.is_dir() {
            return Ok(());
        }
        let mut dirs = Vec::new();
        for entry in walkdir::WalkDir::new(&dir).min_depth(1).contents_first(true) {
            let entry = entry.map_err(|e| AppError::Io(e.into()))?;
            let Ok(rel) = entry.path().strip_prefix(&dir) else { continue };
            let rel = rel
                .components()
                .map(|c| c.as_os_str().to_string_lossy())
                .collect::<Vec<_>>()
                .join("/");
            if entry.file_type().is_dir() {
                dirs.push(entry.path().to_path_buf());
            } else if !keep.contains(&rel) {
                std::fs::remove_file(entry.path())?;
            }
        }
        for d in dirs {
            // Only succeeds when empty.
            let _ = std::fs::remove_dir(d);
        }
        Ok(())
    })
    .await?
}

async fn remove_dir_if_exists(path: &Path) -> AppResult<()> {
    let path = path.to_path_buf();
    tokio::task::spawn_blocking(move || fsutil::remove_dir_if_exists(&path)).await?
}

/// A pack that is turned on only changes while TF2 is closed: the game has its
/// files open. New packs and ones that are turned off can go in any time.
fn check_replace(target: &Path, disabled: bool, running: Running) -> AppResult<()> {
    if disabled || !target.is_dir() {
        Ok(())
    } else {
        check_closed(running)
    }
}

/// Atomic swap: target → old, staging → target, delete old. Renames retry
/// briefly while TF2 / antivirus hold files and fail with the path.
async fn swap_into_place(staging: &Path, target: &Path, old: &Path) -> AppResult<()> {
    if let Some(parent) = target.parent() {
        tokio::fs::create_dir_all(parent).await?;
    }
    if let Some(parent) = old.parent() {
        tokio::fs::create_dir_all(parent).await?;
    }
    let had_target = tokio::fs::try_exists(target).await.unwrap_or(false);
    if had_target {
        // Leftover from an earlier run; the current install is in `target`.
        remove_dir_if_exists(old).await?;
        fsutil::rename_retry_async(target, old).await?;
    }
    if let Err(e) = fsutil::rename_retry_async(staging, target).await {
        if had_target {
            if let Err(rollback) = fsutil::rename_retry_async(old, target).await {
                // `put_back` (auto_update.rs) and the next install try again.
                log::error!("rollback failed: {rollback}");
            }
        }
        return Err(e);
    }
    // Only now that the new version is in place is the old copy dropped.
    if let Err(e) = remove_dir_if_exists(old).await {
        log::warn!("could not remove {}: {e}", old.display());
    }
    Ok(())
}

async fn run_install<R: Runtime>(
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
    let manifest = until_cancelled(cancel, fetch_manifest(state, key)).await?.value;
    if manifest.summary.target == PackTarget::Pictures && donor.is_none() {
        return pictures::install(app, state, &manifest, mode, cancel).await;
    }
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
        (Some(local), InstallMode::Install) if local.key == key => local.files.clone(),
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
        });
    }

    // Files already fully staged by an interrupted run are reused.
    tokio::fs::create_dir_all(&paths.staging).await?;
    let mut pending = not_staged(app, key, &plan.download, &paths.staging, cancel).await?;

    // Unchanged files come from the current install, and files another
    // installed pack has come from there (not in a clean copy).
    let source = donor.map_or(&target, |d| &d.dir);
    let mut reuse = shared::in_dir(&plan.keep, source)?;
    let mut copied = plan.keep_bytes();
    if mode != InstallMode::Fresh {
        let found = shared::take(&mut pending, &shared::installed_files(&tf2, Some(key)).await);
        copied = found.iter().map(|(f, _)| f.size).fold(copied, u64::saturating_add);
        reuse.extend(found);
    }

    // Disk space: pending downloads, plus the reused files when they have
    // to be copied (no hard links on exFAT / FAT32), plus a margin.
    let links = hard_links_supported(paths.staging.clone()).await;
    let needed = pending
        .iter()
        .map(|f| f.size)
        .fold(0u64, u64::saturating_add)
        .saturating_add(if links { 0 } else { copied })
        .saturating_add(DISK_MARGIN);
    let available = available_space(&paths.staging)?;
    if available < needed {
        return Err(AppError::DiskSpace { needed, available });
    }

    // Stage the reused files and re-hash them: the recorded state is not
    // trusted, anything that doesn't match is fetched.
    let refetch = stage_reused(app, key, &reuse, &paths.staging, cancel).await?;
    let reused_files = (reuse.len() - refetch.len()) as u64;
    pending.extend(refetch);
    let bytes_total: u64 = pending.iter().map(|f| f.size).fold(0, u64::saturating_add);
    let files_total = pending.len() as u64;

    fetch::download_pending(app, state, key, &pending, &paths.staging, cancel).await?;

    // Final layout check: every manifest file present with the right size
    // (contents were hashed while downloading / staging).
    emit(app, ProgressEvent::new(key, Phase::Verifying));
    for file in &manifest.files {
        let path = join_safe(&paths.staging, &file.path)?;
        let size = tokio::fs::metadata(&path).await.map(|m| m.len()).map_err(|_| AppError::Checksum {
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
    swap_into_place(&paths.staging, target, &paths.old).await?;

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

/// Read-only integrity check of an installed pack against the server manifest.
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
pub async fn uninstall_content_pack(state: State<'_, AppState>, key: String) -> AppResult<()> {
    if !is_valid_key(&key) {
        return Err(AppError::invalid("invalid pack key"));
    }
    let _guard = state.begin_job(&job_key(&key))?;
    if pictures::is_recorded(&state, &key).await {
        return pictures::uninstall(&state, &key).await;
    }
    let tf2 = crate::custom::huds::to_uninstall(&state, &key).await?;
    let paths = PackPaths::new(&tf2, &key);
    for dir in [&paths.enabled, &paths.disabled, &paths.staging, &paths.old] {
        remove_dir_if_exists(dir).await?;
    }
    moved::set_uninstalled(&state, &key, true).await?;
    log::info!("content {key}: uninstalled");
    Ok(())
}

#[cfg(test)]
mod tests;
