//! Files that two packs have in common are downloaded once and stored once
//! (#1542).
//!
//! An install takes a file that another installed pack already has from there:
//! a hard link, so it uses no more space, checked like every reused file.
//! Copies from before that are joined the same way, once per start, while TF2
//! is closed. A pack that is removed or updated only drops its own name for a
//! file, so the other pack keeps it.
//!
//! HUDs are left out on both sides: players change those files.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

use tauri::{AppHandle, Manager};

use super::download::hash_file_blocking;
use super::manifest::{join_safe, pack_dir_name, ManifestFile};
use super::{job_key, local_packs, mods};
use crate::error::AppResult;
use crate::state::AppState;
use crate::steam::running::{tf2_running, Running};
use crate::tf2::Tf2Install;

/// The start is busy enough; copies can wait.
const JOIN_AFTER: Duration = Duration::from_secs(120);
/// The link's name in the staging folder until it takes the copy's place.
const JOIN_LINK: &str = ".join-link";

/// A file of an installed pack, as its state file records it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct InstalledFile {
    pack: String,
    path: PathBuf,
    size: u64,
    sha256: String,
}

/// Every file of the installed packs, turned off or not, except of `skip`.
pub(super) async fn installed_files(tf2: &Tf2Install, skip: Option<&str>) -> Vec<InstalledFile> {
    let mut out = Vec::new();
    for (local, disabled) in local_packs(tf2).await {
        if Some(local.key.as_str()) == skip || mods::find(&local.key).is_some() {
            continue;
        }
        let root = if disabled { tf2.disabled_dir() } else { tf2.custom_dir.clone() };
        let dir = root.join(pack_dir_name(&local.key));
        out.extend(local.files.into_iter().filter_map(|file| {
            Some(InstalledFile {
                pack: local.key.clone(),
                path: join_safe(&dir, &file.path).ok()?,
                size: file.size,
                sha256: file.sha256,
            })
        }));
    }
    out
}

/// `files` with the place each one has in `dir`.
pub(super) fn in_dir(files: &[ManifestFile], dir: &Path) -> AppResult<Vec<(ManifestFile, PathBuf)>> {
    files.iter().map(|file| Ok((file.clone(), join_safe(dir, &file.path)?))).collect()
}

/// Takes the files that `installed` has out of `pending`, with where they are.
pub(super) fn take(pending: &mut Vec<ManifestFile>, installed: &[InstalledFile]) -> Vec<(ManifestFile, PathBuf)> {
    let places: HashMap<(&str, u64), &PathBuf> =
        installed.iter().map(|file| ((file.sha256.as_str(), file.size), &file.path)).collect();
    let mut found = Vec::new();
    pending.retain(|file| match places.get(&(file.sha256.as_str(), file.size)) {
        Some(path) => {
            found.push((file.clone(), (*path).clone()));
            false
        }
        None => true,
    });
    found
}

/// Pairs of files with the same contents in two packs: the one to keep, and
/// the one that can become a link to it.
fn pairs(files: Vec<InstalledFile>) -> Vec<(InstalledFile, InstalledFile)> {
    let mut first: HashMap<(String, u64), InstalledFile> = HashMap::new();
    let mut out = Vec::new();
    for file in files.into_iter().filter(|file| file.size > 0) {
        match first.get(&(file.sha256.clone(), file.size)) {
            Some(keep) if keep.pack != file.pack => out.push((keep.clone(), file)),
            Some(_) => {}
            None => {
                first.insert((file.sha256.clone(), file.size), file);
            }
        }
    }
    out
}

/// When both files were last changed, if they are two copies that still hold
/// what their packs recorded; `None` when there is nothing to join.
fn copies(keep: &InstalledFile, extra: &InstalledFile) -> Option<[SystemTime; 2]> {
    if same_file::is_same_file(&keep.path, &extra.path).unwrap_or(true) {
        return None;
    }
    let times = changed(keep, extra)?;
    let intact = |file: &InstalledFile| {
        hash_file_blocking(&file.path).is_ok_and(|(sha, size)| sha == file.sha256 && size == file.size)
    };
    (intact(keep) && intact(extra)).then_some(times)
}

fn changed(keep: &InstalledFile, extra: &InstalledFile) -> Option<[SystemTime; 2]> {
    let time = |file: &InstalledFile| std::fs::metadata(&file.path).and_then(|meta| meta.modified()).ok();
    Some([time(keep)?, time(extra)?])
}

/// Puts a link to `keep` in the place of `extra` in one step, so the file is
/// there at any moment. Nothing changes when the disk can't do that.
fn join(keep: &Path, extra: &Path, link: &Path) -> std::io::Result<()> {
    if let Some(parent) = link.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let _ = std::fs::remove_file(link);
    std::fs::hard_link(keep, link)?;
    std::fs::rename(link, extra).inspect_err(|_| {
        let _ = std::fs::remove_file(link);
    })
}

/// Joins the copies that installed packs have of each other's files. Returns
/// how many files, and how many bytes that freed. Whatever is in use, changed
/// or on a disk without hard links stays as it is.
async fn join_copies(state: &AppState, running: Running) -> AppResult<(u64, u64)> {
    let tf2 = state.tf2().await?;
    let link = tf2.packs_staging_dir().join(JOIN_LINK);
    let (mut files, mut bytes) = (0, 0);
    let mut stuck = HashSet::new();
    for (keep, extra) in pairs(installed_files(&tf2, None).await) {
        // One failure for a pack (another drive, no hard links) is enough.
        if stuck.contains(&extra.pack) {
            continue;
        }
        let (a, b) = (keep.clone(), extra.clone());
        // Hashing takes a moment, so it is done before the packs are locked:
        // an install the player starts now must not find them busy.
        let closed = move || running() != Some(true);
        let seen = crate::low_priority::spawn(move || closed().then(|| copies(&a, &b)).flatten()).await?;
        let Some(seen) = seen else { continue };
        let (Ok(_keep), Ok(_extra)) = (state.begin_job(&job_key(&keep.pack)), state.begin_job(&job_key(&extra.pack)))
        else {
            continue;
        };
        let (size, pack, link) = (extra.size, extra.pack.clone(), link.clone());
        let joined = tokio::task::spawn_blocking(move || {
            if running() == Some(true) || changed(&keep, &extra) != Some(seen) {
                return Ok(false);
            }
            join(&keep.path, &extra.path, &link).map(|()| true)
        })
        .await?;
        match joined {
            Ok(true) => (files, bytes) = (files + 1, bytes + size),
            Ok(false) => {}
            Err(e) => {
                log::debug!("content {pack}: its copies stay: {e}");
                stuck.insert(pack);
            }
        }
    }
    Ok((files, bytes))
}

/// Joins copies once, a while after the start.
pub fn spawn_join(app: &AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(JOIN_AFTER).await;
        match join_copies(&app.state::<AppState>(), tf2_running).await {
            Ok((0, _)) => {}
            Ok((files, bytes)) => log::info!("content: {files} files were stored twice, {bytes} bytes freed"),
            Err(e) => log::debug!("content: no copies joined: {e}"),
        }
    });
}

#[cfg(test)]
mod tests;
