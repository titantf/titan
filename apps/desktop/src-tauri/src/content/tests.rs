use std::sync::Arc;

use super::moved::tests::{Player, Site};
use super::staged::is_staged;
use super::*;
use crate::tf2::Tf2Install;

#[tokio::test]
async fn swap_replaces_target_and_cleans_old() {
    let dir = tempfile::tempdir().expect("tempdir");
    let target = dir.path().join("custom/titan-core");
    let staging = dir.path().join("titan_staging/packs/core");
    let old = dir.path().join("titan_staging/packs/core.old");
    std::fs::create_dir_all(&target).expect("mkdir");
    std::fs::write(target.join("old.txt"), "old").expect("write");
    std::fs::create_dir_all(&staging).expect("mkdir");
    std::fs::write(staging.join("new.txt"), "new").expect("write");

    swap_into_place(&staging, &target, &old).await.expect("swap");
    assert!(target.join("new.txt").is_file());
    assert!(!target.join("old.txt").exists());
    assert!(!staging.exists());
    assert!(!old.exists());
}

#[tokio::test]
async fn a_pack_that_is_turned_off_is_swapped_inside_its_own_folder() {
    let dir = tempfile::tempdir().expect("tempdir");
    let tf = dir.path().join("tf");
    let tf2 = Tf2Install {
        game_dir: dir.path().to_path_buf(),
        custom_dir: tf.join("custom"),
        tf_dir: tf.clone(),
        patch_version: None,
        source: "manual",
    };
    let paths = PackPaths::new(&tf2, "core");
    let (target, old) = (&paths.disabled, paths.aside(&paths.disabled));
    assert_eq!(paths.aside(&paths.enabled), paths.old);
    // The second folder is what an earlier swap could not delete.
    for folder in [target, &old] {
        std::fs::create_dir_all(folder).expect("mkdir");
        std::fs::write(folder.join("a.vtf"), "old").expect("write");
    }
    swap_into_place(&paths.staging, target, &old).await.expect_err("no staging");
    assert_eq!(std::fs::read_to_string(target.join("a.vtf")).expect("restored"), "old");
    assert!(!old.exists());

    std::fs::create_dir_all(&paths.staging).expect("mkdir");
    std::fs::write(paths.staging.join("a.vtf"), "new").expect("write");
    swap_into_place(&paths.staging, target, &old).await.expect("swap");
    assert_eq!(std::fs::read_to_string(target.join("a.vtf")).expect("read"), "new");
    assert!(!old.exists() && !paths.staging.exists() && !paths.enabled.exists());
}

#[tokio::test]
async fn swap_rolls_back_when_staging_is_missing() {
    let dir = tempfile::tempdir().expect("tempdir");
    let target = dir.path().join("custom/titan-core");
    let staging = dir.path().join("titan_staging/packs/core");
    let old = dir.path().join("titan_staging/packs/core.old");
    std::fs::create_dir_all(&target).expect("mkdir");
    std::fs::write(target.join("keep.txt"), "installed").expect("write");

    let err = swap_into_place(&staging, &target, &old).await.expect_err("no staging");
    assert!(err.to_string().contains("core"), "error names the path: {err}");
    assert_eq!(std::fs::read_to_string(target.join("keep.txt")).expect("restored"), "installed");
    assert!(!old.exists());
}

#[test]
fn a_pack_in_use_is_replaced_only_while_tf2_is_closed() {
    let dir = tempfile::tempdir().expect("tempdir");
    let there = dir.path();
    let refused = check_replace(there, false, || Some(true));
    assert!(matches!(refused, Err(AppError::GameRunning)));
    assert!(check_replace(there, false, || Some(false)).is_ok());
    assert!(check_replace(there, false, || None).is_ok(), "Steam doesn't say");
    assert!(check_replace(there, true, || Some(true)).is_ok(), "turned off");
    assert!(check_replace(&there.join("new"), false, || Some(true)).is_ok(), "a first install");
}

#[tokio::test]
async fn recovers_an_interrupted_swap() {
    let dir = tempfile::tempdir().expect("tempdir");
    let tf = dir.path().join("tf");
    std::fs::create_dir_all(tf.join("custom")).expect("mkdir");
    let tf2 = Tf2Install {
        game_dir: dir.path().to_path_buf(),
        custom_dir: tf.join("custom"),
        tf_dir: tf.clone(),
        patch_version: None,
        source: "manual",
    };
    let paths = PackPaths::new(&tf2, "core");
    assert!(paths.staging.starts_with(tf.join("titan_staging/packs")));
    // Crash between `target → old` and `staging → target`.
    std::fs::create_dir_all(&paths.old).expect("mkdir");
    std::fs::write(paths.old.join("a.vtf"), "good").expect("write");
    paths.recover().await.expect("recover");
    assert_eq!(std::fs::read_to_string(paths.enabled.join("a.vtf")).expect("read"), "good");
    assert!(!paths.old.exists());
    // Nothing to do when the pack is in place.
    paths.recover().await.expect("noop");
    assert!(paths.enabled.is_dir());
    // On another drive the old version waits beside the pack.
    let (old, new) = (tf.join("custom/.titan-old-titan-core"), tf.join("custom/.titan-new-titan-core"));
    std::fs::rename(&paths.enabled, &old).expect("rename");
    std::fs::create_dir(&new).expect("mkdir");
    paths.recover().await.expect("recover");
    assert!(paths.enabled.join("a.vtf").is_file());
    assert!(!old.exists() && !new.exists());
}

#[test]
fn a_pack_comes_off_whole_or_not_at_all() {
    let dir = tempfile::tempdir().expect("tempdir");
    let tf = dir.path().join("tf");
    let tf2 = Tf2Install {
        game_dir: dir.path().to_path_buf(),
        custom_dir: tf.join("custom"),
        tf_dir: tf.clone(),
        patch_version: None,
        source: "manual",
    };
    let paths = PackPaths::new(&tf2, "core");
    let aside = paths.aside(&paths.disabled);
    for folder in [&paths.enabled, &paths.disabled, &paths.staging, &paths.old, &aside] {
        std::fs::create_dir_all(folder).expect("mkdir");
        std::fs::write(folder.join("a.vtf"), "a").expect("write");
        std::fs::write(folder.join("b.vtf"), "b").expect("write");
    }
    // Only Windows keeps a file in place while a program has it open.
    #[cfg(windows)]
    {
        let held = std::fs::File::open(paths.enabled.join("b.vtf")).expect("open");
        let refused = disk::take_off(&tf2, "core");
        assert!(matches!(refused, Err(AppError::InUse { .. })), "{refused:?}");
        assert!(paths.enabled.join("a.vtf").is_file() && paths.enabled.join("b.vtf").is_file());
        drop(held);
    }
    disk::take_off(&tf2, "core").expect("off");
    for folder in [&paths.enabled, &paths.disabled, &paths.staging, &paths.old, &aside] {
        assert!(!folder.exists(), "{}", folder.display());
    }
    assert!(tf2.custom_dir.is_dir());
    disk::take_off(&tf2, "core").expect("not there is fine");
}

#[tokio::test]
async fn scan_disk_honours_cancel_and_reports_progress() {
    let dir = tempfile::tempdir().expect("tempdir");
    for name in ["a", "b", "c"] {
        std::fs::write(dir.path().join(name), name).expect("write");
    }
    let seen = Arc::new(std::sync::Mutex::new(Vec::new()));
    let log = Arc::clone(&seen);
    let files = scan_disk(dir.path().to_path_buf(), CancellationToken::new(), move |d, t| {
        log.lock().expect("lock").push((d, t));
    })
    .await
    .expect("scan");
    assert_eq!(files.len(), 3);
    assert_eq!(seen.lock().expect("lock").last(), Some(&(3, 3)));

    let cancelled = CancellationToken::new();
    cancelled.cancel();
    let result = scan_disk(dir.path().to_path_buf(), cancelled, |_, _| {}).await;
    assert!(matches!(result, Err(AppError::Cancelled)));
}

#[tokio::test]
async fn detects_hard_link_support() {
    let dir = tempfile::tempdir().expect("tempdir");
    assert!(hard_links_supported(dir.path().to_path_buf()).await);
    assert!(!hard_links_supported(dir.path().join("missing")).await);
    assert_eq!(std::fs::read_dir(dir.path()).expect("read").count(), 0, "probe cleaned up");
}

#[tokio::test]
async fn prune_and_scan() {
    let dir = tempfile::tempdir().expect("tempdir");
    let root = dir.path().to_path_buf();
    std::fs::create_dir_all(root.join("a/b")).expect("mkdir");
    std::fs::write(root.join("a/b/keep.vtf"), "x").expect("write");
    std::fs::write(root.join("a/b/stale.vtf.part"), "x").expect("write");
    std::fs::create_dir_all(root.join("empty/dir")).expect("mkdir");
    prune(root.clone(), HashSet::from(["a/b/keep.vtf".to_owned()]))
        .await
        .expect("prune");
    assert!(root.join("a/b/keep.vtf").exists());
    assert!(!root.join("a/b/stale.vtf.part").exists());
    assert!(!root.join("empty").exists());
    let scanned = scan_disk(root.clone(), CancellationToken::new(), |_, _| {})
        .await
        .expect("scan");
    assert_eq!(scanned.len(), 1);
    assert_eq!(scanned[0].path, "a/b/keep.vtf");
}

/// titan#1541: on Windows a folder keeps the spelling it was made with, and
/// the files that the pack lists under another spelling stay.
#[tokio::test]
async fn prune_keeps_files_of_a_folder_spelled_two_ways() {
    let dir = tempfile::tempdir().expect("tempdir");
    let root = dir.path().to_path_buf();
    let files = ["models/CoF/face.vtf", "models/cof/face_normal.vtf"];
    for file in files {
        let path = root.join(file);
        std::fs::create_dir_all(path.parent().expect("parent")).expect("mkdir");
        std::fs::write(path, "x").expect("write");
    }
    std::fs::write(root.join("models/CoF/stale.vtf"), "x").expect("write");
    prune(root.clone(), files.map(str::to_owned).into()).await.expect("prune");
    for file in files {
        assert!(root.join(file).is_file(), "{file}");
    }
    assert!(!root.join("models/CoF/stale.vtf").exists());
}

/// titan#1100: Cancel all while a pack is Comparing (re-hashing what an
/// earlier, cancelled run left in staging) stops at once, also in the middle
/// of a file, instead of when every staged file has been hashed.
#[tokio::test]
async fn comparing_staged_files_stops_on_cancel() {
    use sha2::{Digest, Sha256};

    let dir = tempfile::tempdir().expect("tempdir");
    let staging = dir.path().join("staging");
    std::fs::create_dir_all(&staging).expect("mkdir");
    let body = vec![3u8; 3 * 1024 * 1024];
    std::fs::write(staging.join("big.vpk"), &body).expect("write");
    let file = manifest::ManifestFile {
        path: "big.vpk".into(),
        size: body.len() as u64,
        sha256: hex::encode(Sha256::digest(&body)),
        url: String::new(),
    };
    let missing = manifest::ManifestFile { path: "gone.vpk".into(), ..file.clone() };
    let app = tauri::test::mock_app();
    let files = [file.clone(), missing];

    let pending = not_staged(app.handle(), "mvm", &files, &staging, &CancellationToken::new())
        .await
        .expect("compare");
    assert_eq!(pending.len(), 1, "the staged file is reused");
    assert_eq!(pending[0].path, "gone.vpk");

    let cancelled = CancellationToken::new();
    cancelled.cancel();
    let result = not_staged(app.handle(), "mvm", &files, &staging, &cancelled).await;
    assert!(matches!(result, Err(AppError::Cancelled)), "{result:?}");
    // The hash itself stops too (it used to read the whole file and answer
    // "not staged", so the install went on).
    let result = is_staged(&staging.join("big.vpk"), &file, &cancelled).await;
    assert!(matches!(result, Err(AppError::Cancelled)), "{result:?}");
}

/// A mod whose install fills the drive frees it again; after any other error
/// the download stays for the next try.
#[tokio::test]
async fn only_a_full_drive_drops_what_was_downloaded() {
    let dir = tempfile::tempdir().expect("tempdir");
    let staging = dir.path().join("gamebanana-5");
    std::fs::create_dir_all(staging.join("raw")).expect("mkdir");
    std::fs::write(staging.join("1.archive"), "x").expect("write");
    let after = |kind: std::io::ErrorKind| disk::free_if_full::<()>(&staging, Err(std::io::Error::from(kind).into()));
    assert!(after(std::io::ErrorKind::TimedOut).await.is_err());
    assert!(staging.join("1.archive").is_file());
    assert!(after(std::io::ErrorKind::StorageFull).await.is_err());
    assert!(!staging.exists());
}

/// Titan Core 1 is installed, and 2 is out.
async fn one_behind(site: &Site) -> Player {
    let player = Player::new(site);
    site.publish_as(&[("core", "1", &[("sound/ui/hit.wav", "one")])], "tf");
    player.install("core").await.expect("first install");
    site.publish_as(&[("core", "2", &[("sound/ui/hit.wav", "second")])], "tf");
    player
}

fn sound(player: &Player) -> std::path::PathBuf {
    player.dir.path().join("tf/custom/titan-core/sound/ui/hit.wav")
}

/// The recorded version, and what the file says.
async fn installed(player: &Player) -> (String, String) {
    let local = read_local(&player.dir.path().join("tf/custom/titan-core")).await.expect("record");
    (local.version, std::fs::read_to_string(sound(player)).expect("file"))
}

/// It said "done" and stayed on the old version (#3581).
#[tokio::test]
async fn an_update_without_titan_tf_says_so() {
    let site = Site::start().await;
    let player = one_behind(&site).await;
    site.lose("/api/", usize::MAX);
    let error = player.install("core").await.expect_err("titan.tf is away");
    assert!(error.is_unreachable(), "{error}");
    assert_eq!(installed(&player).await, ("1".to_owned(), "one".to_owned()));

    site.lose("", 0);
    player.install("core").await.expect("titan.tf is back");
    assert_eq!(installed(&player).await, ("2".to_owned(), "second".to_owned()));
}

#[tokio::test]
async fn an_update_waits_for_the_connection() {
    let site = Site::start().await;
    let player = one_behind(&site).await;
    site.lose("/api/", 1);
    player.install("core").await.expect("back within the wait");
    assert_eq!(installed(&player).await, ("2".to_owned(), "second".to_owned()));
}

#[tokio::test]
async fn cancel_ends_the_wait_for_the_connection() {
    let site = Site::start().await;
    let player = one_behind(&site).await;
    let before = site.lists_of("core");
    site.lose("/api/", usize::MAX);
    let cancel = async {
        while site.lists_of("core") < before + 2 {
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
        assert!(player.state.cancel_job("content:core"));
    };
    let both = async { tokio::join!(player.install("core"), cancel) };
    let (result, ()) = tokio::time::timeout(Duration::from_secs(20), both).await.expect("it waits, then stops");
    assert!(matches!(result, Err(AppError::Cancelled)), "{result:?}");
    assert_eq!(installed(&player).await, ("1".to_owned(), "one".to_owned()));
}

#[tokio::test]
async fn a_repair_works_without_titan_tf() {
    let site = Site::start().await;
    let player = one_behind(&site).await;
    let app = tauri::test::mock_app();
    let repair = || install_pack(app.handle(), &player.state, "core", InstallMode::Repair);
    site.lose("/api/", usize::MAX);
    std::fs::write(sound(&player), "xxx").expect("break");
    let before = site.lists_of("core");
    assert_eq!(repair().await.expect("repair").downloaded_files, 1);
    assert_eq!(site.lists_of("core"), before + 1, "it doesn't wait");
    assert_eq!(installed(&player).await, ("1".to_owned(), "one".to_owned()));
    assert!(repair().await.expect("nothing to repair").up_to_date);
}

/// TF2 writes `sound/sound.cache` into packs, or over the pack's own. That is
/// no damage, and a repair doesn't build a whole pack again for it.
#[tokio::test]
async fn what_tf2_writes_in_a_pack_is_no_damage() {
    let site = Site::start().await;
    let player = Player::new(&site);
    site.publish_as(&[("core", "1", &[("sound/ui/hit.wav", "one"), ("sound/sound.cache", "ours")])], "tf");
    player.install("core").await.expect("install");
    let pack = player.dir.path().join("tf/custom/titan-core");
    let written = [pack.join("sound/sound.cache"), pack.join("sound/ui/sound.cache")];
    for file in &written {
        std::fs::write(file, "written by TF2").expect("write");
    }
    let app = tauri::test::mock_app();
    let never = CancellationToken::new();
    let report = verify::run_verify(app.handle(), &player.state, "core", &never).await.expect("check");
    assert!(report.ok, "{report:?}");
    let repair = || install_pack(app.handle(), &player.state, "core", InstallMode::Repair);
    let report = repair().await.expect("repair");
    assert!(report.up_to_date && report.downloaded_files == 0, "{report:?}");
    for file in &written {
        assert_eq!(std::fs::read_to_string(file).expect("left alone"), "written by TF2");
    }

    std::fs::write(sound(&player), "xxx").expect("break");
    repair().await.expect("repair");
    assert_eq!(installed(&player).await, ("1".to_owned(), "one".to_owned()));
}

/// Verify called every file that a newer version adds or changes damaged.
#[tokio::test]
async fn an_older_version_is_checked_against_its_own_files() {
    let site = Site::start().await;
    let player = one_behind(&site).await;
    let app = tauri::test::mock_app();
    let (handle, never) = (app.handle(), CancellationToken::new());
    let check = || verify::run_verify(handle, &player.state, "core", &never);
    let report = check().await.expect("check");
    assert!(report.ok && report.checked == 1, "{report:?}");
    std::fs::write(sound(&player), "xxx").expect("break");
    assert_eq!(check().await.expect("check").corrupted, ["sound/ui/hit.wav"]);
    player.install("core").await.expect("update");
    assert!(check().await.expect("check").ok);
}

/// A repair ended at the very file it was asked to bring back.
#[cfg(windows)]
#[tokio::test]
async fn a_scan_goes_on_after_a_file_that_cannot_be_read() {
    use std::os::windows::fs::OpenOptionsExt;

    let dir = tempfile::tempdir().expect("tempdir");
    for name in ["a", "b", "c"] {
        std::fs::write(dir.path().join(name), name).expect("write");
    }
    let held = std::fs::File::options().read(true).share_mode(0).open(dir.path().join("b")).expect("open");
    let files = scan_disk(dir.path().to_path_buf(), CancellationToken::new(), |_, _| {}).await.expect("scan");
    let mut paths: Vec<_> = files.into_iter().map(|file| file.path).collect();
    paths.sort();
    assert_eq!(paths, ["a", "c"]);
    drop(held);
}
