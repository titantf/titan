//! Restores a backup zip: checks every entry, extracts to staging, then swaps the folders in.

use std::fs::File;
use std::io::{BufReader, BufWriter, Write};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use super::{now_secs, RestoreReport, MARKER};
use crate::error::{AppError, AppResult};
use crate::tf2::{Tf2Install, CUSTOM_DIR, DISABLED_DIR};

/// Limits for restoring untrusted zips (zip bombs, absurd archives).
pub(super) const MAX_ENTRIES: usize = 200_000;
const MAX_MARKER_BYTES: u64 = 64 * 1024;
/// Entries above this size may expand at most `MAX_RATIO`× their compressed size.
const RATIO_MIN_SIZE: u64 = 1024 * 1024;
const MAX_RATIO: u64 = 200;
/// Free space kept in reserve on top of the extracted size.
const RESTORE_MARGIN: u64 = 64 * 1024 * 1024;
/// Newest `pre-restore/<ts>` folders kept; older ones are deleted.
const KEEP_PRE_RESTORE: usize = 3;

#[derive(Debug, serde::Deserialize)]
struct Marker {
    app: String,
}

/// Removes a staging folder on drop unless disarmed (every error path).
struct DirGuard {
    path: PathBuf,
    armed: bool,
}

impl Drop for DirGuard {
    fn drop(&mut self) {
        if self.armed {
            if let Err(e) = crate::fsutil::remove_dir_if_exists(&self.path) {
                log::warn!("could not clean up {}: {e}", self.path.display());
            }
        }
    }
}

/// Creates `root/<ts>` (or `root/<ts>-<n>` when taken).
pub(super) fn unique_dir(root: &Path, ts: u64) -> AppResult<PathBuf> {
    std::fs::create_dir_all(root)?;
    for n in 0..1000 {
        let name = if n == 0 { ts.to_string() } else { format!("{ts}-{n}") };
        let path = root.join(name);
        match std::fs::create_dir(&path) {
            Ok(()) => return Ok(path),
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {}
            Err(e) => return Err(e.into()),
        }
    }
    Err(AppError::AlreadyExists(root.display().to_string()))
}

/// `custom/titan-<key>` / `custom_disabled/titan-<key>` → lowercase folder name.
fn titan_pack_dir(name: &str) -> Option<String> {
    let lower = name.to_ascii_lowercase();
    lower
        .strip_prefix(crate::content::manifest::PACK_PREFIX)
        .is_some_and(crate::content::manifest::is_valid_key)
        .then_some(lower)
}

/// The lowercase name of anything that starts with `titan-`: a pack, or a file
/// or folder of the player.
fn titan_name(name: &str) -> Option<String> {
    let lower = name.to_ascii_lowercase();
    lower.starts_with(crate::content::manifest::PACK_PREFIX).then_some(lower)
}

/// An entry's name for messages (zip 9 reports undecodable names as errors).
fn entry_name<R: std::io::Read>(file: &zip::read::ZipFile<'_, R>) -> String {
    file.name()
        .map(std::borrow::Cow::into_owned)
        .unwrap_or_else(|_| String::from_utf8_lossy(file.name_raw()).into_owned())
}

fn is_marker<R: std::io::Read>(file: &zip::read::ZipFile<'_, R>) -> bool {
    file.name().is_ok_and(|name| name == MARKER)
}

/// Archive path components as plain names, or None when unsafe.
fn entry_components<R: std::io::Read>(file: &zip::read::ZipFile<'_, R>) -> Option<Vec<String>> {
    let rel = file.enclosed_name()?;
    let mut out = Vec::new();
    for component in rel.components() {
        let std::path::Component::Normal(part) = component else {
            return None;
        };
        let part = part.to_str()?;
        if !crate::tf2::is_plain_name(part) {
            return None;
        }
        out.push(part.to_owned());
    }
    let top_ok = matches!(out.first().map(String::as_str), Some(CUSTOM_DIR | DISABLED_DIR));
    top_ok.then_some(out)
}

/// A Titan pack's state file: never restored, so a backup can't make
/// foreign files look like verified Titan content (packs re-verify instead).
fn is_pack_state(parts: &[String]) -> bool {
    parts.len() == 3
        && titan_pack_dir(&parts[1]).is_some()
        && parts[2].eq_ignore_ascii_case(crate::content::manifest::STATE_FILE)
}

struct Validated {
    total_size: u64,
    /// What the backup holds under a name that starts with `titan-` (lowercase).
    titan: std::collections::HashSet<String>,
}

fn validate_archive<R: std::io::Read + std::io::Seek>(archive: &mut zip::ZipArchive<R>) -> AppResult<Validated> {
    if archive.len() > MAX_ENTRIES {
        return Err(AppError::invalid("That backup holds too many files."));
    }
    let marker: Marker = {
        let file = archive
            .by_name(MARKER)
            .map_err(|_| AppError::invalid("That zip isn't a Titan Launcher backup."))?;
        let mut bytes = Vec::new();
        std::io::Read::read_to_end(&mut std::io::Read::take(file, MAX_MARKER_BYTES), &mut bytes)?;
        serde_json::from_slice(&bytes).map_err(|_| AppError::invalid("That backup is damaged."))?
    };
    if marker.app != "titan-desktop" {
        return Err(AppError::invalid("That zip isn't a Titan Launcher backup."));
    }
    let mut total_size = 0u64;
    let mut found_files = false;
    let mut titan = std::collections::HashSet::new();
    for i in 0..archive.len() {
        let file = archive.by_index_raw(i)?;
        if is_marker(&file) {
            continue;
        }
        // Directory entries are checked too: nothing outside custom/ and
        // custom_disabled/ is accepted.
        let parts = entry_components(&file).ok_or_else(|| AppError::UnsafePath(entry_name(&file)))?;
        if let Some(name) = parts.get(1).and_then(|p| titan_name(p)) {
            titan.insert(name);
        }
        if file.is_dir() || is_pack_state(&parts) {
            continue;
        }
        if parts.len() < 2 {
            return Err(AppError::UnsafePath(entry_name(&file)));
        }
        found_files = true;
        let size = file.size();
        if size > RATIO_MIN_SIZE && size / file.compressed_size().max(1) > MAX_RATIO {
            return Err(AppError::invalid(format!(
                "That backup isn't safe to open: {} has an odd compression ratio.",
                entry_name(&file)
            )));
        }
        total_size = total_size
            .checked_add(size)
            .ok_or_else(|| AppError::invalid("That backup is damaged."))?;
    }
    if !found_files {
        return Err(AppError::invalid("That backup has no custom files in it."));
    }
    Ok(Validated { total_size, titan })
}

/// Performs `moves` in order; on failure undoes the completed ones (newest
/// first). Returns the original error, plus whether the rollback succeeded.
pub(super) fn apply_moves(moves: &[(PathBuf, PathBuf)]) -> Result<(), (AppError, bool)> {
    let mut done: Vec<&(PathBuf, PathBuf)> = Vec::new();
    for step in moves {
        let (from, to) = step;
        if let Err(e) = crate::fsutil::rename_retry(from, to) {
            let mut rolled_back = true;
            for (from, to) in done.iter().rev() {
                if let Err(undo) = crate::fsutil::rename_retry(to, from) {
                    log::error!("restore rollback failed: {undo}");
                    rolled_back = false;
                }
            }
            return Err((e, rolled_back));
        }
        done.push(step);
    }
    Ok(())
}

/// Deletes all but the newest `keep` folders in `root`.
pub(super) fn prune_old_dirs(root: &Path, keep: usize) {
    let Ok(read) = std::fs::read_dir(root) else { return };
    let mut dirs: Vec<(SystemTime, PathBuf)> = read
        .filter_map(Result::ok)
        .filter(|e| e.path().is_dir())
        .map(|e| {
            let modified = e.metadata().and_then(|m| m.modified()).unwrap_or(UNIX_EPOCH);
            (modified, e.path())
        })
        .collect();
    dirs.sort_by_key(|d| std::cmp::Reverse(d.0));
    for (_, dir) in dirs.into_iter().skip(keep) {
        if let Err(e) = crate::fsutil::remove_dir_if_exists(&dir) {
            log::warn!("could not prune {}: {e}", dir.display());
        }
    }
}

/// Restores a backup:
/// 1. validates every entry (marker required, only `custom/` and
///    `custom_disabled/`, plain names, size/ratio limits) and the free space;
/// 2. extracts into `tf/titan_staging/restore/<ts>`, never writing more than
///    each entry declares (zip bombs abort; the folder is removed on error);
/// 3. carries everything named `titan-…` that the backup doesn't contain over
///    into the restored tree (installed packs, and the player's own files that
///    older launchers left out of a backup without a word), then swaps folders in with rollback on failure.
///
/// The replaced folders are kept in `tf/titan_staging/pre-restore/<ts>` (the
/// newest few are retained).
pub(super) fn restore_blocking(
    tf2: &Tf2Install,
    zip_path: &Path,
    progress: impl Fn(u64, u64),
) -> AppResult<RestoreReport> {
    let mut archive = zip::ZipArchive::new(BufReader::new(File::open(zip_path)?))?;
    let validated = validate_archive(&mut archive)?;
    std::fs::create_dir_all(tf2.staging_dir())?;
    let available = fs4::available_space(tf2.staging_dir())?;
    let needed = validated.total_size.saturating_add(RESTORE_MARGIN);
    if needed > available {
        return Err(AppError::DiskSpace { needed, available });
    }

    let ts = now_secs();
    let mut staging = DirGuard {
        path: unique_dir(&tf2.restore_staging_dir(), ts)?,
        armed: true,
    };
    let total = archive.len() as u64;
    let mut files = 0u64;
    let mut written = 0u64;
    for i in 0..archive.len() {
        let mut file = archive.by_index(i)?;
        if is_marker(&file) {
            continue;
        }
        let parts = entry_components(&file).ok_or_else(|| AppError::UnsafePath(entry_name(&file)))?;
        if is_pack_state(&parts) {
            continue;
        }
        let out = parts.iter().fold(staging.path.clone(), |acc, p| acc.join(p));
        if file.is_dir() {
            std::fs::create_dir_all(&out)?;
            continue;
        }
        if let Some(parent) = out.parent() {
            std::fs::create_dir_all(parent)?;
        }
        // The declared size is attacker-controlled: read at most one byte more
        // than declared. zip 9 also stops at the declared size itself
        // (InvalidData); both mean the entry lies about its size.
        let declared = file.size();
        let mut writer = BufWriter::new(File::create(&out)?);
        let copied = match std::io::copy(&mut std::io::Read::take(&mut file, declared.saturating_add(1)), &mut writer) {
            Ok(copied) => copied,
            Err(e) if e.kind() == std::io::ErrorKind::InvalidData => u64::MAX,
            Err(e) => return Err(e.into()),
        };
        if copied != declared {
            return Err(AppError::invalid(format!("That backup is damaged: {} isn't the declared size.", entry_name(&file))));
        }
        written += copied;
        if written > validated.total_size {
            return Err(AppError::invalid("That backup is damaged: it is larger than declared."));
        }
        writer.flush()?;
        files += 1;
        if i % 25 == 0 {
            progress(i as u64, total);
        }
    }

    let previous = unique_dir(&tf2.pre_restore_dir(), ts)?;
    let mut moves: Vec<(PathBuf, PathBuf)> = Vec::new();
    // Keep installed Titan packs (backups skip them by default) and what older
    // backups left out by its name: move them into the restored tree.
    for top in [CUSTOM_DIR, DISABLED_DIR] {
        let Ok(read) = std::fs::read_dir(tf2.tf_dir.join(top)) else { continue };
        for entry in read.filter_map(Result::ok) {
            let name = entry.file_name().to_string_lossy().into_owned();
            let carry = titan_name(&name).is_some_and(|n| !validated.titan.contains(&n));
            if carry {
                std::fs::create_dir_all(staging.path.join(top))?;
                moves.push((entry.path(), staging.path.join(top).join(&name)));
            }
        }
    }
    let mut moved_previous = false;
    for top in [CUSTOM_DIR, DISABLED_DIR] {
        let current = tf2.tf_dir.join(top);
        if current.exists() {
            moves.push((current.clone(), previous.join(top)));
            moved_previous = true;
        }
        let restored = staging.path.join(top);
        if restored.exists() {
            moves.push((restored, current));
        }
    }
    if let Err((e, rolled_back)) = apply_moves(&moves) {
        log::error!("restore failed: {e}");
        let _ = std::fs::remove_dir(&previous);
        if rolled_back {
            return Err(AppError::invalid(format!("Nothing was changed. {}", e.friendly())));
        }
        staging.armed = false;
        return Err(AppError::invalid(format!(
            "The restore stopped halfway. Your old files are in {} and the backup's are in {}.",
            previous.display(),
            staging.path.display()
        )));
    }
    std::fs::create_dir_all(&tf2.custom_dir)?;
    drop(staging);
    if !moved_previous {
        let _ = std::fs::remove_dir(&previous);
    }
    prune_old_dirs(&tf2.pre_restore_dir(), KEEP_PRE_RESTORE);
    progress(total, total);
    Ok(RestoreReport {
        files,
        previous: moved_previous.then_some(previous),
    })
}
