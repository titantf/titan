//! Filesystem helpers shared by content installs and backup restores.

use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};
use std::time::Duration;

use crate::error::{AppError, AppResult};

/// Total time spent retrying a rename that fails because files are open.
const LOCK_RETRY_DELAYS_MS: [u64; 6] = [100, 250, 500, 1000, 2000, 3000];

/// Windows reports "file in use" as ERROR_ACCESS_DENIED (5) or
/// ERROR_SHARING_VIOLATION (32) / ERROR_LOCK_VIOLATION (33).
fn is_lock_error(e: &std::io::Error) -> bool {
    is_lock_error_on(cfg!(windows), e)
}

/// [`is_lock_error`] for a given platform (unit-tested on every OS).
fn is_lock_error_on(windows: bool, e: &std::io::Error) -> bool {
    windows && (e.kind() == ErrorKind::PermissionDenied || matches!(e.raw_os_error(), Some(5 | 32 | 33)))
}

/// A name for a file that is made to see what a folder allows.
fn probe_name() -> String {
    static NEXT: AtomicU32 = AtomicU32::new(0);
    let number = NEXT.fetch_add(1, Ordering::Relaxed);
    format!(".titan-probe-{}-{number}", std::process::id())
}

/// Whether this account may put files in `dir`: one is made and removed.
fn may_change(dir: &Path) -> bool {
    let probe = dir.join(probe_name());
    match std::fs::write(&probe, b"") {
        Ok(()) => {
            let _ = std::fs::remove_file(&probe);
            true
        }
        Err(e) => e.kind() != ErrorKind::PermissionDenied,
    }
}

/// The folder that keeps `paths` from changing because this account has no
/// rights to it. Windows says "access denied" for that as well as for a file
/// that TF2 has open; only the first one also refuses a new file.
fn closed_folder(paths: &[&Path]) -> Option<PathBuf> {
    let around = |path: &Path| {
        if path.is_dir() {
            vec![path.parent().unwrap_or(path).to_path_buf(), path.to_path_buf()]
        } else {
            path.ancestors().find(|dir| dir.is_dir()).map(Path::to_path_buf).into_iter().collect()
        }
    };
    paths.iter().flat_map(|path| around(path)).find(|dir| !may_change(dir))
}

fn no_access(source: &std::io::Error, paths: &[&Path]) -> Option<PathBuf> {
    let denied = source.kind() == ErrorKind::PermissionDenied && !matches!(source.raw_os_error(), Some(32 | 33));
    denied.then(|| closed_folder(paths)).flatten()
}

/// Fails when this account has no rights to `dir` (or to the folder it would
/// be made in), so a download isn't refused at its very end.
pub async fn check_access(dir: &Path) -> AppResult<()> {
    let dir = dir.to_path_buf();
    let closed = tokio::task::spawn_blocking(move || {
        let there = dir.ancestors().find(|dir| dir.is_dir())?;
        (!may_change(there)).then(|| there.display().to_string())
    })
    .await?;
    match closed {
        Some(path) => Err(AppError::NoAccess { path, source: ErrorKind::PermissionDenied.into() }),
        None => Ok(()),
    }
}

/// `create_dir_all` that names the path on failure.
pub async fn create_dir_all(path: &Path) -> AppResult<()> {
    tokio::fs::create_dir_all(path).await.map_err(|e| wrap("cannot create", path, e))
}

/// Maps an I/O error to an [`AppError`] that names `path`.
pub fn wrap(action: &'static str, path: &Path, source: std::io::Error) -> AppError {
    if let Some(folder) = no_access(&source, &[path]) {
        return AppError::NoAccess { path: folder.display().to_string(), source };
    }
    let path = path.display().to_string();
    if is_lock_error(&source) {
        AppError::InUse { path, source }
    } else {
        AppError::Fs { action, path, source }
    }
}

/// `rename` that retries briefly while another program (TF2, antivirus,
/// Explorer) holds files inside `from`, then fails with a message naming the
/// path instead of a bare OS error. A folder without rights fails at once.
pub fn rename_only(from: &Path, to: &Path) -> AppResult<()> {
    let mut delays = LOCK_RETRY_DELAYS_MS.iter();
    loop {
        let Err(e) = std::fs::rename(from, to) else { return Ok(()) };
        if let Some(folder) = no_access(&e, &[from, to]) {
            return Err(AppError::NoAccess { path: folder.display().to_string(), source: e });
        }
        match delays.next() {
            Some(ms) if is_lock_error(&e) => std::thread::sleep(Duration::from_millis(*ms)),
            _ => return Err(wrap("cannot move", from, e)),
        }
    }
}

/// [`rename_only`] that copies when the two places are on different drives, as
/// with a `tf/custom` that is a link to another one.
pub fn rename_retry(from: &Path, to: &Path) -> AppResult<()> {
    match rename_only(from, to) {
        Err(e) if is_other_drive(&e) && !to.is_dir() => move_across(from, to),
        done => done,
    }
}

/// Whether a move failed because Windows only renames within one drive.
pub fn is_other_drive(error: &AppError) -> bool {
    matches!(error, AppError::Fs { source, .. } if source.kind() == ErrorKind::CrossesDevices)
}

/// Whether a move from one folder to the other has to copy.
pub fn crosses_drives(from: &Path, to: &Path) -> bool {
    let name = probe_name();
    let (here, there) = (from.join(&name), to.join(&name));
    let crosses = std::fs::write(&here, b"").is_ok()
        && std::fs::rename(&here, &there).is_err_and(|e| e.kind() == ErrorKind::CrossesDevices);
    for probe in [here, there] {
        let _ = std::fs::remove_file(probe);
    }
    crosses
}

/// Where [`move_across`] keeps the copy it makes (`new`) and what goes (`old`):
/// in the same folder, so only renames are left once the copy is complete.
pub fn beside(path: &Path, what: &str) -> PathBuf {
    let name = path.file_name().unwrap_or_default().to_string_lossy();
    path.with_file_name(format!(".titan-{what}-{name}"))
}

/// Deletes a file or folder; a link goes as a link, a missing one is fine.
pub fn clear(path: &Path) -> AppResult<()> {
    match std::fs::symlink_metadata(path) {
        Ok(meta) if meta.is_dir() => remove_dir_if_exists(path),
        Ok(_) => remove_file(path),
        Err(_) => Ok(()),
    }
}

/// Copies a file or a folder. A link in it stays where it is: that is refused.
fn copy_all(from: &Path, to: &Path) -> std::io::Result<()> {
    let entries = walkdir::WalkDir::new(from).follow_links(false).into_iter().collect::<Result<Vec<_>, _>>()?;
    if entries.iter().any(walkdir::DirEntry::path_is_symlink) {
        return Err(ErrorKind::CrossesDevices.into());
    }
    for entry in entries {
        let target = match entry.path().strip_prefix(from) {
            Ok(rel) if !rel.as_os_str().is_empty() => to.join(rel),
            _ => to.to_path_buf(),
        };
        if entry.file_type().is_dir() {
            std::fs::create_dir(&target)?;
        } else {
            std::fs::copy(entry.path(), &target)?;
        }
    }
    Ok(())
}

/// Moves `from` to `to` on another drive and replaces what is there: all of it,
/// or nothing. `from` only goes once `to` is complete.
pub fn move_across(from: &Path, to: &Path) -> AppResult<()> {
    let (new, to_old, from_old) = (beside(to, "new"), beside(to, "old"), beside(from, "old"));
    for left in [&new, &to_old, &from_old] {
        clear(left)?;
    }
    let drop_new = || {
        if let Err(e) = clear(&new) {
            log::warn!("could not remove {}: {e}", new.display());
        }
    };
    if let Err(e) = copy_all(from, &new) {
        drop_new();
        return Err(wrap("cannot move", from, e));
    }
    let mut steps = vec![(new.as_path(), to), (from, from_old.as_path())];
    if std::fs::symlink_metadata(to).is_ok() {
        steps.insert(0, (to, to_old.as_path()));
    }
    for (done, (at, goes)) in steps.iter().enumerate() {
        if let Err(e) = rename_only(at, goes) {
            for (at, went) in steps[..done].iter().rev() {
                if let Err(undo) = rename_only(went, at) {
                    log::error!("could not move {} back: {undo}", went.display());
                }
            }
            drop_new();
            return Err(e);
        }
    }
    for old in [&from_old, &to_old] {
        if let Err(e) = clear(old) {
            log::warn!("could not remove {}: {e}", old.display());
        }
    }
    Ok(())
}

/// Async wrapper around [`rename_retry`].
pub async fn rename_retry_async(from: &Path, to: &Path) -> AppResult<()> {
    let (from, to) = (from.to_path_buf(), to.to_path_buf());
    tokio::task::spawn_blocking(move || rename_retry(&from, &to)).await?
}

/// `remove_file` that also deletes read-only files (Windows' DeleteFileW
/// refuses them; `remove_dir_all` already handles them) and names the path
/// on failure.
pub fn remove_file(path: &Path) -> AppResult<()> {
    let first = std::fs::remove_file(path);
    let Err(e) = first else { return Ok(()) };
    if e.kind() == ErrorKind::PermissionDenied && clear_readonly(path) {
        return std::fs::remove_file(path).map_err(|e| wrap("cannot delete", path, e));
    }
    Err(wrap("cannot delete", path, e))
}

/// Clears the Windows read-only attribute; true when it was set and is now
/// cleared. On Unix, deleting depends on the folder's permissions, not the
/// file's, so there is nothing to clear.
#[cfg(windows)]
fn clear_readonly(path: &Path) -> bool {
    let Ok(meta) = std::fs::symlink_metadata(path) else { return false };
    let mut perms = meta.permissions();
    if !perms.readonly() {
        return false;
    }
    #[allow(clippy::permissions_set_readonly_false)] // Windows: clears FILE_ATTRIBUTE_READONLY only
    perms.set_readonly(false);
    std::fs::set_permissions(path, perms).is_ok()
}

#[cfg(not(windows))]
fn clear_readonly(_path: &Path) -> bool {
    false
}

/// `remove_dir_all` that treats a missing folder as success.
pub fn remove_dir_if_exists(path: &Path) -> AppResult<()> {
    match std::fs::remove_dir_all(path) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(()),
        Err(e) => Err(wrap("cannot remove", path, e)),
    }
}

/// Sets a folder's modified time (tests). Windows opens a folder only with
/// FILE_FLAG_BACKUP_SEMANTICS and changes its times only through a handle with
/// FILE_WRITE_ATTRIBUTES (`File::open` is read-only: "Access is denied").
#[cfg(test)]
pub fn set_dir_modified(path: &Path, time: std::time::SystemTime) -> std::io::Result<()> {
    let mut options = std::fs::OpenOptions::new();
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        const FILE_WRITE_ATTRIBUTES: u32 = 0x0100;
        const FILE_FLAG_BACKUP_SEMANTICS: u32 = 0x0200_0000;
        options.access_mode(FILE_WRITE_ATTRIBUTES).custom_flags(FILE_FLAG_BACKUP_SEMANTICS);
    }
    #[cfg(not(windows))]
    options.read(true);
    options.open(path)?.set_modified(time)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lock_errors_are_windows_only() {
        let denied = || std::io::Error::from(ErrorKind::PermissionDenied);
        assert!(is_lock_error_on(true, &denied()));
        assert!(is_lock_error_on(true, &std::io::Error::from_raw_os_error(32)));
        assert!(is_lock_error_on(true, &std::io::Error::from_raw_os_error(33)));
        assert!(!is_lock_error_on(true, &std::io::Error::from(ErrorKind::NotFound)));
        assert!(!is_lock_error_on(false, &denied()));
    }

    #[test]
    fn remove_file_deletes_read_only_files_and_names_missing_ones() {
        let dir = tempfile::tempdir().expect("tempdir");
        let file = dir.path().join("hud.vpk");
        std::fs::write(&file, b"x").expect("write");
        let mut perms = std::fs::metadata(&file).expect("meta").permissions();
        perms.set_readonly(true);
        std::fs::set_permissions(&file, perms).expect("readonly");
        remove_file(&file).expect("read-only file is deleted");
        assert!(!file.exists());
        let err = remove_file(&file).expect_err("missing");
        assert!(err.to_string().contains("hud.vpk"), "{err}");
    }

    /// Takes this account's right to change `dir`, or gives it back.
    fn set_rights(dir: &Path, allowed: bool) {
        #[cfg(windows)]
        {
            let mut icacls = std::process::Command::new("icacls");
            icacls.arg(dir);
            match allowed {
                true => icacls.args(["/remove:d", "*S-1-1-0"]),
                false => icacls.args(["/deny", "*S-1-1-0:(OI)(CI)(WD,AD,DC,DE)"]),
            };
            assert!(icacls.output().expect("icacls").status.success());
        }
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = if allowed { 0o755 } else { 0o555 };
            std::fs::set_permissions(dir, std::fs::Permissions::from_mode(mode)).expect("chmod");
        }
    }

    #[tokio::test]
    async fn a_folder_without_rights_is_named_and_not_called_in_use() {
        let dir = tempfile::tempdir().expect("tempdir");
        let custom = dir.path().join("custom");
        let staged = dir.path().join("staged");
        std::fs::create_dir_all(custom.join("titan-core")).expect("mkdir");
        std::fs::create_dir(&staged).expect("mkdir");
        check_access(&custom).await.expect("allowed");
        check_access(&custom.join("not/there")).await.expect("allowed");
        assert_eq!(std::fs::read_dir(&custom).expect("read").count(), 1, "nothing is left behind");

        set_rights(&custom, false);
        let started = std::time::Instant::now();
        let refused = [
            check_access(&custom).await.expect_err("check"),
            create_dir_all(&custom.join("titan-new")).await.expect_err("create"),
            rename_retry(&staged, &custom.join("titan-new")).expect_err("move in"),
            rename_retry(&custom.join("titan-core"), &dir.path().join("out")).expect_err("move out"),
        ];
        let took = started.elapsed();
        set_rights(&custom, true);
        for error in refused {
            assert_eq!(error.code(), "NO_ACCESS", "{error}");
            assert!(error.friendly().contains("the folder custom"), "{}", error.friendly());
        }
        assert!(took < Duration::from_secs(5), "waiting doesn't help: {took:?}");
        rename_retry(&staged, &custom.join("titan-new")).expect("allowed again");
    }

    #[cfg(windows)]
    #[test]
    fn a_file_in_use_is_still_called_in_use() {
        let dir = tempfile::tempdir().expect("tempdir");
        std::fs::create_dir(dir.path().join("hud")).expect("mkdir");
        std::fs::write(dir.path().join("hud/a.res"), "x").expect("write");
        let held = std::fs::File::open(dir.path().join("hud/a.res")).expect("open");
        let refused = std::fs::rename(dir.path().join("hud"), dir.path().join("gone")).expect_err("in use");
        let err = wrap("cannot move", &dir.path().join("hud"), refused);
        assert_eq!(err.code(), "IN_USE", "{err}");
        drop(held);
    }

    #[cfg(windows)]
    #[test]
    fn windows_sharing_violation_is_a_lock_error() {
        assert!(is_lock_error(&std::io::Error::from_raw_os_error(32)));
        let err = wrap("cannot move", Path::new(r"C:\tf\custom\x.part"), std::io::Error::from_raw_os_error(32));
        assert_eq!(err.code(), "IN_USE", "{err}");
    }

    fn names(dir: &Path) -> Vec<String> {
        let entries = std::fs::read_dir(dir).expect("read");
        let mut names: Vec<_> =
            entries.map(|entry| entry.expect("entry").file_name().to_string_lossy().into_owned()).collect();
        names.sort();
        names
    }

    #[test]
    fn a_move_to_another_drive_copies_all_and_leaves_nothing() {
        let dir = tempfile::tempdir().expect("tempdir");
        let (here, there) = (dir.path().join("here"), dir.path().join("there"));
        std::fs::create_dir_all(here.join("titan-core/maps/empty")).expect("mkdir");
        std::fs::create_dir_all(there.join("titan-core")).expect("mkdir");
        std::fs::write(here.join("titan-core/maps/a.bsp"), "new").expect("write");
        std::fs::write(there.join("titan-core/b.bsp"), "old").expect("write");
        std::fs::write(here.join("hud.vpk"), "hud").expect("write");
        // What a move that was stopped has left.
        std::fs::create_dir(there.join(".titan-new-titan-core")).expect("mkdir");

        move_across(&here.join("titan-core"), &there.join("titan-core")).expect("folder");
        move_across(&here.join("hud.vpk"), &there.join("hud.vpk")).expect("file");
        assert_eq!(std::fs::read_to_string(there.join("titan-core/maps/a.bsp")).expect("read"), "new");
        assert!(there.join("titan-core/maps/empty").is_dir());
        assert!(!there.join("titan-core/b.bsp").exists(), "replaced, not mixed");
        assert_eq!(names(&there), ["hud.vpk", "titan-core"]);
        assert!(names(&here).is_empty(), "{:?}", names(&here));
        assert!(!crosses_drives(&here, &there));
        assert!(names(&here).is_empty(), "the probe is gone");
    }

    #[test]
    fn a_move_to_another_drive_that_fails_changes_nothing() {
        let dir = tempfile::tempdir().expect("tempdir");
        let (here, there) = (dir.path().join("here"), dir.path().join("there"));
        for (at, file) in [(&here, "new.txt"), (&there, "old.txt")] {
            std::fs::create_dir_all(at.join("pack")).expect("mkdir");
            std::fs::write(at.join("pack").join(file), "x").expect("write");
        }
        move_across(&here.join("missing"), &there.join("pack")).expect_err("nothing to move");
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(&there, here.join("pack/link")).expect("link");
            let refused = move_across(&here.join("pack"), &there.join("pack")).expect_err("a link");
            assert!(is_other_drive(&refused), "{refused}");
        }
        // Only Windows keeps a file in place while a program has it open.
        #[cfg(windows)]
        {
            let held = std::fs::File::open(here.join("pack/new.txt")).expect("open");
            let refused = move_across(&here.join("pack"), &there.join("pack")).expect_err("in use");
            assert_eq!(refused.code(), "IN_USE", "{refused}");
            drop(held);
        }
        assert!(here.join("pack/new.txt").is_file() && there.join("pack/old.txt").is_file());
        assert_eq!((names(&here), names(&there)), (vec!["pack".to_owned()], vec!["pack".to_owned()]));
    }

    #[test]
    fn rename_reports_the_path() {
        let dir = tempfile::tempdir().expect("tempdir");
        let missing = dir.path().join("missing");
        let err = rename_retry(&missing, &dir.path().join("x")).expect_err("missing source");
        assert_eq!(err.code(), "IO");
        assert!(err.to_string().contains("missing"), "{err}");
        std::fs::create_dir(dir.path().join("a")).expect("mkdir");
        rename_retry(&dir.path().join("a"), &dir.path().join("b")).expect("rename");
        assert!(dir.path().join("b").is_dir());
        remove_dir_if_exists(&dir.path().join("b")).expect("remove");
        remove_dir_if_exists(&dir.path().join("b")).expect("missing is fine");
        // Files too (download `.part` → destination), replacing the target.
        std::fs::write(dir.path().join("f.part"), b"new").expect("write");
        std::fs::write(dir.path().join("f"), b"old").expect("write");
        rename_retry(&dir.path().join("f.part"), &dir.path().join("f")).expect("rename file");
        assert_eq!(std::fs::read(dir.path().join("f")).expect("read"), b"new");
    }
}
