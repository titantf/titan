//! Moves entries between `tf/custom` and `tf/custom_disabled`.

use std::path::{Path, PathBuf};

use super::{entry_files, scan_dir};
use crate::content::manifest::{is_valid_key, PACK_PREFIX};
use crate::content::mods::gamebanana::{record, sounds};
use crate::error::{AppError, AppResult};
use crate::fsutil;
use crate::tf2::Tf2Install;

/// Job key for an entry: Titan packs, GameBanana mods and sounds share their content job
/// so toggling/deleting one can't race an install; other entries get their own.
pub fn entry_job_key(name: &str) -> String {
    let lower = name.to_ascii_lowercase();
    match lower.strip_prefix(PACK_PREFIX) {
        Some(key) if is_valid_key(key) => format!("content:{key}"),
        _ if record::id_of(&lower).is_some() || sounds::kind_of(&lower).is_some() => {
            format!("content:{lower}")
        }
        _ => format!("custom:entry:{lower}"),
    }
}

pub fn dirs_for(tf2: &Tf2Install, enabled: bool) -> (PathBuf, PathBuf) {
    if enabled {
        (tf2.custom_dir.clone(), tf2.disabled_dir())
    } else {
        (tf2.disabled_dir(), tf2.custom_dir.clone())
    }
}

/// An entry that is turned on, with the files it holds.
#[derive(Debug, Clone)]
pub struct Enabled {
    pub name: String,
    /// What the player knows it as.
    pub label: String,
    /// Lowercase.
    pub paths: Vec<String>,
}

pub fn enabled_entries(tf2: &Tf2Install) -> Vec<Enabled> {
    scan_dir(&tf2.custom_dir, true)
        .into_iter()
        .map(|s| Enabled {
            label: s
                .entry
                .origin
                .label()
                .unwrap_or(&s.entry.name)
                .to_owned(),
            name: s.entry.name,
            paths: s.paths,
        })
        .collect()
}

/// Moves `name` (and its VPK chunks) from one folder to the other: all of it,
/// or nothing. A name that is taken there is an error.
pub fn move_entry(from: &Path, to: &Path, name: &str) -> AppResult<()> {
    move_files(from, to, name, fsutil::rename_retry)
}

type Move = fn(&Path, &Path) -> AppResult<()>;

fn move_files(from: &Path, to: &Path, name: &str, rename: Move) -> AppResult<()> {
    let moves: Vec<(PathBuf, PathBuf)> = entry_files(from, name)?
        .into_iter()
        .filter_map(|file| {
            let target = to.join(file.file_name()?);
            Some((file, target))
        })
        .collect();
    std::fs::create_dir_all(to).map_err(|e| fsutil::wrap("cannot create", to, e))?;
    if let Some((_, taken)) = moves.iter().find(|(_, target)| target.exists()) {
        let name = taken.file_name().unwrap_or_default().to_string_lossy();
        return Err(AppError::AlreadyExists(name.into_owned()));
    }
    for (done, (file, target)) in moves.iter().enumerate() {
        if let Err(e) = rename(file, target) {
            for (file, target) in moves[..done].iter().rev() {
                if let Err(e) = rename(target, file) {
                    log::error!("could not move {} back: {e}", target.display());
                }
            }
            return Err(e);
        }
    }
    Ok(())
}

/// Deletes `name` (and its VPK chunks) from `dir`, and nothing else. It moves
/// out of the folder first, so a file that another program has open stops the
/// delete before anything is gone, not halfway.
pub fn delete_entry(tf2: &Tf2Install, dir: &Path, name: &str) -> AppResult<()> {
    let files = entry_files(dir, name)?;
    let bin = tf2.staging_dir().join("deleted").join(name);
    fsutil::remove_dir_if_exists(&bin)?;
    match move_files(dir, &bin, name, fsutil::rename_only) {
        Ok(()) => {
            if let Err(e) = fsutil::remove_dir_if_exists(&bin) {
                log::warn!("custom: {name} is gone, but not all of it from the disk: {e}");
            }
            Ok(())
        }
        // `tf/custom` is a link to another drive: one file at a time.
        Err(e) if fsutil::is_other_drive(&e) => {
            files.iter().try_for_each(|file| {
                // A linked folder is removed as a link, never followed.
                if std::fs::symlink_metadata(file).is_ok_and(|m| m.is_dir()) {
                    fsutil::remove_dir_if_exists(file)
                } else {
                    fsutil::remove_file(file)
                }
            })
        }
        Err(e) => Err(e),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn chunks_move_together_and_a_taken_name_stops_it() {
        let dir = tempfile::tempdir().expect("tempdir");
        let (from, to) = (dir.path().join("custom"), dir.path().join("custom_disabled"));
        for (root, name) in [(&from, "hud_dir.vpk"), (&from, "hud_000.vpk"), (&to, "hud_000.vpk")] {
            std::fs::create_dir_all(root).expect("mkdir");
            std::fs::write(root.join(name), name).expect("write");
        }
        assert!(matches!(
            move_entry(&from, &to, "hud_dir.vpk"),
            Err(AppError::AlreadyExists(_))
        ));
        assert!(from.join("hud_dir.vpk").exists(), "nothing moved");

        std::fs::remove_file(to.join("hud_000.vpk")).expect("remove");
        move_entry(&from, &to, "hud_dir.vpk").expect("move");
        assert!(to.join("hud_dir.vpk").exists() && to.join("hud_000.vpk").exists());
        assert!(!from.join("hud_dir.vpk").exists() && !from.join("hud_000.vpk").exists());
    }

    #[test]
    fn titan_pack_entries_share_the_content_job() {
        assert_eq!(entry_job_key("titan-core"), "content:core");
        assert_eq!(entry_job_key("Titan-Maps"), "content:maps");
        assert_eq!(entry_job_key("toonhud"), "custom:entry:toonhud");
        assert_eq!(entry_job_key("titan-"), "custom:entry:titan-");
        assert_eq!(entry_job_key("GameBanana-25900"), "content:gamebanana-25900");
        assert_eq!(entry_job_key("gamebanana-hud"), "custom:entry:gamebanana-hud");
        assert_eq!(entry_job_key("0-titan-hitsound"), "content:0-titan-hitsound");
    }
}
