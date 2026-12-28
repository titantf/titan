//! Finds packs whose files are gone or cut (#3287): an antivirus took some, a
//! disk check moved them, or half of the folder was deleted. Only names and
//! sizes are compared, as the folder lists them, so a look at every pack is
//! quick. Contents are Verify's and Repair's work.
//!
//! Such a pack counts as outdated: the page offers Update, and auto-update,
//! Play and Join bring back what is missing.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use super::disk::disk_name;
use super::listing::PackView;
use super::manifest::{
    join_safe, pack_dir_name, LocalFile, LocalPack, PackStatus, PackSummary, PackTarget, Plan, STATE_FILE,
};
use super::{job_key, mods};
use crate::state::AppState;
use crate::tf2::Tf2Install;

/// Play waits for this look. A slow drive has the folders at hand next time.
const LOOK_LIMIT: Duration = Duration::from_secs(2);

/// Files that TF2 or Windows writes anew by itself.
pub(super) fn rewritten(path: &str) -> bool {
    let path = path.to_ascii_lowercase();
    path.ends_with(".cache") || path.ends_with(".db")
}

/// Takes the [`rewritten`] files that are in the pack out of a repair's work.
/// TF2 puts its `sound/sound.cache` back at the next start, so one of those
/// alone made every repair build the whole pack again.
pub(super) fn leave_rewritten(plan: &mut Plan, on_disk: &[LocalFile]) {
    plan.remove.retain(|path| !rewritten(path));
    let there: HashSet<&str> = on_disk.iter().map(|file| file.path.as_str()).filter(|path| rewritten(path)).collect();
    let (keep, download): (Vec<_>, Vec<_>) =
        std::mem::take(&mut plan.download).into_iter().partition(|file| there.contains(file.path.as_str()));
    plan.keep.extend(keep);
    plan.download = download;
}

/// Every file in `dir` with its size; `None` past `until`.
fn sizes(dir: &Path, until: Option<Instant>) -> Option<HashMap<String, u64>> {
    let mut out = HashMap::new();
    for entry in walkdir::WalkDir::new(dir) {
        if until.is_some_and(|until| Instant::now() >= until) {
            return None;
        }
        let Ok(entry) = entry else { continue };
        let Ok(rel) = entry.path().strip_prefix(dir) else { continue };
        let Ok(meta) = entry.metadata() else { continue };
        if meta.is_file() {
            let parts: Vec<_> = rel.components().map(|part| part.as_os_str().to_string_lossy()).collect();
            out.insert(disk_name(&parts.join("/")), meta.len());
        }
    }
    Some(out)
}

/// The listing may be behind for a file with two names (a hard link), so the
/// file itself is asked. One that can't be read isn't called missing.
fn is_there(dir: &Path, file: &LocalFile) -> bool {
    let Ok(path) = join_safe(dir, &file.path) else { return false };
    match std::fs::metadata(path) {
        Ok(meta) => meta.is_file() && meta.len() == file.size,
        Err(e) => e.kind() != std::io::ErrorKind::NotFound,
    }
}

/// The files of `files` that are in `dir` with their size.
fn whole(dir: &Path, files: &[LocalFile]) -> Vec<LocalFile> {
    let sizes = sizes(dir, None).unwrap_or_default();
    let there = |file: &&LocalFile| sizes.get(&disk_name(&file.path)) == Some(&file.size) || is_there(dir, file);
    files.iter().filter(there).cloned().collect()
}

/// [`whole`] for an install, which takes the rest from titan.tf.
pub(super) async fn kept(dir: &Path, files: &[LocalFile]) -> Vec<LocalFile> {
    let (dir, recorded) = (dir.to_path_buf(), files.to_vec());
    // Without an answer the record counts; files are hashed before they are used.
    tokio::task::spawn_blocking(move || whole(&dir, &recorded)).await.unwrap_or_else(|_| files.to_vec())
}

/// Whether a file of the record is gone or cut; `None` past `until`.
fn is_hurt(dir: &Path, files: &[LocalFile], until: Instant) -> Option<bool> {
    let sizes = sizes(dir, Some(until))?;
    let gone = |file: &&LocalFile| !rewritten(&file.path) && sizes.get(&disk_name(&file.path)) != Some(&file.size);
    Some(files.iter().filter(gone).any(|file| !is_there(dir, file)))
}

/// Whether `dir` holds files of a pack, though its record can't be read.
fn has_files(dir: &Path) -> bool {
    let ours = |path: &Path| {
        let name = path.file_name().unwrap_or_default().to_string_lossy();
        !name.starts_with(STATE_FILE) && !rewritten(&name)
    };
    walkdir::WalkDir::new(dir)
        .into_iter()
        .filter_map(Result::ok)
        .any(|entry| entry.file_type().is_file() && ours(entry.path()))
}

/// Which of `packs` (their folder and record) are damaged.
fn look(packs: Vec<(String, PathBuf, Option<Vec<LocalFile>>)>, limit: Duration) -> HashSet<String> {
    let until = Instant::now() + limit;
    let mut found = HashSet::new();
    for (key, dir, files) in packs {
        let hurt = match files {
            Some(files) => is_hurt(&dir, &files, until),
            None => Some(has_files(&dir)),
        };
        match hurt {
            Some(true) => {
                log::warn!("content {key}: files are missing or cut");
                found.insert(key);
            }
            Some(false) => {}
            None => {
                log::info!("content {key}: the drive is slow, its files are looked at next time");
                break;
            }
        }
    }
    found
}

/// The turned on packs of `remote` that are damaged. Packs in `running` jobs
/// are changing right now.
pub(super) async fn damaged(
    state: &AppState,
    tf2: &Tf2Install,
    remote: &[PackSummary],
    locals: &[(LocalPack, bool)],
    running: &HashSet<String>,
) -> HashSet<String> {
    let uninstalled = state.settings.read().await.uninstalled_packs.clone();
    let mut packs = Vec::new();
    for r in remote {
        if r.target != PackTarget::Tf || mods::find(&r.key).is_some() || running.contains(&job_key(&r.key)) {
            continue;
        }
        let dir = tf2.custom_dir.join(pack_dir_name(&r.key));
        match locals.iter().find(|(l, _)| l.key == r.key) {
            // Only a current one: an outdated pack is updated anyway.
            Some((local, false)) if local.tree_hash == r.tree_hash => {
                packs.push((r.key.clone(), dir, Some(local.files.clone())));
            }
            None if !uninstalled.contains(&r.key) => packs.push((r.key.clone(), dir, None)),
            _ => {}
        }
    }
    tokio::task::spawn_blocking(move || look(packs, LOOK_LIMIT)).await.unwrap_or_default()
}

/// Whether `pack` only shows as outdated because it is [`damaged`].
pub(super) fn is_repair(pack: &PackView) -> bool {
    let same = match (&pack.local, &pack.remote) {
        (Some(local), Some(remote)) => local.tree_hash == remote.tree_hash,
        (local, _) => local.is_none(),
    };
    pack.status == PackStatus::Outdated && same
}

#[cfg(test)]
mod tests;
