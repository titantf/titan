//! Files that leave one pack for another.
//!
//! A pack can be split: an update of `core` drops files that a new pack now
//! holds. Players who had those files keep them, with nothing to press: the
//! new pack is installed from the files on disk first, and only then does the
//! old pack update. A run that stops in between leaves the files in both
//! packs, so the next update simply continues.

use std::collections::HashSet;
use std::path::PathBuf;

use futures_util::future::join_all;
use serde::Serialize;
use tauri::{AppHandle, Runtime};
use tokio_util::sync::CancellationToken;

use super::manifest::{validate_manifest, InstallMode, LocalFile, Manifest, PackSummary};
use super::{fetch_manifest, finish, job_key, manifest_path, run_install, until_cancelled, PackPaths, PacksResponse};
use crate::api;
use crate::error::{AppError, AppResult};
use crate::state::AppState;
use crate::tf2::Tf2Install;

/// A pack continues another one when at least one in this many of its files
/// comes from it, or when it takes this many files, however large it is
/// (Freak Fortress: 34 of 321, #713). Fewer than that can be one stray sound
/// or model that two packs share, which must not pull in a whole pack.
const MOVED_SHARE: usize = 4;
const MOVED_FILES: usize = 10;
/// How many file lists are asked for at once.
const LISTS: usize = 6;

/// The installed pack whose files a new pack takes over.
pub struct Donor {
    pub dir: PathBuf,
    pub files: Vec<LocalFile>,
    /// A disabled pack stays disabled when it is split.
    pub disabled: bool,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct MovedPack {
    pub key: String,
    pub name: String,
}

/// Paths of `files` that `next` (the same pack's new version) no longer has.
pub fn leaving_paths<'a>(files: &'a [LocalFile], next: &Manifest) -> HashSet<&'a str> {
    let wanted: HashSet<&str> = next.files.iter().map(|f| f.path.as_str()).collect();
    files.iter().map(|f| f.path.as_str()).filter(|p| !wanted.contains(p)).collect()
}

/// Whether `pack` took over files that are `leaving` another pack.
fn takes_over(pack: &Manifest, leaving: &HashSet<&str>) -> bool {
    let moved = pack.files.iter().filter(|f| leaving.contains(f.path.as_str())).count();
    moved >= MOVED_FILES || (moved > 0 && moved * MOVED_SHARE >= pack.files.len())
}

/// Whether a pack of this many files can have taken over any of `leaving`
/// files ([`takes_over`]). Asking for the file list of every pack takes
/// seconds, and an update rarely drops more than a few files.
fn can_take_over(file_count: u64, leaving: usize) -> bool {
    leaving >= MOVED_FILES || (leaving * MOVED_SHARE) as u64 >= file_count
}

/// The file list of a pack in the list. The saved copy will do while it is of
/// the same version: titan.tf answers 60 lists a minute, and asking for all of
/// them again for each pack made the third update in a row fail. One of another
/// version won't do: files it doesn't have would be dropped.
async fn file_list(state: &AppState, pack: &PackSummary) -> AppResult<Manifest> {
    let same = |saved: &Manifest| {
        saved.summary.key == pack.key
            && saved.summary.version == pack.version
            && saved.summary.tree_hash == pack.tree_hash
            && validate_manifest(saved).is_ok()
    };
    if let Some(saved) = api::saved::<Manifest>(state, &manifest_path(&pack.key)).await.filter(same) {
        return Ok(saved);
    }
    let kept = fetch_manifest(state, &pack.key).await?;
    match kept.stale {
        Some(e) => Err(e),
        None => Ok(kept.value),
    }
}

/// Remembers whether the player uninstalled `key`: such a pack is not brought
/// back when another pack is split. Installing it by hand clears that.
pub async fn set_uninstalled(state: &AppState, key: &str, uninstalled: bool) -> AppResult<()> {
    let mut settings = state.settings.write().await;
    if settings.uninstalled_packs.iter().any(|k| k == key) == uninstalled {
        return Ok(());
    }
    let mut next = settings.clone();
    next.uninstalled_packs.retain(|k| k != key);
    if uninstalled {
        next.uninstalled_packs.push(key.to_owned());
    }
    next.save(&state.settings_path).await?;
    *settings = next;
    Ok(())
}

/// Installs every pack that took over files leaving the pack `from`, from the
/// files on disk. An error means the caller must not drop those files yet.
pub async fn install_moved_packs<R: Runtime>(
    app: &AppHandle<R>,
    state: &AppState,
    tf2: &Tf2Install,
    from: &Manifest,
    donor: &Donor,
    cancel: &CancellationToken,
) -> AppResult<Vec<MovedPack>> {
    let leaving = leaving_paths(&donor.files, from);
    let mut moved = Vec::new();
    if leaving.is_empty() {
        return Ok(moved);
    }
    let offered = until_cancelled(cancel, api::get_json::<PacksResponse>(state, "/content/packs"))
        .await?
        .packs;
    let uninstalled = state.settings.read().await.uninstalled_packs.clone();
    let mut asked = Vec::new();
    for pack in offered {
        let key = pack.key.as_str();
        if key == from.summary.key
            || !can_take_over(pack.file_count, leaving.len())
            || !super::is_valid_key(key)
            || uninstalled.iter().any(|k| k == key)
        {
            continue;
        }
        let paths = PackPaths::new(tf2, key);
        paths.recover().await?;
        if !paths.current().0.exists() {
            asked.push(pack);
        }
    }
    let mut answers = Vec::new();
    for some in asked.chunks(LISTS) {
        let mut lists = Vec::new();
        for pack in some {
            lists.push(until_cancelled(cancel, file_list(state, pack)));
        }
        answers.extend(join_all(lists).await);
    }
    for (pack, answer) in asked.iter().zip(answers) {
        let key = pack.key.as_str();
        let manifest = match answer {
            Ok(manifest) => manifest,
            // Another pack's bad manifest must not hold this update back.
            Err(e @ (AppError::Invalid(_) | AppError::UnsafePath(_))) => {
                log::warn!("content {key}: skipped while updating {}: {e}", from.summary.key);
                continue;
            }
            Err(e) => return Err(e),
        };
        if !takes_over(&manifest, &leaving) {
            continue;
        }
        log::info!("content {key}: takes over files from {}", from.summary.key);
        let guard = state.begin_job(&job_key(key))?;
        // Boxed: `run_install` calls this function (one level deep, a donor
        // install never looks for moved packs itself).
        let mut work = Box::pin(run_install(app, state, key, InstallMode::Install, &guard.token, Some(donor)));
        let result = tokio::select! {
            result = &mut work => result,
            () = cancel.cancelled() => {
                guard.token.cancel();
                work.await
            }
        };
        finish(app, key, &result);
        result?;
        moved.push(MovedPack { key: key.to_owned(), name: pack.name.clone() });
    }
    Ok(moved)
}

#[cfg(test)]
pub(crate) mod tests;
