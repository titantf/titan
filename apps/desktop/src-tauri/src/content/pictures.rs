//! Pictures packs (`target: pictures`, such as We Are Titan): installed into
//! a folder in the player's Pictures, never into TF2.
//!
//! That folder belongs to the player, so installs work in place. New files
//! are downloaded into `<folder>/.titan-download` and then moved into place
//! one by one. Only files listed in the pack's `.titan-pack.json` are ever
//! removed, and only while their size is unchanged: pictures the player adds
//! or edits stay, until a repair brings the pack's own back. The folder is remembered in `settings.picture_packs`.

use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::time::Instant;

use tauri::{AppHandle, Runtime, State};
use tauri_plugin_opener::OpenerExt;
use tokio_util::sync::CancellationToken;

use super::manifest::{
    self, is_valid_key, join_safe, InstallMode, LocalFile, LocalPack, Manifest, ManifestFile, PackStatus, PackSummary,
    PackTarget, STATE_FILE,
};
use super::{
    available_space, download, drop_staging, emit, fetch, job_key, local_info, local_state, not_staged, read_local,
    remove_dir_if_exists, write_state, InstallReport, PackView, Phase, ProgressEvent, DISK_MARGIN, TICK,
};
use crate::api;
use crate::error::{AppError, AppResult};
use crate::fsutil;
use crate::state::AppState;

/// Downloads wait here: inside the pack folder, so moving them into place is
/// a rename on the same drive.
const STAGING: &str = ".titan-download";
const FALLBACK_NAME: &str = "Titan pictures";
const MAX_NAME_CHARS: usize = 64;

fn pictures_root() -> AppResult<PathBuf> {
    dirs::picture_dir()
        .or_else(|| dirs::home_dir().map(|home| home.join("Pictures")))
        .ok_or_else(|| AppError::NotFound("Pictures folder".to_owned()))
}

/// The pack's name as a folder name: letters, digits, spaces, `-` and `_`.
pub fn folder_name(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|c| if c.is_alphanumeric() || matches!(c, '-' | '_') { c } else { ' ' })
        .collect();
    let words: Vec<&str> = cleaned.split_whitespace().collect();
    let joined: String = words.join(" ").chars().take(MAX_NAME_CHARS).collect();
    let joined = joined.trim_end().to_owned();
    if joined.is_empty() || crate::tf2::is_reserved_device_name(&joined) {
        FALLBACK_NAME.to_owned()
    } else {
        joined
    }
}

async fn recorded(state: &AppState, key: &str) -> Option<PathBuf> {
    state.settings.read().await.picture_packs.get(key).cloned()
}

/// Whether `key` is a Pictures pack this PC installed (its folder is known).
pub async fn is_recorded(state: &AppState, key: &str) -> bool {
    recorded(state, key).await.is_some()
}

/// Where the pack is or goes. A folder that was on a drive that is gone, or on
/// another PC (portable launcher), is not used again.
async fn folder_for(state: &AppState, key: &str, name: &str) -> AppResult<PathBuf> {
    match recorded(state, key).await {
        Some(dir) if dir.is_dir() || dir.parent().is_some_and(Path::is_dir) => Ok(dir),
        _ => Ok(pictures_root()?.join(folder_name(name))),
    }
}

async fn remember(state: &AppState, key: &str, dir: Option<&Path>) -> AppResult<()> {
    let mut settings = state.settings.write().await;
    if settings.picture_packs.get(key).map(PathBuf::as_path) == dir {
        return Ok(());
    }
    let mut next = settings.clone();
    match dir {
        Some(dir) => next.picture_packs.insert(key.to_owned(), dir.to_path_buf()),
        None => next.picture_packs.remove(key),
    };
    next.save(&state.settings_path).await?;
    *settings = next;
    Ok(())
}

async fn installed(state: &AppState, key: &str) -> Option<(PathBuf, LocalPack)> {
    let dir = recorded(state, key).await?;
    let local = read_local(&dir).await?;
    (local.key == key).then_some((dir, local))
}

/// The folder of an installed Pictures pack.
pub async fn installed_dir(state: &AppState, key: &str) -> AppResult<PathBuf> {
    installed(state, key)
        .await
        .map(|(dir, _)| dir)
        .ok_or_else(|| AppError::NotFound(format!("pack {key} is not installed")))
}

fn display(dir: &Path) -> String {
    dir.to_string_lossy().into_owned()
}

/// A Pictures pack the server offers, with where it is or would go.
pub async fn view(state: &AppState, remote: &PackSummary, busy: bool) -> PackView {
    let local = installed(state, &remote.key).await;
    let folder = match &local {
        Some((dir, _)) => Some(dir.clone()),
        None => folder_for(state, &remote.key, &remote.name).await.ok(),
    };
    PackView {
        key: remote.key.clone(),
        name: remote.name.clone(),
        description: remote.description.clone(),
        remote: Some(remote.clone()),
        local: local.as_ref().map(|(_, l)| local_info(l)),
        status: manifest::status(Some(remote), local.as_ref().map(|(_, l)| l), false),
        busy,
        target: PackTarget::Pictures,
        folder: folder.as_deref().map(display),
    }
}

/// Installed Pictures packs the list from the server does not include: still
/// installed while offline, removed when the server no longer offers them.
pub async fn unlisted(
    state: &AppState,
    remote: &[PackSummary],
    offline: bool,
    running: &HashSet<String>,
) -> Vec<PackView> {
    let keys: Vec<String> = state.settings.read().await.picture_packs.keys().cloned().collect();
    let mut out = Vec::new();
    for key in keys {
        if remote.iter().any(|r| r.key == key) {
            continue;
        }
        let Some((dir, local)) = installed(state, &key).await else { continue };
        out.push(PackView {
            key: key.clone(),
            name: local.name.clone(),
            description: String::new(),
            remote: None,
            local: Some(local_info(&local)),
            status: if offline { PackStatus::Installed } else { PackStatus::Removed },
            busy: running.contains(&job_key(&key)),
            target: PackTarget::Pictures,
            folder: Some(display(&dir)),
        });
    }
    out
}

/// Recorded files that are still there with their recorded size.
async fn still_there(dir: &Path, files: &[LocalFile]) -> AppResult<Vec<LocalFile>> {
    let (dir, files) = (dir.to_path_buf(), files.to_vec());
    let kept = tokio::task::spawn_blocking(move || {
        files
            .into_iter()
            .filter(|f| {
                join_safe(&dir, &f.path)
                    .ok()
                    .and_then(|p| std::fs::metadata(p).ok())
                    .is_some_and(|m| m.is_file() && m.len() == f.size)
            })
            .collect()
    })
    .await?;
    Ok(kept)
}

/// The names of `files` that are taken.
async fn present(dir: &Path, files: &[ManifestFile]) -> AppResult<HashSet<String>> {
    let (dir, names) = (dir.to_path_buf(), files.iter().map(|f| f.path.clone()).collect::<Vec<_>>());
    let taken = move || names.into_iter().filter(|name| join_safe(&dir, name).is_ok_and(|p| p.is_file())).collect();
    Ok(tokio::task::spawn_blocking(taken).await?)
}

/// Recorded files the player changed: on disk with another size.
async fn edited(dir: &Path, files: &[LocalFile]) -> AppResult<HashSet<String>> {
    let (dir, files) = (dir.to_path_buf(), files.to_vec());
    let changed = tokio::task::spawn_blocking(move || {
        files
            .into_iter()
            .filter(|f| {
                join_safe(&dir, &f.path)
                    .ok()
                    .and_then(|p| std::fs::metadata(p).ok())
                    .is_some_and(|m| m.is_file() && m.len() != f.size)
            })
            .map(|f| f.path)
            .collect()
    })
    .await?;
    Ok(changed)
}

/// Hashes the manifest's files that are on disk (repair, or no recorded
/// state). Other files in the folder are never read.
async fn hash_present<R: Runtime>(
    app: &AppHandle<R>,
    key: &str,
    dir: &Path,
    files: &[ManifestFile],
    cancel: &CancellationToken,
) -> AppResult<Vec<LocalFile>> {
    let files_total = files.len() as u64;
    let mut out = Vec::new();
    let mut last = Instant::now();
    for (i, file) in files.iter().enumerate() {
        if cancel.is_cancelled() {
            return Err(AppError::Cancelled);
        }
        let path = join_safe(dir, &file.path)?;
        let same_size = tokio::fs::metadata(&path).await.is_ok_and(|m| m.is_file() && m.len() == file.size);
        if same_size {
            match download::hash_file(path, cancel).await {
                Ok((sha256, size)) => out.push(LocalFile { path: file.path.clone(), size, sha256 }),
                Err(AppError::Cancelled) => return Err(AppError::Cancelled),
                Err(_) => {}
            }
        }
        let files_done = i as u64 + 1;
        if last.elapsed() >= TICK || files_done == files_total {
            emit(app, ProgressEvent { files_done, files_total, ..ProgressEvent::new(key, Phase::Planning) });
            last = Instant::now();
        }
    }
    Ok(out)
}

/// Moves downloaded files from staging into the pack folder. Also says how
/// many of them, from the first on, are in place when it stops.
fn place(staging: &Path, dir: &Path, files: &[ManifestFile]) -> (usize, AppResult<()>) {
    for (placed, file) in files.iter().enumerate() {
        if let Err(e) = place_one(staging, dir, &file.path) {
            return (placed, Err(e));
        }
    }
    (files.len(), Ok(()))
}

fn place_one(staging: &Path, dir: &Path, path: &str) -> AppResult<()> {
    let from = join_safe(staging, path)?;
    let to = join_safe(dir, path)?;
    if let Some(parent) = to.parent() {
        std::fs::create_dir_all(parent)?;
    }
    fsutil::rename_retry(&from, &to)
}

/// The record after an update that stopped with only `placed` moved in. Without
/// it, the next update takes those for pictures the player edited.
fn with_placed(mut local: LocalPack, placed: &[ManifestFile]) -> LocalPack {
    let paths: HashSet<&str> = placed.iter().map(|f| f.path.as_str()).collect();
    local.files.retain(|f| !paths.contains(f.path.as_str()));
    local.files.extend(placed.iter().cloned().map(LocalFile::from));
    local
}

/// Removes these recorded files while their size is unchanged, and folders
/// they leave empty. Returns how many were removed.
fn remove_recorded(dir: &Path, files: &[LocalFile]) -> u64 {
    let mut removed = 0;
    for file in files {
        let Ok(path) = join_safe(dir, &file.path) else { continue };
        let unchanged = std::fs::metadata(&path).is_ok_and(|m| m.is_file() && m.len() == file.size);
        if unchanged && std::fs::remove_file(&path).is_ok() {
            removed += 1;
            let mut parent = path.parent();
            // Only succeeds while empty; stops at the pack folder.
            while let Some(p) = parent.filter(|p| *p != dir && p.starts_with(dir)) {
                if std::fs::remove_dir(p).is_err() {
                    break;
                }
                parent = p.parent();
            }
        }
    }
    removed
}

/// Install, update or repair a Pictures pack in place.
pub async fn install<R: Runtime>(
    app: &AppHandle<R>,
    state: &AppState,
    kept: api::Kept<Manifest>,
    mode: InstallMode,
    cancel: &CancellationToken,
) -> AppResult<InstallReport> {
    let api::Kept { value, stale } = kept;
    let manifest = &value;
    let key = manifest.summary.key.as_str();
    let dir = folder_for(state, key, &manifest.summary.name).await?;
    let staging = dir.join(STAGING);
    emit(app, ProgressEvent::new(key, Phase::Planning));
    tokio::fs::create_dir_all(&dir).await?;

    let recorded = read_local(&dir).await.filter(|l| l.key == key);
    let on_disk = match (&recorded, mode) {
        (_, InstallMode::Fresh) => Vec::new(),
        (Some(local), InstallMode::Install) => still_there(&dir, &local.files).await?,
        _ => hash_present(app, key, &dir, &manifest.files, cancel).await?,
    };
    let mut plan = manifest::plan(manifest, &on_disk);
    if mode == InstallMode::Install {
        let edited = match &recorded {
            Some(local) => edited(&dir, &local.files).await?,
            // An uninstall leaves the pictures the player edited here.
            None => present(&dir, &plan.download).await?,
        };
        plan.download.retain(|f| !edited.contains(&f.path));
    }
    let wanted: HashSet<&str> = manifest.files.iter().map(|f| f.path.as_str()).collect();
    let leaving: Vec<LocalFile> = recorded
        .iter()
        .flat_map(|l| l.files.iter())
        .filter(|f| !wanted.contains(f.path.as_str()))
        .cloned()
        .collect();
    let nothing_to_do = plan.download.is_empty() && leaving.is_empty();
    // The saved list can't say that there is nothing newer (#3581).
    if let Some(e) = stale.filter(|_| mode != InstallMode::Repair && nothing_to_do) {
        return Err(e);
    }
    let up_to_date =
        nothing_to_do && recorded.as_ref().is_some_and(|l| l.tree_hash == manifest.summary.tree_hash);

    // Files already fully downloaded by an interrupted run are reused.
    let pending = not_staged(app, key, &plan.download, &staging, cancel).await?;
    let bytes_total: u64 = pending.iter().map(|f| f.size).fold(0, u64::saturating_add);
    if !pending.is_empty() {
        tokio::fs::create_dir_all(&staging).await?;
        let needed = download::bytes_left(&pending, &staging).await?.saturating_add(DISK_MARGIN);
        let available = available_space(&staging)?;
        if available < needed {
            return Err(AppError::DiskSpace { needed, available });
        }
        // Known before anything is downloaded, so what a stop leaves here is
        // found again ([`drop_unfinished`]).
        remember(state, key, Some(&dir)).await?;
        let fetched = fetch::download_pending(app, state, key, &pending, &staging, cancel).await;
        if fetched.as_ref().is_err_and(AppError::is_drive_full) {
            drop_staging(&staging).await;
        }
        fetched?;
    }
    if cancel.is_cancelled() {
        return Err(AppError::Cancelled);
    }

    emit(app, ProgressEvent::new(key, Phase::Installing));
    let (from, to, files) = (staging.clone(), dir.clone(), plan.download.clone());
    let (placed, done) = tokio::task::spawn_blocking(move || place(&from, &to, &files)).await?;
    if let Err(stopped) = done {
        if let Some(local) = recorded {
            if let Err(e) = write_state(&dir, &with_placed(local, &plan.download[..placed])).await {
                log::warn!("content {key}: the stopped update is not recorded: {e}");
            }
        }
        return Err(stopped);
    }
    let to = dir.clone();
    let removed_files = tokio::task::spawn_blocking(move || remove_recorded(&to, &leaving)).await?;
    let files = manifest
        .files
        .iter()
        .map(|f| LocalFile { path: f.path.clone(), size: f.size, sha256: f.sha256.clone() })
        .collect();
    write_state(&dir, &local_state(manifest, files)).await?;
    remove_dir_if_exists(&staging).await?;
    remember(state, key, Some(&dir)).await?;
    log::info!("content {key}: pictures in {}", dir.display());

    Ok(InstallReport {
        key: key.to_owned(),
        version: manifest.summary.version.clone(),
        downloaded_files: pending.len() as u64,
        downloaded_bytes: bytes_total,
        reused_files: plan.keep.len() as u64,
        removed_files,
        up_to_date,
        moved: Vec::new(),
        turned_off: Vec::new(),
        saved_edits: 0,
    })
}

/// Drops what stopped downloads left in the packs' folders, once it is `old`. A
/// pack that was never installed is forgotten with it.
pub async fn drop_unfinished(state: &AppState, old: fn(&Path) -> bool) {
    let folders = state.settings.read().await.picture_packs.clone();
    for (key, dir) in folders {
        let Ok(_guard) = state.begin_job(&job_key(&key)) else { continue };
        let staging = dir.join(STAGING);
        let look = staging.clone();
        if !tokio::task::spawn_blocking(move || look.is_dir() && old(&look)).await.unwrap_or(false) {
            continue;
        }
        if let Err(e) = remove_dir_if_exists(&staging).await {
            log::warn!("content {key}: a stopped download still takes space: {e}");
            continue;
        }
        log::info!("content {key}: dropped a download that was stopped a week ago");
        if !dir.join(STATE_FILE).exists() {
            // Only succeeds when the folder is empty.
            let _ = tokio::fs::remove_dir(&dir).await;
            if let Err(e) = remember(state, &key, None).await {
                log::warn!("content {key}: its folder is still remembered: {e}");
            }
        }
    }
}

/// Removes the pack's own files; the folder goes too when nothing else is in it.
pub async fn uninstall(state: &AppState, key: &str) -> AppResult<()> {
    let Some(dir) = recorded(state, key).await else { return Ok(()) };
    if let Some(local) = read_local(&dir).await.filter(|l| l.key == key) {
        let from = dir.clone();
        tokio::task::spawn_blocking(move || remove_recorded(&from, &local.files)).await?;
    }
    remove_dir_if_exists(&dir.join(STAGING)).await?;
    match tokio::fs::remove_file(dir.join(STATE_FILE)).await {
        Ok(()) => {}
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
        Err(e) => return Err(e.into()),
    }
    // Only succeeds when the folder is empty.
    let _ = tokio::fs::remove_dir(&dir).await;
    remember(state, key, None).await?;
    log::info!("content {key}: pictures removed from {}", dir.display());
    Ok(())
}

/// Opens an installed Pictures pack's folder.
#[tauri::command]
pub async fn open_pictures_folder(app: AppHandle, state: State<'_, AppState>, key: String) -> AppResult<()> {
    if !is_valid_key(&key) {
        return Err(AppError::invalid("invalid pack key"));
    }
    let dir = installed_dir(&state, &key).await?;
    app.opener()
        .open_path(dir.to_string_lossy(), None::<&str>)
        .map_err(|e| AppError::open("the folder", e))
}

#[cfg(test)]
mod tests;
