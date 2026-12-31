//! What the player changed in an installed mod, carried into its new version.
//! HUDs are made to be edited: an update must not throw that away.

use std::collections::HashMap;
use std::path::Path;

use crate::content::download::hash_file_blocking;
use super::gamebanana::record::RECORD_FILE;
use crate::content::manifest::{InstallMode, LocalFile, STATE_FILE};
use crate::error::AppResult;
use crate::fsutil;

/// Edits that can't stay in place wait here; TF2 reads nothing from it. It
/// sorts first, so a new edit of a file replaces the one saved before.
pub const SAVED: &str = "#your-edits";

/// What happened to the player's changes.
#[derive(Debug, Default, PartialEq, Eq)]
pub struct Carried {
    pub kept: u64,
    /// Edits replaced by the new version's file and saved in [`SAVED`].
    pub saved: u64,
}

fn copy(from: &Path, to: &Path) -> AppResult<()> {
    if let Some(parent) = to.parent() {
        std::fs::create_dir_all(parent)?;
    }
    // An older copy that is read-only can't be written over.
    if to.is_file() {
        fsutil::remove_file(to)?;
    }
    std::fs::copy(from, to)?;
    Ok(())
}

fn by_path(files: &[LocalFile]) -> HashMap<String, &str> {
    files
        .iter()
        .map(|f| (f.path.to_lowercase(), f.sha256.as_str()))
        .collect()
}

/// Copies the player's own files and edits from `installed` into `next`, the
/// freshly unpacked version:
///
/// - files the mod never had stay;
/// - an edited file stays when the new version didn't change that file;
///   otherwise, or on repair, the new file goes in and the edit is saved.
pub fn carry_over(
    installed: &Path,
    recorded: &[LocalFile],
    next: &Path,
    new: &[LocalFile],
    mode: InstallMode,
) -> AppResult<Carried> {
    let (recorded, new) = (by_path(recorded), by_path(new));
    let mut done = Carried::default();
    for entry in walkdir::WalkDir::new(installed)
        .follow_links(false)
        .sort_by_file_name()
    {
        let entry = entry.map_err(std::io::Error::other)?;
        let Ok(rel) = entry.path().strip_prefix(installed) else {
            continue;
        };
        if !entry.file_type().is_file() {
            continue;
        }
        let path = rel
            .components()
            .map(|c| c.as_os_str().to_string_lossy())
            .collect::<Vec<_>>()
            .join("/");
        let lower = path.to_lowercase();
        // TF2 writes its own `sound.cache` files.
        if lower == STATE_FILE || lower == RECORD_FILE || lower.ends_with(".cache") {
            continue;
        }
        let (was, now) = (recorded.get(&lower), new.get(&lower));
        let in_place = if was.is_none() && now.is_none() {
            true
        } else {
            let sha256 = hash_file_blocking(entry.path())?.0;
            if [was, now].contains(&Some(&sha256.as_str())) {
                continue;
            }
            mode == InstallMode::Install && now == was
        };
        // Not `join`: the player's own names may hold any character.
        let to = if in_place {
            done.kept += 1;
            next.join(rel)
        } else {
            done.saved += 1;
            next.join(SAVED).join(rel)
        };
        copy(entry.path(), &to)?;
    }
    Ok(done)
}
