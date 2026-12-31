//! Mods against archives made here: nothing is downloaded. One ignored test
//! installs the real ones: `cargo test real_mods -- --ignored`.

use std::io::Write;
use std::path::PathBuf;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::Instant;

use zip::write::SimpleFileOptions;

use super::unpack::{is_safe_mod_path, Format};
use super::*;
use crate::custom::detect::build_vpk;
use crate::settings::Settings;

pub fn zip(files: &[(&str, &[u8])]) -> Vec<u8> {
    let mut zip = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
    for (name, data) in files {
        zip.start_file(*name, SimpleFileOptions::default())
            .expect("start");
        zip.write_all(data).expect("write");
    }
    zip.finish().expect("finish").into_inner()
}

fn sha(data: &[u8]) -> String {
    hex::encode(Sha256::digest(data))
}

pub struct Player {
    dir: tempfile::TempDir,
    pub state: AppState,
    pub app: tauri::App<tauri::test::MockRuntime>,
}

impl Player {
    pub fn new() -> Self {
        let dir = tempfile::tempdir().expect("tempdir");
        std::fs::create_dir_all(dir.path().join("tf/custom")).expect("mkdir");
        std::fs::write(
            dir.path().join("tf/gameinfo.txt"),
            "\"GameInfo\"\n{\n}\n",
        )
        .expect("gameinfo");
        let settings = Settings {
            tf2_path: Some(dir.path().to_path_buf()),
            ..Settings::default()
        };
        let state = AppState::new(settings, dir.path().join("settings.json")).expect("state");
        Self {
            dir,
            state,
            app: tauri::test::mock_app(),
        }
    }

    pub fn tf(&self, path: &str) -> PathBuf {
        self.dir.path().join("tf").join(path)
    }

    pub fn write(&self, path: &str, text: &str) {
        let path = self.tf(path);
        std::fs::create_dir_all(path.parent().expect("parent")).expect("mkdir");
        std::fs::write(path, text).expect("write");
    }

    pub fn read(&self, path: &str) -> Option<String> {
        std::fs::read_to_string(self.tf(path)).ok()
    }

    /// Puts the archive where a finished download would be, then installs.
    async fn install(&self, m: &'static Mod, archive: &[u8], mode: InstallMode) -> AppResult<InstallReport> {
        self.install_when(m, archive, mode, || Some(false)).await
    }

    async fn install_when(
        &self,
        m: &'static Mod,
        archive: &[u8],
        mode: InstallMode,
        running: Running,
    ) -> AppResult<InstallReport> {
        let staging = self.tf(&format!("titan_staging/packs/{}", m.key));
        std::fs::create_dir_all(&staging).expect("mkdir");
        std::fs::write(staging.join("archive"), archive).expect("archive");
        super::install_when(
            self.app.handle(),
            &self.state,
            m,
            mode,
            &CancellationToken::new(),
            running,
        )
        .await
    }
}

/// A mod whose known files are exactly `files`.
fn listed(key: &'static str, group: Option<Group>, format: Format, archive: &[u8], files: &[(&str, &[u8])]) -> &'static Mod {
    let list: String = files
        .iter()
        .map(|(path, data)| format!("{} {} {path}\n", sha(data), data.len()))
        .collect();
    Box::leak(Box::new(Mod {
        key,
        name: key,
        description: "",
        group,
        version: "1",
        published_at: "2026-12-16T00:00:00Z",
        url: "http://127.0.0.1:9/archive",
        size: archive.len() as u64,
        sha256: Box::leak(sha(archive).into_boxed_str()),
        format,
        contents: Contents::Listed(Box::leak(list.into_boxed_str())),
    }))
}

#[test]
fn the_catalogue_is_complete() {
    let mut keys = HashSet::new();
    for m in MODS {
        assert!(manifest::is_valid_key(m.key) && keys.insert(m.key), "{}", m.key);
        // Made here from TF2's own files: no archive, see `payload_bar`.
        let built = matches!(m.contents, Contents::Built);
        assert!(built || (m.url.starts_with("https://") && m.sha256.len() == 64), "{}", m.key);
        if let Some(files) = m.files() {
            assert!(files.len() >= 3, "{}", m.key);
            for file in files {
                assert!(is_safe_mod_path(&file.path) && file.sha256.len() == 64, "{file:?}");
            }
        }
    }
    assert_eq!(find("mvm-upgrades").and_then(Mod::files).map(|f| f.len()), Some(17));
    assert_eq!(find("main-menu").and_then(Mod::files).map(|f| f.len()), Some(13));
    assert!(find("core").is_none());
}

#[test]
fn hud_paths_are_safe_and_stay_inside() {
    assert!(is_safe_mod_path("#customizations/it's a hud, really/a.res"));
    for path in ["../a.res", "a/../../b.res", "/a.res", "C:/a.res", "a\\b.res", ".git/a.res", ""] {
        assert!(!is_safe_mod_path(path), "{path}");
    }
}

#[tokio::test]
async fn installs_a_folder_of_a_zip_and_leaves_programs_out() {
    let player = Player::new();
    let files: [(&str, &[u8]); 2] = [("resource/ui/a.res", b"a"), ("scripts/ma_pu/b.txt", b"b")];
    let archive = zip(&[
        ("Look One/resource/ui/a.res", b"a"),
        ("Look One/scripts/ma_pu/b.txt", b"b"),
        ("Look One/setup.exe", b"MZ"),
        ("Look Two/resource/ui/a.res", b"other"),
        ("readme.txt", b"hi"),
    ]);
    let m = listed("test-hud", None, Format::Zip { strip: "Look One/" }, &archive, &files);
    let report = player
        .install(m, &archive, InstallMode::Install)
        .await
        .expect("install");
    assert!(!report.up_to_date && report.downloaded_files == 0);
    assert_eq!(player.read("custom/titan-test-hud/resource/ui/a.res").as_deref(), Some("a"));
    assert!(!player.tf("custom/titan-test-hud/setup.exe").exists());
    assert!(!player.tf("titan_staging/packs/test-hud").exists());
    assert!(
        player
            .install(m, &archive, InstallMode::Install)
            .await
            .expect("again")
            .up_to_date
    );
}

#[tokio::test]
async fn an_archive_with_other_files_is_refused() {
    let player = Player::new();
    let archive = zip(&[("a.res", b"changed")]);
    let m = listed("test-hud", None, Format::Zip { strip: "" }, &archive, &[("a.res", b"a")]);
    let error = player.install(m, &archive, InstallMode::Install).await;
    assert!(matches!(error, Err(AppError::Checksum { path }) if path == "a.res"));

    let archive = zip(&[("a.res", b"a"), ("../../evil.res", b"x")]);
    let m = listed("test-hud", None, Format::Zip { strip: "" }, &archive, &[("a.res", b"a")]);
    let error = player.install(m, &archive, InstallMode::Install).await;
    assert!(matches!(error, Err(AppError::UnsafePath(_))), "{error:?}");
    assert!(!player.tf("custom/titan-test-hud").exists());
}

#[tokio::test]
async fn a_vpk_is_unpacked_to_loose_files() {
    let player = Player::new();
    let archive = zip(&[("Pack.vpk", &build_vpk(2, &[("vmt", "materials/x", "a"), ("pcf", "particles", "b")]))]);
    let files: [(&str, &[u8]); 2] = [("materials/x/a.vmt", b"pp"), ("particles/b.pcf", b"pp")];
    let m = listed("test-vpk", None, Format::ZipVpk { vpk: "Pack.vpk" }, &archive, &files);
    player
        .install(m, &archive, InstallMode::Install)
        .await
        .expect("install");
    assert_eq!(player.read("custom/titan-test-vpk/materials/x/a.vmt").as_deref(), Some("pp"));
}

#[test]
fn a_read_only_edit_replaces_the_one_saved_before() {
    let dir = tempfile::tempdir().expect("tempdir");
    let (installed, next) = (dir.path().join("installed"), dir.path().join("next"));
    std::fs::create_dir_all(installed.join(edits::SAVED)).expect("mkdir");
    std::fs::create_dir(&next).expect("mkdir");
    for (path, text) in [(installed.join(edits::SAVED).join("a.res"), "older"), (installed.join("a.res"), "newest")] {
        std::fs::write(&path, text).expect("write");
        let mut perms = std::fs::metadata(&path).expect("meta").permissions();
        perms.set_readonly(true);
        std::fs::set_permissions(&path, perms).expect("read-only");
    }
    let file = |data: &[u8]| LocalFile { path: "a.res".into(), size: data.len() as u64, sha256: sha(data) };
    let carried = edits::carry_over(&installed, &[file(b"1")], &next, &[file(b"2")], InstallMode::Install);
    assert_eq!(carried.expect("carried"), edits::Carried { kept: 1, saved: 1 });
    let saved = std::fs::read_to_string(next.join(edits::SAVED).join("a.res")).expect("read");
    assert_eq!(saved, "newest");
}

#[tokio::test]
async fn an_update_keeps_the_players_changes() {
    let player = Player::new();
    let at = |path: &str| format!("custom/titan-test-hud/{path}");
    let one: [(&str, &[u8]); 4] = [("a.res", b"a"), ("b.res", b"b"), ("c.res", b"c"), ("d.res", b"d")];
    let archive = zip(&one);
    let m = listed("test-hud", None, Format::Zip { strip: "" }, &archive, &one);
    player
        .install(m, &archive, InstallMode::Install)
        .await
        .expect("install");
    player.write(&at("a.res"), "my a");
    player.write(&at("b.res"), "my b");
    player.write(&at("mine.res"), "mine");
    player.write(&at("sound/sound.cache"), "tf2");

    // The new version changes b, drops d and leaves a and c alone.
    let two: [(&str, &[u8]); 3] = [("a.res", b"a"), ("b.res", b"b2"), ("c.res", b"c")];
    let archive = zip(&two);
    let m = listed("test-hud", None, Format::Zip { strip: "" }, &archive, &two);
    player
        .install(m, &archive, InstallMode::Install)
        .await
        .expect("update");
    assert_eq!(player.read(&at("a.res")).as_deref(), Some("my a"));
    assert_eq!(player.read(&at("b.res")).as_deref(), Some("b2"));
    assert_eq!(player.read(&at("#your-edits/b.res")).as_deref(), Some("my b"));
    assert_eq!(player.read(&at("mine.res")).as_deref(), Some("mine"));
    assert!(!player.tf(&at("d.res")).exists() && !player.tf(&at("sound/sound.cache")).exists());

    // A repair brings the originals back and saves the edit.
    player
        .install(m, &archive, InstallMode::Repair)
        .await
        .expect("repair");
    assert_eq!(player.read(&at("a.res")).as_deref(), Some("a"));
    assert_eq!(player.read(&at("#your-edits/a.res")).as_deref(), Some("my a"));
    assert_eq!(player.read(&at("#your-edits/b.res")).as_deref(), Some("my b"));
    assert_eq!(player.read(&at("mine.res")).as_deref(), Some("mine"));
}

#[tokio::test]
async fn a_first_install_turns_the_other_hud_off() {
    let player = Player::new();
    player.write("custom/toonhud/resource/clientscheme.res", "x");
    player.write("custom/other/scripts/ma_pu/x.txt", "x");
    player.write("custom/titan-mode-x/resource/clientscheme.res", "x");
    player.write("custom/titan-mode-x/.titan-pack.json", "{}");
    let files: [(&str, &[u8]); 1] = [("scripts/hudlayout.res", b"a")];
    let archive = zip(&files);
    let m = listed("test-hud", Some(Group::Hud), Format::Zip { strip: "" }, &archive, &files);
    assert_eq!(clashing(&player.state, m).await.expect("clashes"), ["toonhud"]);
    let report = player
        .install(m, &archive, InstallMode::Install)
        .await
        .expect("install");
    assert_eq!(report.turned_off, ["toonhud"]);
    assert!(player.tf("custom_disabled/toonhud/resource/clientscheme.res").exists());
    assert!(player.tf("custom/other").exists() && player.tf("custom/titan-mode-x").exists());

    // The player turns it on again: an update respects that.
    player.write("custom/toonhud/resource/clientscheme.res", "x");
    let report = player
        .install(m, &archive, InstallMode::Repair)
        .await
        .expect("repair");
    assert!(report.turned_off.is_empty() && player.tf("custom/toonhud").exists());

    // Turned off, it is repaired where it is; turning it on asks again.
    std::fs::rename(player.tf("custom/titan-test-hud"), player.tf("custom_disabled/titan-test-hud")).expect("move");
    assert_eq!(clashing(&player.state, m).await.expect("clashes"), ["toonhud"]);
    let report = player
        .install(m, &archive, InstallMode::Repair)
        .await
        .expect("repair");
    assert!(report.turned_off.is_empty() && player.tf("custom/toonhud").exists());
    assert!(!player.tf("custom/titan-test-hud").exists());

    let upgrade = listed("test-up", Some(Group::UpgradeHud), Format::Zip { strip: "" }, &archive, &files);
    assert_eq!(clashing(&player.state, upgrade).await.expect("clashes"), ["other"]);
}

/// TF2 starts while the HUD is downloading.
fn starts_later() -> Option<bool> {
    static CALLS: AtomicUsize = AtomicUsize::new(0);
    Some(CALLS.fetch_add(1, Ordering::SeqCst) > 0)
}

#[tokio::test]
async fn other_mods_go_in_any_time_but_change_only_while_tf2_is_closed() {
    let player = Player::new();
    let files: [(&str, &[u8]); 1] = [("materials/sign.vtf", b"a")];
    let archive = zip(&files);
    let m = listed("test-sign", None, Format::Zip { strip: "" }, &archive, &files);
    let open = || Some(true);
    assert!(player.install_when(m, &archive, InstallMode::Install, open).await.is_ok());
    let refused = player.install_when(m, &archive, InstallMode::Repair, open).await;
    assert!(matches!(refused, Err(AppError::GameRunning)));
    assert_eq!(player.read("custom/titan-test-sign/materials/sign.vtf").as_deref(), Some("a"));
    assert!(player.install(m, &archive, InstallMode::Repair).await.is_ok());
}

#[tokio::test]
async fn a_new_hud_waits_until_tf2_is_closed() {
    let player = Player::new();
    player.write("custom/toonhud/resource/clientscheme.res", "x");
    let files: [(&str, &[u8]); 1] = [("scripts/hudlayout.res", b"a")];
    let archive = zip(&files);
    let m = listed("test-hud", Some(Group::Hud), Format::Zip { strip: "" }, &archive, &files);
    for running in [(|| Some(true)) as Running, starts_later] {
        let refused = player.install_when(m, &archive, InstallMode::Install, running).await;
        assert!(matches!(refused, Err(AppError::GameRunning)));
        assert!(player.tf("custom/toonhud").exists());
        assert!(!player.tf("custom/titan-test-hud").exists());
    }

    // Steam doesn't say: the window has asked the player.
    let report = player.install_when(m, &archive, InstallMode::Install, || None).await;
    assert_eq!(report.expect("install").turned_off, ["toonhud"]);
    // Its files don't change under a running game either, unless it is off.
    let repair = || player.install_when(m, &archive, InstallMode::Repair, || Some(true));
    assert!(matches!(repair().await, Err(AppError::GameRunning)));
    std::fs::rename(
        player.tf("custom/titan-test-hud"),
        player.tf("custom_disabled/titan-test-hud"),
    )
    .expect("rename");
    assert!(repair().await.is_ok());
    assert!(!player.tf("custom/titan-test-hud").exists());
    assert!(!player.tf("titan_staging/hud-swap.json").exists());
}

fn release_json(digest: &str, url: &str) -> release::Release {
    serde_json::from_value(serde_json::json!({
        "tag_name": "v1.0.9",
        "published_at": "2026-12-20T00:00:00Z",
        "assets": [
            { "name": "notes.txt", "size": 1, "digest": null, "browser_download_url": "x" },
            { "name": "mysthud.zip", "size": 10, "digest": digest, "browser_download_url": url },
        ],
    }))
    .expect("release")
}

#[tokio::test]
async fn mysthud_follows_its_releases() {
    let url = "https://github.com/titantf/mysthud/releases/download/v1.0.9/mysthud.zip";
    let digest = format!("sha256:{}", "a".repeat(64));
    assert!(release::offer(release_json("sha1:aa", url)).is_none());
    assert!(release::offer(release_json(&digest, "https://example.com/mysthud.zip")).is_none());
    let offer = release::offer(release_json(&digest, url)).expect("offer");
    assert_eq!((offer.version.as_str(), offer.size), ("1.0.9", 10));

    let player = Player::new();
    let m = find("mysthud").expect("mysthud");
    let local = |version: &str, hash: &str| LocalPack {
        key: m.key.to_owned(),
        name: m.name.to_owned(),
        version: version.to_owned(),
        tree_hash: hash.to_owned(),
        installed_at: 0,
        files: Vec::new(),
    };
    let status = |views: Vec<PackView>| {
        let view = views.into_iter().find(|v| v.key == "mysthud").expect("listed");
        (view.status, view.remote.map(|r| (r.version, r.file_count)))
    };
    let none = HashSet::new();

    // GitHub says nothing: the known version is offered, and an installed
    // newer one is left alone.
    *player.state.mod_release.lock().await = Some((Instant::now(), None));
    let new = local("1.0.8", "b");
    let fresh = status(views(&player.state, &[], &none).await);
    assert_eq!(fresh, (manifest::PackStatus::NotInstalled, Some(("1.0.7".to_owned(), 638))));
    let kept = status(views(&player.state, &[(new.clone(), false)], &none).await);
    assert_eq!(kept, (manifest::PackStatus::Installed, Some(("1.0.8".to_owned(), 0))));
    assert_eq!(wanted(&player.state, m, Some(&new), InstallMode::Install).await.expect("ok"), None);
    assert!(wanted(&player.state, m, Some(&new), InstallMode::Repair).await.is_err());

    *player.state.mod_release.lock().await = Some((Instant::now(), Some(offer.clone())));
    let old = status(views(&player.state, &[(new.clone(), false)], &none).await);
    assert_eq!(old, (manifest::PackStatus::Outdated, Some(("1.0.9".to_owned(), 0))));
    assert_eq!(wanted(&player.state, m, Some(&new), InstallMode::Install).await.expect("ok"), Some(offer));
}

#[test]
fn a_zips_file_list_is_read_from_its_end() {
    let archive = zip(&[("b/c.res", b"1234"), ("a.txt", b"1"), ("sound/sound.cache", b"x")]);
    let size = archive.len() as u64;
    let want = [("a.txt", 1), ("b/c.res", 4)].map(|(path, size)| PackFile {
        path: path.to_owned(),
        size,
    });
    assert_eq!(release::zip_files(&archive, size).expect("all"), want);
    assert_eq!(release::zip_files(&archive[40..], size).expect("tail"), want);
    let cut = &archive[archive.len() - 30..];
    assert_eq!(release::zip_files(cut, size), None, "the list doesn't fit");
    assert_eq!(release::zip_files(b"not a zip", 9), None);
}

/// Downloads from GameBanana, Google Drive, GitHub and titan.tf.
#[tokio::test]
#[ignore = "uses the network"]
async fn real_mods_install_from_their_sources() {
    let player = Player::new();
    for m in MODS.iter().filter(|m| !matches!(m.contents, Contents::Built)) {
        let before = files(&player.state, m).await.expect(m.key);
        let report = install(
            player.app.handle(),
            &player.state,
            m,
            InstallMode::Install,
            &CancellationToken::new(),
        )
        .await
        .expect(m.key);
        assert_eq!(report.downloaded_bytes, m.size, "{}", m.key);
        let custom = player.tf("custom").join(pack_dir_name(m.key));
        let local = read_local(&custom).await.expect(m.key);
        let after: Vec<PackFile> = local.files.into_iter().map(PackFile::from).collect();
        assert_eq!(before, after, "{}", m.key);
        for file in &after {
            let size = std::fs::metadata(custom.join(&file.path)).expect("file").len();
            assert_eq!(size, file.size, "{}", file.path);
        }
        println!("{}: {} files, turned off {:?}", m.key, after.len(), report.turned_off);
    }
}

/// A download that is there already takes no new room (titan#5418).
#[tokio::test]
async fn what_a_stopped_or_finished_download_left_counts_as_here() {
    let dir = tempfile::tempdir().expect("tempdir");
    for (archive, part) in [("5.archive", "5.part"), ("archive", "archive.part")] {
        let archive = dir.path().join(archive);
        assert_eq!(bytes_here(&archive, 10).await, 0, "nothing yet");
        std::fs::write(dir.path().join(part), [0u8; 4]).expect("part");
        assert_eq!(bytes_here(&archive, 10).await, 4, "stopped halfway");
        assert_eq!(bytes_here(&archive, 3).await, 0, "too long, it starts over");
        std::fs::write(&archive, [0u8; 10]).expect("archive");
        assert_eq!(bytes_here(&archive, 10).await, 10, "finished");
        assert_eq!(bytes_here(&archive, 12).await, 4, "another version's file");
    }
}
