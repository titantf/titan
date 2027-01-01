use std::fs::File;
use std::io::Write;
use std::path::{Path, PathBuf};

use zip::write::SimpleFileOptions;
use zip::CompressionMethod;

use super::restore::{apply_moves, prune_old_dirs, restore_blocking, restore_with, unique_dir, Crosses};
use super::{write_zip, MARKER};
use crate::content::manifest::STATE_FILE;
use crate::error::AppError;
use crate::tf2::Tf2Install;

fn fake_tf2(root: &Path) -> Tf2Install {
    let tf = root.join("tf");
    std::fs::create_dir_all(tf.join("custom")).expect("mkdir");
    Tf2Install {
        game_dir: root.to_path_buf(),
        custom_dir: tf.join("custom"),
        tf_dir: tf,
        patch_version: None,
        source: "manual",
    }
}

fn marker() -> Vec<u8> {
    br#"{"app":"titan-desktop","version":"0.1.0","createdAt":0,"files":1}"#.to_vec()
}

/// (name, data); `None` data = directory entry.
type Entry<'a> = (&'a str, Option<&'a [u8]>);

/// Builds a zip from entries.
fn make_zip(path: &Path, entries: &[Entry<'_>]) {
    let mut zip = zip::ZipWriter::new(File::create(path).expect("create"));
    for (name, data) in entries {
        match data {
            Some(data) => {
                zip.start_file(*name, SimpleFileOptions::default()).expect("start");
                zip.write_all(data).expect("write");
            }
            None => zip.add_directory(*name, SimpleFileOptions::default()).expect("dir"),
        }
    }
    zip.finish().expect("finish");
}

fn staging_is_clean(tf2: &Tf2Install) -> bool {
    std::fs::read_dir(tf2.restore_staging_dir()).map_or(true, |mut d| d.next().is_none())
}

#[test]
fn backup_and_restore_roundtrip_keeps_titan_packs() {
    let dir = tempfile::tempdir().expect("tempdir");
    let tf2 = fake_tf2(dir.path());
    std::fs::create_dir_all(tf2.custom_dir.join("hud/resource")).expect("mkdir");
    std::fs::write(tf2.custom_dir.join("hud/resource/a.res"), "A").expect("write");
    std::fs::create_dir_all(tf2.custom_dir.join("titan-core")).expect("mkdir");
    std::fs::write(tf2.custom_dir.join("titan-core/big.vtf"), "B").expect("write");
    std::fs::write(tf2.custom_dir.join("titan-core").join(STATE_FILE), "{}").expect("write");
    std::fs::create_dir_all(tf2.disabled_dir().join("old")).expect("mkdir");
    std::fs::write(tf2.disabled_dir().join("old/x.cfg"), "X").expect("write");

    let aside = tf2.disabled_dir().join(".titan-old-titan-hud");
    std::fs::create_dir_all(&aside).expect("mkdir");
    std::fs::write(aside.join(STATE_FILE), "{}").expect("write");

    let zip = dir.path().join("b.zip");
    let (n, left_out) = write_zip(&tf2, &zip, false, |_, _| {}).expect("zip");
    assert_eq!(n, 2, "Titan packs are skipped");
    assert!(left_out.is_empty());
    std::fs::remove_dir_all(&aside).expect("remove");

    std::fs::write(tf2.custom_dir.join("hud/resource/a.res"), "CHANGED").expect("write");
    std::fs::create_dir_all(tf2.disabled_dir().join("titan-maps")).expect("mkdir");
    std::fs::write(tf2.disabled_dir().join("titan-maps/m.bsp"), "M").expect("write");
    let report = restore_blocking(&tf2, &zip, |_, _| {}).expect("restore");
    assert_eq!(report.files, 2);
    assert_eq!(
        std::fs::read_to_string(tf2.custom_dir.join("hud/resource/a.res")).expect("read"),
        "A"
    );
    assert!(tf2.disabled_dir().join("old/x.cfg").is_file());
    // Installed packs stay where they were.
    assert!(tf2.custom_dir.join("titan-core/big.vtf").is_file());
    assert!(tf2.disabled_dir().join("titan-maps/m.bsp").is_file());
    assert_eq!(report.kept, ["titan-core"]);
    let [previous] = report.previous.as_slice() else { panic!("one place: {:?}", report.previous) };
    assert!(previous.starts_with(tf2.pre_restore_dir()));
    assert_eq!(
        std::fs::read_to_string(previous.join("custom/hud/resource/a.res")).expect("read"),
        "CHANGED"
    );
    assert!(!previous.join("custom/titan-core").exists());
    assert!(staging_is_clean(&tf2));
}

#[test]
fn a_restore_that_was_cut_off_while_unpacking_is_dropped() {
    let dir = tempfile::tempdir().expect("tempdir");
    let tf2 = fake_tf2(dir.path());
    let root = tf2.restore_staging_dir();
    put(&root.join("1/titan-unpacking"), "");
    put(&root.join("1/custom/hud/a.res"), "half");
    // This one was moving the player's folders.
    put(&root.join("2/custom/titan-core/a.vtf"), "B");
    let zip = dir.path().join("b.zip");
    make_zip(&zip, &[(MARKER, Some(&marker())), ("custom/hud/a.res", Some(b"x"))]);
    restore_blocking(&tf2, &zip, |_, _| {}).expect("restore");
    let left: Vec<_> = std::fs::read_dir(&root).expect("read").map(|e| e.expect("entry").file_name()).collect();
    assert_eq!(left, ["2"]);
    assert!(!tf2.custom_dir.join("titan-unpacking").exists());
}

#[test]
fn rejects_zip_slip_and_foreign_entries() {
    let dir = tempfile::tempdir().expect("tempdir");
    let tf2 = fake_tf2(dir.path());
    let m = marker();
    let ok: Entry<'_> = ("custom/hud/a.res", Some(b"x"));
    let cases: [Vec<Entry<'_>>; 5] = [
        vec![(MARKER, Some(&m)), ok, ("../evil.txt", Some(b"x"))],
        vec![(MARKER, Some(&m)), ok, ("bin/evil.dll", Some(b"x"))],
        // Directory entries are validated too.
        vec![(MARKER, Some(&m)), ok, ("bin/", None)],
        vec![(MARKER, Some(&m)), ok, ("custom/con/a.txt", Some(b"x"))],
        vec![(MARKER, Some(&m)), ok, ("custom/hud./a.txt", Some(b"x"))],
    ];
    for entries in cases {
        let zip_path = dir.path().join("bad.zip");
        make_zip(&zip_path, &entries);
        let result = restore_blocking(&tf2, &zip_path, |_, _| {});
        assert!(matches!(result, Err(AppError::UnsafePath(_))), "{entries:?}: {result:?}");
    }
}

#[test]
fn rejects_archives_without_marker_or_custom_files() {
    let dir = tempfile::tempdir().expect("tempdir");
    let tf2 = fake_tf2(dir.path());
    std::fs::write(tf2.custom_dir.join("keep.cfg"), "k").expect("write");
    let m = marker();
    let cases: [Vec<Entry<'_>>; 3] = [
        vec![("custom/hud/a.res", Some(b"x"))],
        vec![(MARKER, Some(b"{\"app\":\"other\"}")), ("custom/hud/a.res", Some(b"x"))],
        vec![(MARKER, Some(&m)), ("custom/", None), ("custom/hud/", None)],
    ];
    for entries in cases {
        let zip_path = dir.path().join("bad.zip");
        make_zip(&zip_path, &entries);
        let result = restore_blocking(&tf2, &zip_path, |_, _| {});
        assert!(matches!(result, Err(AppError::Invalid(_))), "{entries:?}: {result:?}");
        assert!(tf2.custom_dir.join("keep.cfg").is_file(), "custom folder untouched");
    }
}

/// Rewrites the uncompressed size of every entry named `name` (local
/// header + central directory) — what a zip bomb does.
fn forge_declared_size(bytes: &mut [u8], name: &str, size: u32) {
    let name = name.as_bytes();
    let mut i = 0;
    while i + 46 < bytes.len() {
        let sig = u32::from_le_bytes([bytes[i], bytes[i + 1], bytes[i + 2], bytes[i + 3]]);
        let (name_len_at, size_at, header) = match sig {
            0x0403_4b50 => (26, 22, 30),
            0x0201_4b50 => (28, 24, 46),
            _ => {
                i += 1;
                continue;
            }
        };
        let len = usize::from(u16::from_le_bytes([bytes[i + name_len_at], bytes[i + name_len_at + 1]]));
        if bytes.get(i + header..i + header + len) == Some(name) {
            bytes[i + size_at..i + size_at + 4].copy_from_slice(&size.to_le_bytes());
        }
        i += 4;
    }
}

#[test]
fn zip_bomb_is_capped_and_cleaned_up() {
    let dir = tempfile::tempdir().expect("tempdir");
    let tf2 = fake_tf2(dir.path());
    std::fs::write(tf2.custom_dir.join("keep.cfg"), "k").expect("write");
    let zip_path = dir.path().join("bomb.zip");
    let zeros = vec![0u8; 4 * 1024 * 1024];
    let mut zip = zip::ZipWriter::new(File::create(&zip_path).expect("create"));
    zip.start_file(MARKER, SimpleFileOptions::default()).expect("start");
    zip.write_all(&marker()).expect("write");
    zip.start_file(
        "custom/hud/a.res",
        SimpleFileOptions::default().compression_method(CompressionMethod::Deflated),
    )
    .expect("start");
    zip.write_all(&zeros).expect("write");
    zip.finish().expect("finish");

    // Declared as 1 byte: extraction stops after 2 bytes and cleans up.
    let mut bytes = std::fs::read(&zip_path).expect("read");
    forge_declared_size(&mut bytes, "custom/hud/a.res", 1);
    std::fs::write(&zip_path, bytes).expect("write");
    let result = restore_blocking(&tf2, &zip_path, |_, _| {});
    assert!(matches!(result, Err(AppError::Invalid(ref m)) if m.contains("declared")), "{result:?}");
    assert!(staging_is_clean(&tf2), "staging folder removed on error");
    assert!(tf2.custom_dir.join("keep.cfg").is_file(), "custom folder untouched");
}

/// Silence packs to almost nothing.
#[test]
fn a_file_that_compresses_very_well_is_restored() {
    let dir = tempfile::tempdir().expect("tempdir");
    let tf2 = fake_tf2(dir.path());
    let sound = tf2.custom_dir.join("hits/sound/ui/hitsound.wav");
    std::fs::create_dir_all(sound.parent().expect("parent")).expect("mkdir");
    let zeros = vec![0u8; 4 * 1024 * 1024];
    std::fs::write(&sound, &zeros).expect("write");
    let zip = dir.path().join("b.zip");
    write_zip(&tf2, &zip, false, |_, _| {}).expect("zip");
    assert!(std::fs::metadata(&zip).expect("meta").len() < 20_000, "packed 200 times smaller");
    std::fs::remove_file(&sound).expect("remove");
    restore_blocking(&tf2, &zip, |_, _| {}).expect("restore");
    assert!(std::fs::read(&sound).expect("read") == zeros);
}

#[test]
fn names_a_restore_refuses_are_left_out_and_named() {
    let dir = tempfile::tempdir().expect("tempdir");
    let tf2 = fake_tf2(dir.path());
    put(&tf2.custom_dir.join("hud").join("info.vdf"), "hud");
    put(&tf2.custom_dir.join("hud").join(" old.res"), "old");
    put(&tf2.custom_dir.join(" copy").join("info.vdf"), "copy");
    let zip = dir.path().join("b.zip");
    let (files, mut left_out) = write_zip(&tf2, &zip, false, |_, _| {}).expect("zip");
    left_out.sort();
    assert_eq!((files, left_out), (1, vec!["custom/ copy".to_owned(), "custom/hud/ old.res".to_owned()]));
    let report = restore_blocking(&tf2, &zip, |_, _| {}).expect("restore");
    assert_eq!(text(&tf2.custom_dir.join("hud").join("info.vdf")), "hud");
    assert_eq!(text(&report.previous[0].join("custom").join(" copy").join("info.vdf")), "copy");
}

#[test]
fn restore_skips_titan_pack_state_files() {
    let dir = tempfile::tempdir().expect("tempdir");
    let tf2 = fake_tf2(dir.path());
    let zip_path = dir.path().join("b.zip");
    let m = marker();
    make_zip(
        &zip_path,
        &[
            (MARKER, Some(&m)),
            ("custom/titan-core/.titan-pack.json", Some(b"{}")),
            ("custom/titan-core/materials/a.vtf", Some(b"forged")),
        ],
    );
    restore_blocking(&tf2, &zip_path, |_, _| {}).expect("restore");
    assert!(tf2.custom_dir.join("titan-core/materials/a.vtf").is_file());
    assert!(!tf2.custom_dir.join("titan-core/.titan-pack.json").exists());
}

#[test]
fn failed_moves_are_rolled_back() {
    let dir = tempfile::tempdir().expect("tempdir");
    let a = dir.path().join("a");
    let b = dir.path().join("b");
    std::fs::create_dir(&a).expect("mkdir");
    let moves = vec![
        (a.clone(), b.clone()),
        (dir.path().join("missing"), dir.path().join("c")),
    ];
    let (err, rolled_back) = apply_moves(&moves).expect_err("second move fails");
    assert!(rolled_back, "{err}");
    assert!(a.is_dir() && !b.exists());
}

#[test]
fn prunes_old_pre_restore_folders() {
    let dir = tempfile::tempdir().expect("tempdir");
    for ts in 0..5 {
        let path = unique_dir(dir.path(), 100).expect("dir");
        let time = std::time::UNIX_EPOCH + std::time::Duration::from_secs(1_000 + ts);
        crate::fsutil::set_dir_modified(&path, time).expect("mtime");
    }
    prune_old_dirs(dir.path(), 3);
    let mut left: Vec<String> = std::fs::read_dir(dir.path())
        .expect("read")
        .map(|e| e.expect("entry").file_name().to_string_lossy().into_owned())
        .collect();
    left.sort();
    assert_eq!(left, ["100-2", "100-3", "100-4"]);
}

fn put(path: &Path, text: &str) {
    std::fs::create_dir_all(path.parent().expect("parent")).expect("mkdir");
    std::fs::write(path, text).expect("write");
}

fn text(path: &Path) -> String {
    std::fs::read_to_string(path).unwrap_or_else(|e| panic!("{}: {e}", path.display()))
}

/// A link to a folder, the kind that needs no administrator on Windows.
fn link_dir(target: &Path, link: &Path) {
    #[cfg(windows)]
    {
        let made = std::process::Command::new("cmd").args(["/C", "mklink", "/J"]).arg(link).arg(target).output();
        let made = made.expect("mklink");
        assert!(made.status.success(), "{}", String::from_utf8_lossy(&made.stderr));
    }
    #[cfg(unix)]
    std::os::unix::fs::symlink(target, link).expect("link");
}

#[test]
fn own_files_named_like_titan_are_backed_up() {
    let dir = tempfile::tempdir().expect("tempdir");
    let tf2 = fake_tf2(dir.path());
    let custom = tf2.custom_dir.clone();
    put(&custom.join("titan-hitsounds.vpk"), "sounds");
    put(&custom.join("titan-notes").join("readme.txt"), "mine");
    put(&custom.join("titan-core").join("a.vtf"), "pack");
    put(&custom.join("titan-core").join(STATE_FILE), "{}");
    let zip = dir.path().join("b.zip");
    assert_eq!(write_zip(&tf2, &zip, false, |_, _| {}).expect("zip").0, 2, "the pack is left out");

    put(&custom.join("titan-hitsounds.vpk"), "changed");
    std::fs::remove_dir_all(custom.join("titan-notes")).expect("remove");
    restore_blocking(&tf2, &zip, |_, _| {}).expect("restore");
    assert_eq!(text(&custom.join("titan-hitsounds.vpk")), "sounds");
    assert_eq!(text(&custom.join("titan-notes").join("readme.txt")), "mine");
    assert_eq!(text(&custom.join("titan-core").join("a.vtf")), "pack");
    assert!(custom.join("titan-core").join(STATE_FILE).is_file(), "the pack stays installed");
}

/// Backups of older launchers have no file or folder named `titan-…` in them.
#[test]
fn own_files_named_like_titan_stay_when_the_backup_has_none() {
    let dir = tempfile::tempdir().expect("tempdir");
    let tf2 = fake_tf2(dir.path());
    put(&tf2.custom_dir.join("titan-hitsounds.vpk"), "sounds");
    put(&tf2.disabled_dir().join("titan-notes").join("readme.txt"), "mine");
    let zip = dir.path().join("b.zip");
    make_zip(&zip, &[(MARKER, Some(&marker())), ("custom/hud/a.res", Some(b"x"))]);
    restore_blocking(&tf2, &zip, |_, _| {}).expect("restore");
    assert_eq!(text(&tf2.custom_dir.join("titan-hitsounds.vpk")), "sounds");
    assert_eq!(text(&tf2.disabled_dir().join("titan-notes").join("readme.txt")), "mine");
}

#[test]
fn linked_folders_are_backed_up_and_loops_end() {
    let dir = tempfile::tempdir().expect("tempdir");
    let tf2 = fake_tf2(dir.path());
    let elsewhere = dir.path().join("my-hud");
    put(&elsewhere.join("info.vdf"), "hud");
    put(&tf2.tf_dir.join("gameinfo.txt"), "the game");
    let gone = dir.path().join("gone");
    std::fs::create_dir(&gone).expect("mkdir");
    // Two links to one folder, one into itself, one to the game, one to nothing.
    link_dir(&elsewhere, &tf2.custom_dir.join("hud"));
    link_dir(&elsewhere, &tf2.custom_dir.join("hud-too"));
    link_dir(&elsewhere, &elsewhere.join("again"));
    link_dir(&tf2.tf_dir, &tf2.custom_dir.join("game"));
    link_dir(&gone, &tf2.custom_dir.join("gone"));
    std::fs::remove_dir(&gone).expect("remove");
    let zip = dir.path().join("b.zip");
    assert_eq!(write_zip(&tf2, &zip, false, |_, _| {}).expect("zip").0, 2);

    restore_blocking(&tf2, &zip, |_, _| {}).expect("restore");
    for name in ["hud", "hud-too"] {
        let hud = tf2.custom_dir.join(name);
        assert!(!hud.symlink_metadata().expect("restored").is_symlink(), "a normal folder now");
        assert_eq!(text(&hud.join("info.vdf")), "hud");
        assert!(!hud.join("again").exists());
    }
    assert!(!tf2.custom_dir.join("game").exists());
    assert_eq!(text(&elsewhere.join("info.vdf")), "hud", "the files behind the link stay");
}

#[test]
fn a_backup_of_only_turned_off_items_is_restored() {
    let dir = tempfile::tempdir().expect("tempdir");
    let tf2 = fake_tf2(dir.path());
    let hud = tf2.disabled_dir().join("hud").join("info.vdf");
    put(&hud, "off");
    let zip = dir.path().join("b.zip");
    write_zip(&tf2, &zip, false, |_, _| {}).expect("zip");
    std::fs::remove_file(&hud).expect("remove");
    restore_blocking(&tf2, &zip, |_, _| {}).expect("restore");
    assert_eq!(text(&hud), "off");
    assert!(tf2.custom_dir.is_dir());
}

fn is_link(path: &Path) -> bool {
    path.symlink_metadata().is_ok_and(|meta| meta.is_symlink())
}

/// `tf/custom` as a link to `<root>/big/custom`, with a HUD, a linked HUD and
/// an installed pack in it. Returns that folder and a backup to restore.
fn linked_custom(root: &Path, tf2: &Tf2Install) -> (PathBuf, PathBuf) {
    let real = root.join("big").join("custom");
    put(&real.join("hud").join("info.vdf"), "old");
    put(&real.join("titan-core").join("a.vtf"), "pack");
    put(&root.join("my-hud").join("info.vdf"), "mine");
    link_dir(&root.join("my-hud"), &real.join("linked"));
    std::fs::remove_dir(&tf2.custom_dir).expect("remove");
    link_dir(&real, &tf2.custom_dir);
    put(&tf2.disabled_dir().join("off").join("info.vdf"), "old");
    let zip = root.join("b.zip");
    let files: [Entry<'_>; 3] = [
        (MARKER, Some(br#"{"app":"titan-desktop"}"#)),
        ("custom/hud/info.vdf", Some(b"new")),
        ("custom_disabled/off/info.vdf", Some(b"new")),
    ];
    make_zip(&zip, &files);
    (real, zip)
}

#[test]
fn a_linked_custom_folder_stays_a_link() {
    // On the drive of TF2, and as if on another one.
    let drives: [(bool, Crosses); 2] = [(false, |_, _| false), (true, |_, _| true)];
    for (other_drive, crosses) in drives {
        let dir = tempfile::tempdir().expect("tempdir");
        let tf2 = fake_tf2(dir.path());
        let (real, zip) = linked_custom(dir.path(), &tf2);
        let report = restore_with(&tf2, &zip, crosses, |_, _| {}).expect("restore");
        assert_eq!(report.files, 2);

        assert!(is_link(&tf2.custom_dir), "still a link");
        assert_eq!(text(&real.join("hud").join("info.vdf")), "new");
        assert_eq!(text(&real.join("titan-core").join("a.vtf")), "pack");
        assert!(!is_link(&real.join("linked")));
        assert_eq!(text(&tf2.disabled_dir().join("off").join("info.vdf")), "new");

        // The old files are on the drive they were on, links as links.
        assert_eq!(report.previous.len(), if other_drive { 2 } else { 1 });
        let kept = report.previous.iter().find(|dir| dir.join("custom").is_dir()).expect("kept").join("custom");
        assert_eq!(kept.starts_with(tf2.staging_dir()), !other_drive);
        assert_eq!(dir.path().join("big").join("titan_staging").exists(), other_drive);
        assert_eq!(text(&kept.join("hud").join("info.vdf")), "old");
        assert!(is_link(&kept.join("linked")));
        assert_eq!(text(&dir.path().join("my-hud").join("info.vdf")), "mine");
        assert!(!kept.join("titan-core").exists());
        let off = report.previous.iter().find(|dir| dir.join("custom_disabled").is_dir()).expect("kept");
        assert!(off.starts_with(tf2.staging_dir()));
        assert!(staging_is_clean(&tf2));
        let unpacked = dir.path().join("big").join("titan_staging").join("restore");
        assert!(std::fs::read_dir(unpacked).map_or(true, |mut d| d.next().is_none()));
    }
}

/// A second link to the same folder can't be swapped as well.
#[test]
fn a_failed_restore_behind_a_link_changes_nothing() {
    let dir = tempfile::tempdir().expect("tempdir");
    let tf2 = fake_tf2(dir.path());
    let (real, zip) = linked_custom(dir.path(), &tf2);
    std::fs::remove_dir_all(tf2.disabled_dir()).expect("remove");
    link_dir(&real, &tf2.disabled_dir());
    let result = restore_blocking(&tf2, &zip, |_, _| {});
    assert!(matches!(result, Err(AppError::Invalid(ref m)) if m.contains("Nothing was changed")), "{result:?}");
    assert!(is_link(&tf2.custom_dir) && is_link(&real.join("linked")));
    assert_eq!(text(&real.join("hud").join("info.vdf")), "old");
    assert_eq!(text(&real.join("titan-core").join("a.vtf")), "pack");
    assert!(!real.join("off").exists());
    assert!(staging_is_clean(&tf2));
    assert_eq!(std::fs::read_dir(tf2.pre_restore_dir()).expect("read").count(), 0);
}

#[test]
fn a_custom_folder_that_links_nowhere_or_to_the_game_is_refused() {
    let dir = tempfile::tempdir().expect("tempdir");
    let tf2 = fake_tf2(dir.path());
    let (real, zip) = linked_custom(dir.path(), &tf2);
    std::fs::rename(&real, dir.path().join("moved")).expect("rename");
    restore_blocking(&tf2, &zip, |_, _| {}).expect_err("leads nowhere");
    std::fs::rename(dir.path().join("moved"), &real).expect("rename");

    std::fs::remove_dir_all(tf2.disabled_dir()).expect("remove");
    link_dir(&tf2.tf_dir, &tf2.disabled_dir());
    let result = restore_blocking(&tf2, &zip, |_, _| {});
    assert!(matches!(result, Err(AppError::Invalid(ref m)) if m.contains("TF2's own folder")), "{result:?}");
    assert_eq!(text(&real.join("hud").join("info.vdf")), "old");
    assert!(is_link(&tf2.custom_dir) && is_link(&tf2.disabled_dir()));
}
