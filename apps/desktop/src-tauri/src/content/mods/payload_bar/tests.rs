//! TF2's file is made up here: Valve's own never goes into git.

use tokio_util::sync::CancellationToken;

use super::*;
use crate::content::manifest::{InstallMode, PackStatus, STATE_FILE};
use crate::content::mods::tests::Player;
use crate::content::mods::{find, install_when, views, LocalPack};
use crate::content::{read_local, InstallReport};
use crate::custom::detect::build_vpk;

/// The same shape as TF2's file: the meter's name in a comment and as a
/// value, and parts inside it with places of their own.
const STOCK: &str = r#"// "UpgradeLevelContainer" { "xpos" "9" }
"Resource/UI/HudMannVsMachineStatus.res"
{
	"WaveStatusPanel"
	{
		"xpos"	"0"
		"ypos"	"0"
	}

	"UpgradeLevelContainer"
	{
		"ControlName"	"EditablePanel"
		"fieldName"		"UpgradeLevelContainer"
		"xpos"			"0"	[$WIN32]
		"ypos"			"0" // top
		"visible"		"0"

		"UpgradeLevel1"
		{
			"xpos"	"c32"
			"ypos"	"r24"
		}
	}
}
"#;

fn moved_stock() -> String {
    STOCK
        .replace("\"xpos\"\t\t\t\"0\"", "\"xpos\"\t\t\t\"c-62\"")
        .replace("\"ypos\"\t\t\t\"0\"", "\"ypos\"\t\t\t\"-148\"")
}

enum Place {
    Preload,
    Behind,
    Chunk,
}

/// A `tf2_misc_dir.vpk` with one file, and its `tf2_misc_003.vpk`.
fn vpk(place: &Place, text: &str) -> (Vec<u8>, Vec<u8>) {
    let len = |n: usize| u32::try_from(n).expect("small").to_le_bytes();
    let (preload, archive, offset, rest) = match place {
        // The first bytes in the tree, the rest behind it.
        Place::Preload => (10, 0x7fff_u16, 0, text.len() - 10),
        Place::Behind => (0, 0x7fff, 0, text.len()),
        Place::Chunk => (0, 3, 5, text.len()),
    };
    let (first, last) = text.as_bytes().split_at(preload);
    let mut tree = b"res\0resource/ui\0HudMannVsMachineStatus\0".to_vec();
    tree.extend_from_slice(&[0; 4]);
    tree.extend_from_slice(&u16::try_from(preload).expect("small").to_le_bytes());
    tree.extend_from_slice(&archive.to_le_bytes());
    tree.extend_from_slice(&len(offset));
    tree.extend_from_slice(&len(rest));
    tree.extend_from_slice(&[0xff; 2]);
    tree.extend_from_slice(first);
    tree.extend_from_slice(&[0; 3]);

    let mut dir = 0x55aa_1234_u32.to_le_bytes().to_vec();
    dir.extend_from_slice(&2_u32.to_le_bytes());
    dir.extend_from_slice(&len(tree.len()));
    dir.extend_from_slice(&[0; 16]);
    dir.extend_from_slice(&tree);
    if matches!(place, Place::Chunk) {
        return (dir, [b"other".as_slice(), last].concat());
    }
    dir.extend_from_slice(last);
    (dir, Vec::new())
}

fn put_stock(player: &Player, place: &Place, text: &str) {
    let (dir, chunk) = vpk(place, text);
    std::fs::write(player.tf("tf2_misc_dir.vpk"), dir).expect("vpk");
    std::fs::write(player.tf("tf2_misc_003.vpk"), chunk).expect("chunk");
}

fn payload_bar() -> &'static Mod {
    find(KEY).expect("listed")
}

async fn install(player: &Player, mode: InstallMode) -> AppResult<InstallReport> {
    let cancel = CancellationToken::new();
    install_when(player.app.handle(), &player.state, payload_bar(), mode, &cancel, || Some(false)).await
}

async fn local(player: &Player, folder: &str) -> LocalPack {
    read_local(&player.tf(folder)).await.expect("installed")
}

async fn status(player: &Player, local: &LocalPack) -> (PackStatus, u64) {
    // GitHub is not asked about mysthud.
    *player.state.mod_release.lock().await = Some((std::time::Instant::now(), None));
    let locals = [(local.clone(), false)];
    let view = views(&player.state, &locals, &std::collections::HashSet::new())
        .await
        .into_iter()
        .find(|view| view.key == KEY)
        .expect("listed");
    (view.status, view.remote.expect("offered").file_count)
}

const ON: &str = "custom/titan-payload-bar";
const OFF: &str = "custom_disabled/titan-payload-bar";

#[test]
fn only_the_meter_moves() {
    let moved = with_meter_moved(STOCK).expect("known");
    assert_eq!(moved, moved_stock());
    assert_ne!(moved, STOCK);
    // Line ends, case and missing quotes are as TF2 reads them.
    let windows = STOCK.replace('\n', "\r\n");
    assert_eq!(with_meter_moved(&windows), Some(moved_stock().replace('\n', "\r\n")));
    assert_eq!(
        with_meter_moved("a { upgradelevelcontainer { XPOS 0 ypos 0 } }").as_deref(),
        Some("a { upgradelevelcontainer { XPOS c-62 ypos -148 } }")
    );
}

#[test]
fn a_file_we_do_not_know_is_not_changed() {
    for text in [
        "",
        "\"UpgradeLevelContainer",
        "a { \"fieldName\" \"UpgradeLevelContainer\" }",
        "UpgradeLevelContainer { xpos 0 }",
        "UpgradeLevelContainer { xpos 0 ypos 10 }",
        "UpgradeLevelContainer { xpos 0 ypos 0 xpos 0 }",
        "UpgradeLevelContainer { a { xpos 0 ypos 0 } }",
        "UpgradeLevelContainer { xpos 0 ypos 0 } UpgradeLevelContainer { xpos 0 ypos 0 }",
    ] {
        assert_eq!(with_meter_moved(text), None, "{text}");
    }
}

#[test]
fn tf2s_file_is_read_from_its_vpk() {
    let player = Player::new();
    let tf = player.tf("");
    assert!(stock(&tf).is_err(), "no VPK");
    for place in [Place::Preload, Place::Behind, Place::Chunk] {
        put_stock(&player, &place, STOCK);
        assert_eq!(stock(&tf).as_deref(), Ok(STOCK));
    }
    std::fs::write(player.tf("tf2_misc_003.vpk"), "cut off").expect("chunk");
    assert!(stock(&tf).is_err(), "cut off");
    put_stock(&player, &Place::Chunk, &" ".repeat(70 * 1024));
    assert!(stock(&tf).is_err(), "too large");
    let other = build_vpk(2, &[("res", "resource/ui", "hudplayerhealth")]);
    std::fs::write(player.tf("tf2_misc_dir.vpk"), other).expect("vpk");
    assert!(stock(&tf).is_err(), "not in it");
}

#[tokio::test]
async fn installs_from_tf2s_own_file_and_follows_it() {
    let player = Player::new();
    // Nothing to make it from: a plain answer, and nothing is written.
    let refused = install(&player, InstallMode::Install).await;
    assert!(matches!(refused, Err(AppError::Invalid(_))), "{refused:?}");
    assert!(!player.tf(ON).exists() && list(&player.state).await.is_err());

    put_stock(&player, &Place::Chunk, STOCK);
    let report = install(&player, InstallMode::Install).await.expect("install");
    assert!(!report.up_to_date && report.downloaded_files == 0 && report.turned_off.is_empty());
    let file = format!("{ON}/{STATUS_RES}");
    assert_eq!(player.read(&file), Some(moved_stock()));
    assert_eq!(player.read(&format!("{ON}/info.vdf")).as_deref(), Some(INFO_VDF));
    assert!(!player.tf("titan_staging/packs/payload-bar").exists());

    let installed = local(&player, ON).await;
    let files: Vec<PackFile> = installed.files.iter().cloned().map(PackFile::from).collect();
    assert_eq!(list(&player.state).await.expect("list"), files);
    assert_eq!(status(&player, &installed).await, (PackStatus::Installed, FILES));
    assert!(install(&player, InstallMode::Install).await.expect("again").up_to_date);

    // A TF2 update changes another part of the file: the pack has one too.
    let newer = STOCK.replace("WaveStatusPanel", "NewWavePanel");
    put_stock(&player, &Place::Chunk, &newer);
    assert_eq!(status(&player, &installed).await, (PackStatus::Outdated, FILES));
    install(&player, InstallMode::Install).await.expect("update");
    assert_eq!(player.read(&file), Some(moved_stock().replace("WaveStatusPanel", "NewWavePanel")));

    // One that we can't follow leaves the pack as it is.
    put_stock(&player, &Place::Chunk, "nothing");
    let installed = local(&player, ON).await;
    assert_eq!(status(&player, &installed).await, (PackStatus::Installed, FILES));
}

#[test]
fn knows_which_entries_are_another_hud() {
    let is_hud = |name: &str, paths: &[&str]| {
        let paths: Vec<String> = paths.iter().map(|path| (*path).to_owned()).collect();
        is_other_hud(name, &paths)
    };
    assert!(is_hud("toonhud", &["resource/clientscheme.res"]));
    assert!(is_hud("one-panel", &["resource/ui/hudplayerhealth.res"]));
    assert!(is_hud("new-hud.vpk", &["info.vdf"]));
    assert!(is_hud("titan-mysthud", &["scripts/hudlayout.res", STATE_FILE]));
    assert!(is_hud("titan-mvm-upgrades", &[STATUS_RES, STATE_FILE]));

    assert!(!is_hud("titan-mvm-upgrades", &["info.vdf", "resource/ui/hudupgradepanel.res", STATE_FILE]));
    assert!(!is_hud("titan-core", &["resource/ui/a.res", STATE_FILE]));
    assert!(!is_hud("hits", &["sound/ui/hitsound.wav"]));
    assert!(!is_hud("Titan-Payload-Bar", &["info.vdf", STATUS_RES, STATE_FILE]));
}

#[tokio::test]
async fn never_goes_next_to_another_hud() {
    let player = Player::new();
    put_stock(&player, &Place::Chunk, STOCK);
    player.write("custom/toonhud/resource/ui/hudplayerhealth.res", "x");
    let refused = install(&player, InstallMode::Install).await;
    assert!(matches!(refused, Err(AppError::Invalid(text)) if text.contains("toonhud")));
    assert!(!player.tf(ON).exists());
    assert_eq!(player.read("custom/toonhud/resource/ui/hudplayerhealth.res").as_deref(), Some("x"));

    // Parked, it is no longer in the way.
    std::fs::create_dir_all(player.tf("custom_disabled")).expect("mkdir");
    std::fs::rename(player.tf("custom/toonhud"), player.tf("custom_disabled/toonhud")).expect("park");
    install(&player, InstallMode::Install).await.expect("install");
    assert!(player.tf(ON).exists());
}

#[tokio::test]
async fn turns_itself_off_for_a_hud_that_came_later() {
    let player = Player::new();
    put_stock(&player, &Place::Chunk, STOCK);
    install(&player, InstallMode::Install).await.expect("install");
    let tf2 = player.state.tf2().await.expect("tf2");
    assert!(!step_aside(&player.state, || Some(false)).await, "no other HUD");
    assert!(check_turn_on(&tf2, "titan-payload-bar").is_ok());

    player.write("custom/zhud/resource/clientscheme.res", "x");
    assert!(!step_aside(&player.state, || Some(true)).await, "TF2 is running");
    assert!(player.tf(ON).exists());
    assert!(step_aside(&player.state, || Some(false)).await);
    assert!(player.tf(OFF).exists() && !player.tf(ON).exists());
    assert!(player.tf("custom/zhud").exists());

    // It can't be turned on next to it, but other entries can, and it can
    // still be repaired where it is.
    assert!(matches!(check_turn_on(&tf2, "titan-payload-bar"), Err(AppError::Invalid(_))));
    assert!(check_turn_on(&tf2, "hits").is_ok());
    install(&player, InstallMode::Repair).await.expect("repair");
    assert!(player.tf(OFF).exists() && !player.tf(ON).exists());
}
