//! Pictures packs against a local server: installed in place next to the
//! player's own pictures, which updates and uninstalls never touch.

use std::path::Path;

use super::super::moved::tests::{Published, Site};
use super::super::{install_pack, list_content_packs_in};
use super::*;
use crate::settings::Settings;

const OLD: (&str, &str) = ("2014/2014-03-01 old.jpg", "old");
const KEPT: (&str, &str) = ("2019/2019-05-01 kept.jpg", "kept");
const NEW: (&str, &str) = ("Undated/new.png", "new");
const MINE: &str = "2019/my own.jpg";

struct Player {
    dir: tempfile::TempDir,
    state: AppState,
    app: tauri::App<tauri::test::MockRuntime>,
}

impl Player {
    /// No TF2 at all: Pictures packs don't need it.
    fn new(site: &Site) -> Self {
        let dir = tempfile::tempdir().expect("tempdir");
        let mut settings = Settings { site_url: site.url.clone(), ..Settings::default() };
        settings.picture_packs.insert("weare-titan".to_owned(), dir.path().join("We Are Titan"));
        let state = AppState::new(settings, dir.path().join("settings.json")).expect("state");
        Self { dir, state, app: tauri::test::mock_app() }
    }

    fn folder(&self) -> std::path::PathBuf {
        self.dir.path().join("We Are Titan")
    }

    fn has(&self, path: &str) -> bool {
        self.folder().join(path).is_file()
    }

    async fn install(&self, mode: InstallMode) -> AppResult<InstallReport> {
        install_pack(self.app.handle(), &self.state, "weare-titan", mode).await
    }
}

fn publish(site: &Site, version: &str, files: &[(&str, &str)]) {
    let packs: [Published<'_>; 1] = [("weare-titan", version, files)];
    site.publish_as(&packs, "pictures");
}

fn write(path: &Path, contents: &str) {
    std::fs::create_dir_all(path.parent().expect("parent")).expect("mkdir");
    std::fs::write(path, contents).expect("write");
}

#[test]
fn folder_names_are_safe() {
    assert_eq!(folder_name("We Are Titan"), "We Are Titan");
    assert_eq!(folder_name("  a/b:c  "), "a b c");
    assert_eq!(folder_name("../.."), FALLBACK_NAME);
    assert_eq!(folder_name("CON"), FALLBACK_NAME);
}

#[tokio::test]
async fn installs_in_place_and_keeps_the_players_pictures() {
    let site = Site::start().await;
    let player = Player::new(&site);
    write(&player.folder().join(MINE), "mine");
    publish(&site, "1", &[OLD, KEPT]);

    let report = player.install(InstallMode::Install).await.expect("install");
    assert_eq!(report.downloaded_files, 2);
    assert!(player.has(OLD.0) && player.has(KEPT.0) && player.has(MINE));
    assert!(!player.folder().join(STAGING).exists(), "the download folder is gone");
    assert!(!player.dir.path().join("tf").exists(), "nothing goes near TF2");
    assert!(player.install(InstallMode::Install).await.expect("again").up_to_date);

    // An update drops one picture and adds one: only the new one downloads.
    publish(&site, "2", &[KEPT, NEW]);
    let before = site.downloads();
    let report = player.install(InstallMode::Install).await.expect("update");
    assert_eq!(site.downloads() - before, 1);
    assert_eq!(report.removed_files, 1);
    assert!(!player.has(OLD.0) && player.has(KEPT.0) && player.has(NEW.0));
    assert!(player.has(MINE), "the player's own picture stays");
}

#[tokio::test]
async fn edited_pictures_are_not_removed() {
    let site = Site::start().await;
    let player = Player::new(&site);
    publish(&site, "1", &[OLD, KEPT]);
    player.install(InstallMode::Install).await.expect("install");
    write(&player.folder().join(OLD.0), "edited by the player");

    publish(&site, "2", &[KEPT]);
    assert_eq!(player.install(InstallMode::Install).await.expect("update").removed_files, 0);
    assert!(player.has(OLD.0));
}

#[tokio::test]
async fn an_update_keeps_edited_pictures_until_a_repair() {
    let site = Site::start().await;
    let player = Player::new(&site);
    publish(&site, "1", &[OLD, KEPT]);
    player.install(InstallMode::Install).await.expect("install");
    let mine = player.folder().join(KEPT.0);
    write(&mine, "edited by the player");

    publish(&site, "2", &[OLD, (KEPT.0, "a better scan"), NEW]);
    let report = player.install(InstallMode::Install).await.expect("update");
    assert_eq!(report.downloaded_files, 1);
    assert_eq!(std::fs::read_to_string(&mine).expect("read"), "edited by the player");
    assert!(player.has(NEW.0));
    assert!(player.install(InstallMode::Install).await.expect("again").up_to_date);

    player.install(InstallMode::Repair).await.expect("repair");
    assert_eq!(std::fs::read_to_string(&mine).expect("read"), "a better scan");
}

#[tokio::test]
async fn an_install_after_an_uninstall_keeps_edited_pictures() {
    let site = Site::start().await;
    let player = Player::new(&site);
    publish(&site, "1", &[OLD, KEPT]);
    player.install(InstallMode::Install).await.expect("install");
    let mine = player.folder().join(KEPT.0);
    write(&mine, "edited by the player");
    uninstall(&player.state, "weare-titan").await.expect("uninstall");
    assert!(mine.is_file() && !player.has(OLD.0));

    player.state.settings.write().await.picture_packs.insert("weare-titan".to_owned(), player.folder());
    let report = player.install(InstallMode::Install).await.expect("install again");
    assert_eq!(report.downloaded_files, 1);
    assert!(player.has(OLD.0));
    assert_eq!(std::fs::read_to_string(&mine).expect("read"), "edited by the player");

    player.install(InstallMode::Repair).await.expect("repair");
    assert_eq!(std::fs::read_to_string(&mine).expect("read"), KEPT.1);
}

#[tokio::test]
async fn a_picture_from_a_stopped_update_still_gets_the_next_one() {
    let site = Site::start().await;
    let player = Player::new(&site);
    publish(&site, "1", &[OLD, KEPT]);
    player.install(InstallMode::Install).await.expect("install");

    // A folder sits where the new picture goes, so the update stops halfway.
    let blocked = player.folder().join(NEW.0);
    write(&blocked.join("in the way.txt"), "x");
    publish(&site, "2", &[OLD, (KEPT.0, "a better scan"), NEW]);
    player.install(InstallMode::Install).await.expect_err("stopped");
    let kept = player.folder().join(KEPT.0);
    assert_eq!(std::fs::read_to_string(&kept).expect("read"), "a better scan");

    std::fs::remove_dir_all(&blocked).expect("clear the way");
    publish(&site, "3", &[OLD, (KEPT.0, "the best scan so far"), NEW]);
    player.install(InstallMode::Install).await.expect("update");
    assert_eq!(std::fs::read_to_string(&kept).expect("read"), "the best scan so far");
    assert!(player.has(NEW.0));
}

#[tokio::test]
async fn repair_fetches_only_what_is_missing_or_broken() {
    let site = Site::start().await;
    let player = Player::new(&site);
    publish(&site, "1", &[OLD, KEPT, NEW]);
    player.install(InstallMode::Install).await.expect("install");
    std::fs::remove_file(player.folder().join(OLD.0)).expect("delete");
    write(&player.folder().join(KEPT.0), "xxxx");

    let before = site.downloads();
    let report = player.install(InstallMode::Repair).await.expect("repair");
    assert_eq!(site.downloads() - before, 2);
    assert_eq!(report.reused_files, 1);
    assert_eq!(std::fs::read_to_string(player.folder().join(KEPT.0)).expect("read"), "kept");
}

#[tokio::test]
async fn without_titan_tf_an_update_says_so_and_a_repair_works() {
    let site = Site::start().await;
    let player = Player::new(&site);
    publish(&site, "1", &[OLD, KEPT]);
    player.install(InstallMode::Install).await.expect("install");
    publish(&site, "2", &[KEPT, NEW]);
    site.lose("/api/", usize::MAX);
    let error = player.install(InstallMode::Install).await.expect_err("titan.tf is away");
    assert!(error.is_unreachable(), "{error}");
    assert!(player.has(OLD.0) && player.has(KEPT.0) && !player.has(NEW.0));

    std::fs::remove_file(player.folder().join(OLD.0)).expect("delete");
    player.install(InstallMode::Repair).await.expect("repair");
    assert!(player.has(OLD.0), "from the saved list");

    site.lose("", 0);
    player.install(InstallMode::Install).await.expect("update");
    assert!(!player.has(OLD.0) && player.has(NEW.0));
}

#[tokio::test]
async fn uninstall_leaves_the_players_pictures() {
    let site = Site::start().await;
    let player = Player::new(&site);
    write(&player.folder().join(MINE), "mine");
    publish(&site, "1", &[OLD, KEPT, NEW]);
    player.install(InstallMode::Install).await.expect("install");
    assert!(is_recorded(&player.state, "weare-titan").await);

    uninstall(&player.state, "weare-titan").await.expect("uninstall");
    assert!(player.has(MINE));
    assert!(!player.has(OLD.0) && !player.has(NEW.0));
    assert!(!player.folder().join("Undated").exists(), "emptied folders go");
    assert!(!player.folder().join(STATE_FILE).exists());
    assert!(!is_recorded(&player.state, "weare-titan").await);
    assert!(Settings::load(&player.dir.path().join("settings.json")).await.picture_packs.is_empty());

    // With nothing of the player's in it, the folder goes too.
    let other = Player::new(&site);
    other.install(InstallMode::Install).await.expect("install");
    uninstall(&other.state, "weare-titan").await.expect("uninstall");
    assert!(!other.folder().exists());
}

#[tokio::test]
async fn a_stopped_download_does_not_stay_forever() {
    let site = Site::start().await;
    let player = Player::new(&site);
    let part = player.folder().join(STAGING).join("2014/a.jpg.part");
    write(&part, "half");
    drop_unfinished(&player.state, |_| false).await;
    assert!(part.is_file(), "the next try goes on with it");
    drop_unfinished(&player.state, |_| true).await;
    assert!(!player.folder().exists(), "nothing was installed");
    assert!(!is_recorded(&player.state, "weare-titan").await);

    // A stopped update: the pack itself stays.
    let player = Player::new(&site);
    publish(&site, "1", &[OLD]);
    player.install(InstallMode::Install).await.expect("install");
    write(&player.folder().join(STAGING).join("2014/a.jpg.part"), "half");
    drop_unfinished(&player.state, |_| true).await;
    assert!(player.has(OLD.0) && !player.folder().join(STAGING).exists());
    assert!(is_recorded(&player.state, "weare-titan").await);
}

#[tokio::test]
async fn a_folder_that_is_gone_is_not_used_again() {
    let site = Site::start().await;
    let player = Player::new(&site);
    let folder = || folder_for(&player.state, "weare-titan", "We Are Titan");
    assert_eq!(folder().await.expect("folder"), player.folder(), "it can be made again");
    let gone = player.dir.path().join("other PC/Pictures/We Are Titan");
    remember(&player.state, "weare-titan", Some(&gone)).await.expect("remember");
    let now = pictures_root().expect("Pictures").join("We Are Titan");
    assert_eq!(folder().await.expect("folder"), now);
}

#[tokio::test]
async fn listed_without_tf2() {
    let site = Site::start().await;
    let player = Player::new(&site);
    // Not the TF2 of the computer the test runs on.
    player.state.settings.write().await.tf2_path = Some(player.dir.path().join("no-tf2"));
    publish(&site, "1", &[OLD]);
    let overview = list_content_packs_in(&player.state).await.expect("list");
    let pack = overview.packs.iter().find(|p| p.key == "weare-titan").expect("listed");
    assert_eq!(pack.target, PackTarget::Pictures);
    assert_eq!(pack.status, PackStatus::NotInstalled);
    assert_eq!(pack.folder.as_deref(), Some(display(&player.folder()).as_str()));
    assert!(!overview.tf2_found);
    assert!(overview.offline_reason.is_none());

    // titan.tf answers with an error: the pack stays on the list.
    site.withhold_list();
    let kept = list_content_packs_in(&player.state).await.expect("kept");
    assert!(kept.offline_reason.is_some());
    assert!(kept.packs.iter().any(|p| p.key == "weare-titan" && p.remote.is_some()));
}
