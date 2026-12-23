//! Packs that share files: whole installs against a local server and a TF2
//! folder on disk.

use super::super::manifest::InstallMode;
use super::super::moved::tests::{Player, Published, Site};
use super::*;

const FROSTY: (&str, &str) = ("maps/ctf_frosty_rc1.bsp", "frosty");
const TURBINE: (&str, &str) = ("maps/ctf_turbine_b1.bsp", "turbine");
const ARCTIC: (&str, &str) = ("maps/koth_arctic_b3.bsp", "arctic");
const WINTER: Published<'static> = ("maps-winter", "1", &[FROSTY, ARCTIC]);
const CTF: Published<'static> = ("maps-ctf", "1", &[FROSTY, TURBINE]);

fn closed() -> Option<bool> {
    Some(false)
}

fn open() -> Option<bool> {
    Some(true)
}

fn at(player: &Player, path: &str) -> PathBuf {
    player.dir.path().join("tf").join(path)
}

fn read(player: &Player, path: &str) -> String {
    std::fs::read_to_string(at(player, path)).expect("installed")
}

fn is_joined(player: &Player) -> bool {
    same_file::is_same_file(
        at(player, "custom/titan-maps-winter/maps/ctf_frosty_rc1.bsp"),
        at(player, "custom/titan-maps-ctf/maps/ctf_frosty_rc1.bsp"),
    )
    .expect("both installed")
}

async fn both(site: &Site) -> Player {
    let player = Player::new(site);
    site.publish_as(&[WINTER, CTF], "tf");
    player.install("maps-winter").await.expect("winter maps");
    player.install("maps-ctf").await.expect("capture the flag maps");
    player
}

/// What launchers before 0.2.27 left behind: the same file, stored twice.
fn split_again(player: &Player) {
    let path = at(player, "custom/titan-maps-ctf/maps/ctf_frosty_rc1.bsp");
    std::fs::remove_file(&path).expect("unlink");
    std::fs::write(&path, FROSTY.1).expect("a copy");
    assert!(!is_joined(player));
}

#[tokio::test]
async fn a_file_in_two_packs_is_downloaded_and_stored_once() {
    let site = Site::start().await;
    let player = Player::new(&site);
    site.publish_as(&[WINTER, CTF], "tf");
    player.install("maps-winter").await.expect("winter maps");
    let before = site.downloads();
    let report = player.install("maps-ctf").await.expect("capture the flag maps");
    assert_eq!(site.downloads() - before, 1, "only the map the player doesn't have");
    assert_eq!((report.downloaded_files, report.reused_files), (1, 1));
    assert_eq!(read(&player, "custom/titan-maps-ctf/maps/ctf_frosty_rc1.bsp"), "frosty");
    assert!(is_joined(&player));
    assert!(player.install("maps-ctf").await.expect("check").up_to_date);
}

#[tokio::test]
async fn a_shared_file_that_was_changed_is_downloaded() {
    let site = Site::start().await;
    let player = Player::new(&site);
    site.publish_as(&[WINTER, CTF], "tf");
    player.install("maps-winter").await.expect("winter maps");
    let changed = "custom/titan-maps-winter/maps/ctf_frosty_rc1.bsp";
    std::fs::write(at(&player, changed), "broken").expect("change");
    let report = player.install("maps-ctf").await.expect("capture the flag maps");
    assert_eq!((report.downloaded_files, report.reused_files), (2, 0));
    assert_eq!(read(&player, "custom/titan-maps-ctf/maps/ctf_frosty_rc1.bsp"), "frosty");
    assert_eq!(read(&player, changed), "broken", "the other pack is left alone");
}

#[tokio::test]
async fn a_clean_copy_downloads_every_file() {
    let site = Site::start().await;
    let player = both(&site).await;
    let app = tauri::test::mock_app();
    let report = super::super::install_pack(app.handle(), &player.state, "maps-ctf", InstallMode::Fresh)
        .await
        .expect("fresh");
    assert_eq!((report.downloaded_files, report.reused_files), (2, 0));
}

#[tokio::test]
async fn removing_or_updating_one_pack_leaves_the_other() {
    let site = Site::start().await;
    let player = both(&site).await;
    site.publish_as(&[("maps-winter", "2", &[ARCTIC, ("maps/ctf_frosty_rc1.bsp", "frosty 2")]), CTF], "tf");
    player.install("maps-winter").await.expect("update");
    assert_eq!(read(&player, "custom/titan-maps-winter/maps/ctf_frosty_rc1.bsp"), "frosty 2");
    assert_eq!(read(&player, "custom/titan-maps-ctf/maps/ctf_frosty_rc1.bsp"), "frosty");

    site.publish_as(&[WINTER, CTF], "tf");
    player.install("maps-winter").await.expect("back");
    assert!(is_joined(&player));
    std::fs::remove_dir_all(at(&player, "custom/titan-maps-winter")).expect("remove");
    assert_eq!(read(&player, "custom/titan-maps-ctf/maps/ctf_frosty_rc1.bsp"), "frosty");
}

#[tokio::test]
async fn copies_from_before_are_joined_without_a_download() {
    let site = Site::start().await;
    let player = both(&site).await;
    split_again(&player);
    let before = site.downloads();
    assert_eq!(join_copies(&player.state, closed).await.expect("join"), (1, 6));
    assert!(is_joined(&player));
    assert_eq!(read(&player, "custom/titan-maps-ctf/maps/ctf_frosty_rc1.bsp"), "frosty");
    assert_eq!(site.downloads(), before);
    assert!(!player.has("titan_staging/packs/.join-link"));
    assert_eq!(join_copies(&player.state, closed).await.expect("again"), (0, 0));
}

#[tokio::test]
async fn copies_in_use_or_changed_stay() {
    let site = Site::start().await;
    let player = both(&site).await;
    split_again(&player);
    assert_eq!(join_copies(&player.state, open).await.expect("TF2 runs"), (0, 0));
    {
        let _busy = player.state.begin_job(&job_key("maps-ctf")).expect("job");
        assert_eq!(join_copies(&player.state, closed).await.expect("busy"), (0, 0));
    }
    std::fs::write(at(&player, "custom/titan-maps-ctf/maps/ctf_frosty_rc1.bsp"), "FROSTY").expect("change");
    assert_eq!(join_copies(&player.state, closed).await.expect("changed"), (0, 0));
    assert_eq!(read(&player, "custom/titan-maps-ctf/maps/ctf_frosty_rc1.bsp"), "FROSTY");
    assert!(!is_joined(&player));
}
