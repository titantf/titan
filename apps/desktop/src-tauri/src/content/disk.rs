//! A pack's folders on disk: where they are, what is in them, and the swap that
//! puts a new version in place.

use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::time::Duration;

use tokio_util::sync::CancellationToken;

use super::download;
use super::manifest::{pack_dir_name, LocalFile, LocalPack, STATE_FILE};
use crate::custom::park;
use crate::error::{AppError, AppResult};
use crate::fsutil;
use crate::steam::running::{check_closed, Running};
use crate::tf2::Tf2Install;

pub(super) struct PackPaths {
    pub(super) enabled: PathBuf,
    pub(super) disabled: PathBuf,
    pub(super) staging: PathBuf,
    /// Where the last version of a pack that is turned on waits during a swap
    /// ([`PackPaths::aside`]). Launchers before #3781 put every pack there.
    pub(super) old: PathBuf,
}

impl PackPaths {
    pub(super) fn new(tf2: &Tf2Install, key: &str) -> Self {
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
    pub(super) fn current(&self) -> (&Path, bool) {
        if !self.enabled.exists() && self.disabled.exists() {
            (&self.disabled, true)
        } else {
            (&self.enabled, false)
        }
    }

    /// Where the last version waits while a new one goes to `target`. One that
    /// is turned off waits beside it in `tf/custom_disabled`, which TF2 doesn't
    /// load, so [`PackPaths::recover`] puts it back turned off (#3781).
    pub(super) fn aside(&self, target: &Path) -> PathBuf {
        if target == self.disabled {
            fsutil::beside(target, "old")
        } else {
            self.old.clone()
        }
    }

    /// What a stopped swap of a pack that is turned off leaves beside it, and a
    /// stopped move to another drive beside any pack (`fsutil::move_across`):
    /// TF2 loads the ones in `tf/custom` too.
    fn left_beside(&self) -> [PathBuf; 4] {
        let of = |pack: &Path| ["old", "new"].map(|what| fsutil::beside(pack, what));
        let ([a, b], [c, d]) = (of(&self.enabled), of(&self.disabled));
        [a, b, c, d]
    }

    /// Undoes a swap interrupted between its two renames (crash / power
    /// loss): the pack folder is gone but `<key>.old` still holds it, or a
    /// folder beside it when it is turned off or on another drive.
    pub(super) async fn recover(&self) -> AppResult<()> {
        let exists = |p: &Path| p.try_exists().unwrap_or(true);
        if !exists(&self.enabled) && !exists(&self.disabled) {
            let beside = [&self.enabled, &self.disabled].map(|pack| (fsutil::beside(pack, "old"), pack));
            // Beside the pack first: `<key>.old` can be left of an older update.
            let mut places = beside.into_iter().chain([(self.old.clone(), &self.enabled)]);
            if let Some((old, pack)) = places.find(|(old, _)| old.is_dir()) {
                log::warn!("recovering {} from an interrupted update", pack.display());
                if let Some(parent) = pack.parent() {
                    tokio::fs::create_dir_all(parent).await?;
                }
                fsutil::rename_retry_async(&old, pack).await?;
            }
        }
        let left = self.left_beside();
        tokio::task::spawn_blocking(move || left.iter().try_for_each(|left| fsutil::clear(left))).await?
    }
}

pub(super) async fn read_local(dir: &Path) -> Option<LocalPack> {
    let bytes = tokio::fs::read(dir.join(STATE_FILE)).await.ok()?;
    serde_json::from_slice(&bytes).ok()
}

/// Hashes every file actually on disk (repair / unknown state). Checks
/// `cancel` between files and between chunks of each file, and reports
/// `(files_done, files_total)`.
pub(super) async fn scan_disk(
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
            match download::hash_file_blocking_cancellable(&full, &cancel) {
                Ok((sha256, size)) => out.push(LocalFile { path, size, sha256 }),
                Err(AppError::Cancelled) => return Err(AppError::Cancelled),
                // Left out like one that is gone, so a repair fetches it again.
                Err(e) => log::warn!("{} can't be read: {e}", full.display()),
            }
            progress(i as u64 + 1, total);
        }
        Ok(out)
    })
    .await?
}

/// Whether `dir`'s volume supports hard links (exFAT / FAT32 don't; kept
/// files are then copied and need disk space too).
pub(super) async fn hard_links_supported(dir: PathBuf) -> bool {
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

pub(super) fn available_space(path: &Path) -> AppResult<u64> {
    Ok(fs4::available_space(path)?)
}

/// Whether `target` is on another drive than `staging` (`tf/custom` can be a
/// link). The pack is copied there, so that drive must have room for `needed`.
pub(super) async fn other_drive_has_room(staging: &Path, target: &Path, needed: u64) -> AppResult<bool> {
    let Some(folder) = target.parent().map(Path::to_path_buf) else { return Ok(false) };
    let staging = staging.to_path_buf();
    tokio::task::spawn_blocking(move || {
        if !fsutil::crosses_drives(&staging, &folder) {
            return Ok(false);
        }
        let available = available_space(&folder)?;
        if available < needed {
            return Err(AppError::DiskSpace { needed, available });
        }
        Ok(true)
    })
    .await?
}

pub(super) async fn write_state(dir: &Path, local: &LocalPack) -> AppResult<()> {
    let tmp = dir.join(format!("{STATE_FILE}.tmp"));
    tokio::fs::write(&tmp, serde_json::to_vec_pretty(local)?).await.map_err(|e| fsutil::wrap("cannot write", &tmp, e))?;
    fsutil::replace_async(&tmp, &dir.join(STATE_FILE)).await
}

/// How the disk tells two paths apart: Windows ignores case, so a file of a
/// pack that spells a folder two ways (`CoF`, `cof`) is found under the
/// spelling that was made first (titan#1541).
pub(super) fn disk_name(path: &str) -> String {
    if cfg!(windows) {
        path.to_lowercase()
    } else {
        path.to_owned()
    }
}

/// Removes everything in `dir` that isn't one of `keep` (stale staging data).
pub(super) async fn prune(dir: PathBuf, keep: HashSet<String>) -> AppResult<()> {
    let keep: HashSet<String> = keep.iter().map(|path| disk_name(path)).collect();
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
            } else if !keep.contains(&disk_name(&rel)) {
                fsutil::remove_file(entry.path())?;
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

pub(super) async fn remove_dir_if_exists(path: &Path) -> AppResult<()> {
    let path = path.to_path_buf();
    tokio::task::spawn_blocking(move || fsutil::remove_dir_if_exists(&path)).await?
}

/// Takes a pack off: all of it, or nothing while another program has one of its
/// files open. What is left of an install or update goes first, so nothing puts
/// an older version back.
pub(super) fn take_off(tf2: &Tf2Install, key: &str) -> AppResult<()> {
    let paths = PackPaths::new(tf2, key);
    for left in [&paths.staging, &paths.old] {
        fsutil::remove_dir_if_exists(left)?;
    }
    for left in paths.left_beside() {
        fsutil::clear(&left)?;
    }
    let name = pack_dir_name(key);
    for dir in [tf2.custom_dir.clone(), tf2.disabled_dir()] {
        let pack = dir.join(&name);
        if std::fs::symlink_metadata(&pack).is_err() {
            continue;
        }
        match park::delete_entry(tf2, &dir, &name) {
            // Windows finds it, but it is spelled in another way there.
            Err(AppError::NotFound(_)) => fsutil::remove_dir_if_exists(&pack)?,
            done => done?,
        }
    }
    Ok(())
}

/// `result`, after [`drop_staging`] when the install filled the drive.
pub(super) async fn free_if_full<T>(staging: &Path, result: AppResult<T>) -> AppResult<T> {
    if result.as_ref().is_err_and(AppError::is_drive_full) {
        drop_staging(staging).await;
    }
    result
}

/// Drops what an install that filled the drive has downloaded: it would keep
/// the drive full, where no player looks. Writes that were still going on may
/// hold a file for a moment.
pub(super) async fn drop_staging(staging: &Path) {
    let mut last = Ok(());
    for wait in [0, 200, 500, 1000] {
        tokio::time::sleep(Duration::from_millis(wait)).await;
        last = remove_dir_if_exists(staging).await;
        if last.is_ok() {
            return;
        }
    }
    if let Err(e) = last {
        log::warn!("could not remove {}: {e}", staging.display());
    }
}

/// A pack that is turned on only changes while TF2 is closed: the game has its
/// files open. New packs and ones that are turned off can go in any time.
pub(super) fn check_replace(target: &Path, disabled: bool, running: Running) -> AppResult<()> {
    if disabled || !target.is_dir() {
        Ok(())
    } else {
        check_closed(running)
    }
}

/// Atomic swap: target → old ([`PackPaths::aside`]), staging → target, delete
/// old. Renames retry briefly while TF2 / antivirus hold files and fail with
/// the path. When the target's folder is a link to another drive, the old copy
/// stays there.
pub(super) async fn swap_into_place(staging: &Path, target: &Path, old: &Path) -> AppResult<()> {
    for parent in [target.parent(), old.parent()].into_iter().flatten() {
        fsutil::create_dir_all(parent).await?;
    }
    let had_target = tokio::fs::try_exists(target).await.unwrap_or(false);
    if had_target {
        // Leftover from an earlier run; the current install is in `target`.
        remove_dir_if_exists(old).await?;
        let (from, target, old) = (staging.to_path_buf(), target.to_path_buf(), old.to_path_buf());
        tokio::task::spawn_blocking(move || replace(&from, &target, &old)).await??;
    } else {
        fsutil::rename_retry_async(staging, target).await?;
    }
    // Only now that the new version is in place is the old copy dropped.
    if let Err(e) = remove_dir_if_exists(old).await {
        log::warn!("could not remove {}: {e}", old.display());
    }
    Ok(())
}

/// The two renames of a swap. When one fails, `target` is what it was.
fn replace(staging: &Path, target: &Path, old: &Path) -> AppResult<()> {
    let placed = fsutil::rename_only(target, old).and_then(|()| {
        fsutil::rename_only(staging, target).inspect_err(|_| {
            if let Err(rollback) = fsutil::rename_only(old, target) {
                // `put_back` (auto_update.rs) and the next install try again.
                log::error!("rollback failed: {rollback}");
            }
        })
    });
    match placed {
        // Only once the last version is back in `target`: `move_across` keeps it
        // itself, and clears what lies beside it first.
        Err(e) if fsutil::is_other_drive(&e) && target.is_dir() => fsutil::move_across(staging, target),
        done => done,
    }
}
