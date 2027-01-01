//! Zip backup / restore of `tf/custom` (+ `tf/custom_disabled`). The restore itself: [`restore`].

mod restore;
pub mod running;

use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::Serialize;
use tauri::{AppHandle, State};

use self::restore::{all_cut_off, drop_dirs, restore_blocking, MAX_ENTRIES};
use self::running::Run;
use super::{archive, huds};
use crate::content::manifest::{is_valid_key, PACK_PREFIX, STATE_FILE};
use crate::content::queue::late::{self, Ended, Late};
use crate::error::{AppError, AppResult};
use crate::state::AppState;
use crate::steam::running::{check_closed, tf2_running};
use crate::tf2::{is_plain_name, Tf2Install, CUSTOM_DIR, DISABLED_DIR};

const MARKER: &str = "titan-backup.json";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupInfo {
    pub path: PathBuf,
    pub name: String,
    pub size: u64,
    pub created: u64,
    /// What a new backup had to leave out: a restore refuses these names.
    pub left_out: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RestoreReport {
    pub files: u64,
    /// Where the previous folders were moved (kept for safety). Two places
    /// when one of them is a link to another drive.
    pub previous: Vec<PathBuf>,
    /// What stayed in `tf/custom` because the backup doesn't have it.
    #[serde(skip)]
    pub kept: Vec<String>,
}

fn now_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or_default()
}

fn backups_dir(app: &AppHandle) -> AppResult<PathBuf> {
    Ok(crate::portable::data_dir(app)?.join("backups"))
}

/// One of Titan's packs: the launcher can download it again. A folder of the
/// player that is only named like one has no record in it. A stopped update can
/// leave one set aside (`fsutil::beside`).
fn is_titan_pack(entry: &walkdir::DirEntry) -> bool {
    let name = entry.file_name().to_string_lossy();
    let aside = name.strip_prefix(".titan-old-").or_else(|| name.strip_prefix(".titan-new-"));
    aside.unwrap_or(&name).strip_prefix(PACK_PREFIX).is_some_and(is_valid_key)
        && entry.path().join(STATE_FILE).is_file()
}

/// Whether a link points at a folder that holds TF2's own folders (`tf`, a
/// whole drive): that is the game, not something the player installed.
fn holds_tf2(link: &Path, tf2: &[PathBuf]) -> bool {
    std::fs::canonicalize(link).is_ok_and(|target| tf2.iter().any(|dir| dir.starts_with(&target)))
}

/// The name of a file or folder in the zip.
fn zip_name(tf_dir: &Path, path: &Path) -> Option<String> {
    let rel = path.strip_prefix(tf_dir).ok()?;
    let parts: Vec<_> = rel.components().map(|c| c.as_os_str().to_string_lossy()).collect();
    Some(parts.join("/"))
}

/// A file and its name in the zip.
type Named = (PathBuf, String);

/// The files of the custom folders with their names in the zip, and the names
/// that are left out because a restore refuses them. Linked folders count like
/// normal ones, as the game sees them; a loop ends where it starts.
fn collect(tf_dir: &Path, include_titan: bool) -> AppResult<(Vec<Named>, Vec<String>)> {
    let own: Vec<PathBuf> = [tf_dir.to_path_buf(), tf_dir.join(CUSTOM_DIR), tf_dir.join(DISABLED_DIR)]
        .iter()
        .filter_map(|dir| std::fs::canonicalize(dir).ok())
        .collect();
    let mut out = Vec::new();
    let mut left_out = Vec::new();
    let mut seen = 0usize;
    for top in [CUSTOM_DIR, DISABLED_DIR] {
        let walk = walkdir::WalkDir::new(tf_dir.join(top)).follow_links(true).into_iter().filter_entry(|e| {
            if e.depth() == 1 && !include_titan && is_titan_pack(e) {
                return false;
            }
            if e.depth() > 0 && !is_plain_name(&e.file_name().to_string_lossy()) {
                log::warn!("backup: {} has a name that can't be restored, left out", e.path().display());
                left_out.extend(zip_name(tf_dir, e.path()));
                return false;
            }
            let skip = e.depth() > 0 && e.path_is_symlink() && e.file_type().is_dir() && holds_tf2(e.path(), &own);
            if skip {
                log::warn!("backup: {} links to TF2's own folder, left out", e.path().display());
            }
            !skip
        });
        for entry in walk {
            let entry = match entry {
                Ok(entry) => entry,
                Err(e) => {
                    if e.depth() > 0 {
                        log::warn!("backup: left out: {e}");
                    }
                    continue;
                }
            };
            // Links can make a small folder endless, and a restore refuses more.
            seen += 1;
            if seen >= MAX_ENTRIES {
                return Err(AppError::invalid(
                    "Your custom folders hold too many files for a backup. Folders they link to count too.",
                ));
            }
            if !entry.file_type().is_file() {
                continue;
            }
            if let Some(name) = zip_name(tf_dir, entry.path()) {
                out.push((entry.path().to_path_buf(), name));
            }
        }
    }
    Ok((out, left_out))
}

/// Returns how many files are in it, and the names that were left out.
fn write_zip(
    tf2: &Tf2Install,
    dest: &Path,
    include_titan: bool,
    progress: impl Fn(u64, u64),
) -> AppResult<(u64, Vec<String>)> {
    let (files, left_out) = collect(&tf2.tf_dir, include_titan)?;
    let total = files.len() as u64;
    let marker = serde_json::json!({
        "app": "titan-desktop",
        "version": env!("CARGO_PKG_VERSION"),
        "createdAt": now_secs(),
        "files": total,
        "includesTitanPacks": include_titan,
    });
    let marker = serde_json::to_vec_pretty(&marker)?;
    archive::write(dest, &files, Some((MARKER, marker)), progress)?;
    Ok((total, left_out))
}

/// Writes a zip of the custom folders. `dest` defaults to the app's backups
/// folder. Titan packs are skipped unless `includeTitanPacks` (re-downloadable).
#[tauri::command]
pub async fn backup_custom_folder(
    app: AppHandle,
    state: State<'_, AppState>,
    dest: Option<PathBuf>,
    include_titan_packs: Option<bool>,
) -> AppResult<BackupInfo> {
    let page = late::begin(&app, late::BACKUP);
    let result = back_up(&app, &state, dest, include_titan_packs.unwrap_or(false)).await;
    late::tell(&app, page, Late::Backup(Ended::of(&result)));
    result
}

async fn back_up(app: &AppHandle, state: &AppState, dest: Option<PathBuf>, include: bool) -> AppResult<BackupInfo> {
    let tf2 = state.tf2().await?;
    let _guard = state.begin_job(crate::state::JOB_BACKUP)?;
    let dest = match dest {
        Some(path) => archive::check_dest(&path).map(|()| path)?,
        None => backups_dir(app)?.join(format!("custom-{}.zip", now_secs())),
    };
    if let Some(parent) = dest.parent() {
        tokio::fs::create_dir_all(parent).await?;
    }
    let run = Run::start(app, false);
    let path = dest.clone();
    let (_, left_out) =
        tokio::task::spawn_blocking(move || write_zip(&tf2, &path, include, |done, total| run.step(done, total)))
            .await??;
    let size = tokio::fs::metadata(&dest).await?.len();
    log::info!("backup written to {}", dest.display());
    Ok(BackupInfo {
        name: dest
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_default(),
        path: dest,
        size,
        created: now_secs(),
        left_out,
    })
}

#[tauri::command]
pub async fn list_backups(app: AppHandle) -> AppResult<Vec<BackupInfo>> {
    let dir = backups_dir(&app)?;
    let mut out = Vec::new();
    let Ok(mut read) = tokio::fs::read_dir(&dir).await else {
        return Ok(out);
    };
    while let Ok(Some(entry)) = read.next_entry().await {
        let name = entry.file_name().to_string_lossy().into_owned();
        if !name.ends_with(".zip") {
            continue;
        }
        let Ok(meta) = entry.metadata().await else { continue };
        out.push(BackupInfo {
            path: entry.path(),
            name,
            size: meta.len(),
            created: meta
                .modified()
                .ok()
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map(|d| d.as_secs())
                .unwrap_or_default(),
            left_out: Vec::new(),
        });
    }
    out.sort_by_key(|b| std::cmp::Reverse(b.created));
    Ok(out)
}

#[tauri::command]
pub async fn restore_custom_backup(app: AppHandle, state: State<'_, AppState>, path: PathBuf) -> AppResult<RestoreReport> {
    let page = late::begin(&app, late::BACKUP);
    let result = put_back(&app, &state, path).await;
    late::tell(&app, page, Late::Restore(Ended::of(&result)));
    result
}

async fn put_back(app: &AppHandle, state: &AppState, path: PathBuf) -> AppResult<RestoreReport> {
    let tf2 = state.tf2().await?;
    let guard = state.begin_job(crate::state::JOB_BACKUP)?;
    let run = Run::start(app, true);
    let report = tokio::task::spawn_blocking(move || {
        // It brings back the HUDs of the backup.
        check_closed(tf2_running)?;
        restore_blocking(&tf2, &path, |done, total| run.step(done, total))
    })
    .await??;
    log::info!("restored {} files", report.files);
    drop(guard);
    if let Err(e) = huds::make_room(state, &report.kept, tf2_running).await {
        log::warn!("restore: two HUDs are on: {e}");
    }
    Ok(report)
}

/// At start: what a restore left that was cut off while it unpacked.
pub async fn drop_cut_off(state: &AppState) {
    let Ok(tf2) = state.tf2().await else { return };
    // The job keeps every other one waiting, so only when there is something.
    let dirs = tokio::task::spawn_blocking(move || all_cut_off(&tf2)).await.unwrap_or_default();
    if dirs.is_empty() {
        return;
    }
    let Ok(_guard) = state.begin_job(crate::state::JOB_BACKUP) else { return };
    let _ = tokio::task::spawn_blocking(move || drop_dirs(&dirs)).await;
}

#[cfg(test)]
mod tests;
