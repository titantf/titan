//! Installs against a made up TF2 folder; the archive lies where a finished
//! download would be, so nothing is downloaded.

use md5::{Digest, Md5};
use tokio_util::sync::CancellationToken;

use super::choices::{Choice, Choices};
use super::install::{self, Outcome, Request};
use super::parse::{ModFile, ModPage};
use super::record::{self, key_of};
use crate::content::mods::tests::{zip, Player};
use crate::content::InstallReport;
use crate::custom::overview_blocking;
use crate::error::AppResult;

const ID: u64 = 5;

fn page(files: Vec<ModFile>) -> ModPage {
    ModPage {
        id: ID,
        name: "The Mod".into(),
        author: "Somebody".into(),
        pictures: vec!["https://images.gamebanana.com/img/a.jpg".into()],
        category: "Skins".into(),
        added: 1,
        updated: 1,
        downloads: 1,
        likes: 1,
        views: 1,
        version: "1.0".into(),
        licence: String::new(),
        licence_name: "CC BY 4.0".into(),
        description: String::new(),
        url: String::new(),
        files,
    }
}

fn file(id: u64, archive: &[u8]) -> ModFile {
    ModFile {
        id,
        name: format!("mod-{id}.zip"),
        size: archive.len() as u64,
        added: i64::try_from(id).expect("id"),
        downloads: 0,
        md5: hex::encode(Md5::digest(archive)),
        clean: true,
    }
}

fn closed() -> Option<bool> {
    Some(false)
}

fn playing() -> Option<bool> {
    Some(true)
}

impl Player {
    fn stage(&self, id: u64, archive: &[u8]) {
        let staging = self.tf("titan_staging/packs").join(key_of(ID));
        std::fs::create_dir_all(&staging).expect("mkdir");
        std::fs::write(staging.join(format!("{id}.archive")), archive).expect("archive");
    }

    async fn get(&self, page: &ModPage, request: Request) -> AppResult<Outcome> {
        let cancel = CancellationToken::new();
        install::install(self.app.handle(), &self.state, page, request, closed, &cancel).await
    }

    /// Installs file `id`, which holds `archive`.
    async fn mod_file(&self, id: u64, archive: &[u8], choice: Option<Choice>) -> AppResult<Outcome> {
        self.stage(id, archive);
        let request = Request { file_id: id, choice, ask: false };
        self.get(&page(vec![file(id, archive)]), request).await
    }

    fn staged(&self) -> bool {
        self.tf("titan_staging/packs").join(key_of(ID)).exists()
    }
}

fn installed(outcome: AppResult<Outcome>) -> InstallReport {
    match outcome.expect("install") {
        Outcome::Installed(report) => report,
        Outcome::Choose(choices) => panic!("asked: {choices:?}"),
    }
}

fn asked(outcome: AppResult<Outcome>) -> Choices {
    match outcome.expect("install") {
        Outcome::Choose(choices) => choices,
        Outcome::Installed(report) => panic!("installed: {report:?}"),
    }
}

fn pick(parts: &[&str], configs: bool) -> Option<Choice> {
    Some(Choice {
        parts: parts.iter().map(|id| (*id).to_owned()).collect(),
        configs,
    })
}

#[tokio::test]
async fn a_simple_mod_goes_into_its_own_folder() {
    let player = Player::new();
    let archive = zip(&[("Mod/materials/a.vtf", b"a"), ("Mod/setup.exe", b"MZ"), ("readme.txt", b"hi")]);
    let report = installed(player.mod_file(1, &archive, None).await);
    assert_eq!((report.key.as_str(), report.version.as_str()), ("gamebanana-5", "1.0"));
    assert_eq!(player.read("custom/gamebanana-5/materials/a.vtf").as_deref(), Some("a"));
    assert!(!player.staged());

    let folder = player.tf("custom/gamebanana-5");
    let record = record::read(&folder).expect("record");
    assert_eq!((record.file_id, record.files.len(), record.newest), (1, 1, 1));
    let tf2 = player.state.tf2().await.expect("tf2");
    let entry = overview_blocking(&tf2).entries.remove(0);
    let source = entry.source.expect("source");
    assert_eq!((source.name.as_str(), source.licence.as_str()), ("The Mod", "CC BY 4.0"));
    assert_eq!(entry.origin, crate::custom::files::Origin::Gamebanana("The Mod".into()));
}

#[tokio::test]
async fn nothing_is_installed_while_tf2_runs_or_before_the_checks_passed() {
    let player = Player::new();
    let archive = zip(&[("materials/a.vtf", b"a")]);
    player.stage(1, &archive);
    let cancel = CancellationToken::new();
    let request = || Request { file_id: 1, ..Request::default() };
    let clean = page(vec![file(1, &archive)]);
    let app = player.app.handle();
    let running = install::install(app, &player.state, &clean, request(), playing, &cancel).await;
    assert_eq!(running.expect_err("running").code(), "GAME_RUNNING");

    let mut unchecked = clean.clone();
    unchecked.files[0].clean = false;
    assert_eq!(player.get(&unchecked, request()).await.expect_err("scan").code(), "MOD_NOT_CLEAN");
    let mut huge = clean.clone();
    huge.files[0].size = 3 << 30;
    assert_eq!(player.get(&huge, request()).await.expect_err("size").code(), "MOD_TOO_LARGE");
    let other = Request { file_id: 2, ..Request::default() };
    assert_eq!(player.get(&clean, other).await.expect_err("file").code(), "NOT_FOUND");
    assert!(!player.tf("custom/gamebanana-5").exists());
}

#[tokio::test]
async fn several_looks_and_settings_files_are_asked_about() {
    let player = Player::new();
    let archive = zip(&[
        ("Blue/materials/a.vtf", b"blue"),
        ("Red/materials/a.vtf", b"red"),
        ("Red/cfg/autoexec.cfg", b"bind x"),
    ]);
    let choices = asked(player.mod_file(1, &archive, None).await);
    let names: Vec<&str> = choices.parts.iter().map(|p| p.name.as_str()).collect();
    assert_eq!((names, choices.parts[1].configs), (vec!["Blue", "Red"], 1));
    assert!(choices.picked.is_empty() && !player.tf("custom/gamebanana-5").exists());
    assert!(player.staged(), "kept until the player picked");

    installed(player.mod_file(1, &archive, pick(&["Red"], false)).await);
    assert_eq!(player.read("custom/gamebanana-5/materials/a.vtf").as_deref(), Some("red"));
    assert!(!player.tf("custom/gamebanana-5/cfg").exists());

    // Asked again, what is installed is ticked; with a yes the settings come.
    player.stage(1, &archive);
    let again = Request { file_id: 1, choice: None, ask: true };
    let choices = asked(player.get(&page(vec![file(1, &archive)]), again).await);
    assert_eq!((choices.picked, choices.configs), (vec!["Red".to_owned()], false));
    installed(player.mod_file(1, &archive, pick(&["Red"], true)).await);
    assert_eq!(player.read("custom/gamebanana-5/cfg/autoexec.cfg").as_deref(), Some("bind x"));
}

#[tokio::test]
async fn a_file_with_only_settings_files_asks_after_another_file() {
    let player = Player::new();
    installed(player.mod_file(1, &zip(&[("materials/a.vtf", b"a")]), None).await);
    let archive = zip(&[("cfg/a.cfg", b"bind x")]);
    let choices = asked(player.mod_file(2, &archive, None).await);
    assert_eq!(choices.parts[0].configs, 1);
    installed(player.mod_file(2, &archive, pick(&[choices.parts[0].id.as_str()], true)).await);
    assert_eq!(player.read("custom/gamebanana-5/cfg/a.cfg").as_deref(), Some("bind x"));
}

#[tokio::test]
async fn an_update_takes_the_same_part_and_keeps_the_players_edits() {
    let player = Player::new();
    let look = |blue: &'static [u8], red: &'static [u8]| {
        zip(&[("Blue/materials/a.vmt", blue), ("Red/materials/a.vmt", red), ("Red/materials/b.vmt", b"b")])
    };
    installed(player.mod_file(1, &look(b"blue", b"red"), pick(&["Red"], false)).await);
    player.write("custom/gamebanana-5/materials/b.vmt", "my b");
    player.write("custom/gamebanana-5/materials/mine.vmt", "mine");

    let report = installed(player.mod_file(2, &look(b"blue 2", b"red 2"), None).await);
    assert_eq!(report.saved_edits, 0);
    let read = |path: &str| player.read(&format!("custom/gamebanana-5/{path}"));
    assert_eq!(read("materials/a.vmt").as_deref(), Some("red 2"));
    assert_eq!(read("materials/b.vmt").as_deref(), Some("my b"));
    assert_eq!(read("materials/mine.vmt").as_deref(), Some("mine"));
    assert_eq!(record::read(&player.tf("custom/gamebanana-5")).expect("record").file_id, 2);

    // Turned off, it is updated where it is.
    std::fs::create_dir_all(player.tf("custom_disabled")).expect("mkdir");
    std::fs::rename(player.tf("custom/gamebanana-5"), player.tf("custom_disabled/gamebanana-5")).expect("move");
    player.write("custom_disabled/gamebanana-5/materials/a.vmt", "my a");
    let report = installed(player.mod_file(3, &look(b"blue 3", b"red 3"), None).await);
    assert_eq!(report.saved_edits, 1);
    assert!(!player.tf("custom/gamebanana-5").exists());
    assert_eq!(player.read("custom_disabled/gamebanana-5/materials/a.vmt").as_deref(), Some("red 3"));
}

#[tokio::test]
async fn files_of_another_mod_are_asked_about() {
    let player = Player::new();
    player.write("custom/other/materials/a.vtf", "x");
    let archive = zip(&[("materials/A.vtf", b"a"), ("materials/b.vtf", b"b")]);
    let choices = asked(player.mod_file(1, &archive, None).await);
    let clash = &choices.parts[0].conflicts[0];
    assert_eq!((clash.name.as_str(), clash.files), ("other", 1));
    assert_eq!(choices.picked, [String::new()]);
    installed(player.mod_file(1, &archive, pick(&[""], false)).await);
    assert!(player.tf("custom/other/materials/a.vtf").exists(), "the other mod stays");
}

#[tokio::test]
async fn one_hud_is_in_use_and_the_other_is_parked() {
    let player = Player::new();
    player.write("custom/toonhud/resource/clientscheme.res", "x");
    let archive = zip(&[("hud/resource/clientscheme.res", b"new"), ("hud/info.vdf", b"i")]);
    let choices = asked(player.mod_file(1, &archive, None).await);
    assert_eq!(choices.parts[0].turns_off[0].name, "toonhud");
    let report = installed(player.mod_file(1, &archive, pick(&["hud"], false)).await);
    assert_eq!(report.turned_off, ["toonhud"]);
    assert!(player.tf("custom_disabled/toonhud/resource/clientscheme.res").exists());

    // The player went back to the other one: turning this on parks it again.
    for (from, to) in [
        ("custom/gamebanana-5", "custom_disabled/gamebanana-5"),
        ("custom_disabled/toonhud", "custom/toonhud"),
    ] {
        std::fs::rename(player.tf(from), player.tf(to)).expect("move");
    }
    assert_eq!(install::turning_on(&player.state, ID).await.expect("clashes"), ["toonhud"]);
}

#[tokio::test]
async fn a_refused_archive_leaves_nothing_behind() {
    let player = Player::new();
    for (archive, code) in [
        (zip(&[("../../evil.cfg", b"x"), ("materials/a.vtf", b"a")]), "UNSAFE_PATH"),
        (zip(&[("plugin.smx", b"x")]), "MOD_UNUSABLE"),
        (b"PK not really".to_vec(), "MOD_DAMAGED"),
    ] {
        let error = player.mod_file(1, &archive, None).await.expect_err(code);
        assert_eq!(error.code(), code);
        assert!(!player.staged() && !player.tf("custom/gamebanana-5").exists(), "{code}");
    }
}

/// The real thing, from GameBanana.
#[tokio::test]
#[ignore = "uses the network"]
async fn mod_25900_downloads_and_installs() {
    let player = Player::new();
    let real = ModFile {
        id: 479_947,
        name: "smiley_class_portraits.zip".into(),
        size: 54_965_743,
        added: 1,
        downloads: 0,
        md5: "6ad52c503740be19fa05fa901f00d012".into(),
        clean: true,
    };
    let page = page(vec![real]);
    let request = Request { file_id: 479_947, ..Request::default() };
    let choices = asked(player.get(&page, request.clone()).await);
    println!("{:#?}", choices.parts);
    assert_eq!(choices.parts.len(), 2);
    let choice = Some(Choice {
        parts: vec![choices.parts[1].id.clone()],
        configs: false,
    });
    let report = installed(player.get(&page, Request { choice, ..request }).await);
    assert_eq!(report.downloaded_files, 0, "the download was kept for the answer");
    assert!(player.tf("custom/gamebanana-5/materials").is_dir());
}

/// The PC went out between the two renames of an update.
#[tokio::test]
async fn a_mod_set_aside_comes_back() {
    let player = Player::new();
    let archive = zip(&[("materials/a.vtf", b"a")]);
    installed(player.mod_file(1, &archive, None).await);
    let (folder, old) = (player.tf("custom/gamebanana-5"), player.tf("titan_staging/packs/gamebanana-5.old"));
    std::fs::create_dir_all(old.parent().expect("parent")).expect("mkdir");
    std::fs::rename(&folder, &old).expect("aside");
    install::put_back(&player.state).await;
    assert_eq!(player.read("custom/gamebanana-5/materials/a.vtf").as_deref(), Some("a"));
    assert!(record::read(&folder).is_some() && !old.exists());

    // An old copy next to the mod goes: later it would bring back a mod that
    // the player removed.
    player.write("titan_staging/packs/gamebanana-5.old/materials/a.vtf", "old");
    install::put_back(&player.state).await;
    assert_eq!(player.read("custom/gamebanana-5/materials/a.vtf").as_deref(), Some("a"));
    assert!(!old.exists());
}

/// The same with a mod that is turned off (#3781).
#[tokio::test]
async fn a_mod_that_is_turned_off_comes_back_turned_off() {
    let player = Player::new();
    let archive = zip(&[("materials/a.vtf", b"a")]);
    installed(player.mod_file(1, &archive, None).await);
    let tf2 = player.state.tf2().await.expect("tf2");
    let paths = install::paths(&tf2, "gamebanana-5");
    let old = paths.aside(&paths.disabled);
    assert!(old.starts_with(tf2.disabled_dir()), "TF2 doesn't load it there");
    std::fs::create_dir_all(tf2.disabled_dir()).expect("mkdir");
    std::fs::rename(&paths.enabled, &old).expect("aside");
    install::put_back(&player.state).await;
    assert_eq!(player.read("custom_disabled/gamebanana-5/materials/a.vtf").as_deref(), Some("a"));
    assert!(record::read(&paths.disabled).is_some() && !paths.enabled.exists());
    assert!(!old.exists() && !paths.old.exists());
}

#[tokio::test]
async fn a_sound_set_aside_comes_back_under_its_own_name() {
    let player = Player::new();
    player.write("titan_staging/packs/0-titan-hitsound.old/sound/ui/hitsound.wav", "ding");
    install::put_back(&player.state).await;
    assert_eq!(player.read("custom/0-titan-hitsound/sound/ui/hitsound.wav").as_deref(), Some("ding"));
    assert!(!player.tf("custom/titan-0-titan-hitsound").exists());
}
