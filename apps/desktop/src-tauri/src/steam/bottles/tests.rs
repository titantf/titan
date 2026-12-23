//! Fake bottle folders, as each app lays them out.

use std::ffi::OsString;
use std::path::{Path, PathBuf};

use super::run::launches;
use super::{find, Bottle, Kind, Places};
use crate::steam::scan_bottles;

const LINK: &str = "steam://connect/1.2.3.4:27015";

/// What `launcher::Ask` passes for a link.
fn link() -> Vec<String> {
    vec!["--".into(), LINK.into()]
}

fn write(path: &Path, text: &str) {
    std::fs::create_dir_all(path.parent().expect("parent")).expect("mkdir");
    std::fs::write(path, text).expect("write");
}

fn places(root: &Path) -> Places {
    let home = root.join("Users/me");
    Places {
        apps: vec![root.join("Applications"), home.join("Applications")],
        bins: vec![root.join("bin")],
        home,
    }
}

/// Steam and TF2 in a bottle; returns TF2's folder.
fn steam_with_tf2(prefix: &Path) -> PathBuf {
    let steam = prefix.join("drive_c/Program Files (x86)/Steam");
    write(&steam.join("steam.exe"), "");
    write(&steam.join("steamapps/appmanifest_440.acf"), r#""AppState" { "installdir" "Team Fortress 2" }"#);
    let game = steam.join("steamapps/common/Team Fortress 2");
    write(&game.join("tf/gameinfo.txt"), r#""GameInfo" { game "Team Fortress 2" }"#);
    game
}

fn crossover(places: &Places, name: &str) -> PathBuf {
    let prefix = places.crossover_bottles().join(name);
    write(&prefix.join("cxbottle.conf"), "");
    write(&places.apps[0].join("CrossOver.app/Contents/SharedSupport/CrossOver/bin/wine"), "");
    prefix
}

fn env(launch: &super::run::Launch, key: &str) -> Option<OsString> {
    launch.env.iter().find(|(k, _)| *k == key).map(|(_, v)| v.clone())
}

#[test]
fn finds_steam_in_every_kind_of_bottle() {
    let dir = tempfile::tempdir().expect("tempdir");
    let places = places(dir.path());
    assert_eq!(find(&places), Vec::new());
    assert_eq!(places.bottles_dir(), None);

    steam_with_tf2(&crossover(&places, "Steam"));
    // A bottle without Steam is not a find.
    std::fs::create_dir_all(crossover(&places, "Office").join("drive_c")).expect("mkdir");

    let whisky = places.home.join("Library/Containers/com.isaacmarovitz.Whisky/Bottles/7C1F");
    steam_with_tf2(&whisky);
    write(
        &whisky.join("Metadata.plist"),
        "<dict><key>info</key><dict><key>name</key>\n\t<string>Games &amp; more</string><key>pins</key></dict></dict>",
    );
    let app = places.home.join("Applications/Sikarugir/TF2.app");
    steam_with_tf2(&app.join("Contents/SharedSupport/prefix"));
    steam_with_tf2(&places.home.join(".wine"));

    let found = find(&places);
    let seen: Vec<_> = found.iter().map(|b| (b.kind, b.label())).collect();
    assert_eq!(
        seen,
        [
            (Kind::CrossOver, "CrossOver bottle “Steam”".to_owned()),
            (Kind::Whisky, "Whisky bottle “Games & more”".to_owned()),
            (Kind::App, "the app “TF2”".to_owned()),
            (Kind::Wine, "Wine".to_owned()),
        ]
    );
    assert_eq!(places.bottles_dir(), Some(places.crossover_bottles()));
}

#[test]
fn plain_wine_is_found_where_players_put_it() {
    let dir = tempfile::tempdir().expect("tempdir");
    let places = places(dir.path());
    for folder in ["Games/tf2-wine", ".wine-steam", "Wine", "Documents/wine"] {
        steam_with_tf2(&places.home.join(folder));
    }
    let labels: Vec<_> = find(&places).iter().map(Bottle::label).collect();
    assert_eq!(
        labels,
        ["Wine folder “.wine-steam”", "Wine folder “Wine”", "Wine folder “tf2-wine”"]
    );
}

/// For a person: `cargo test this_computer -- --ignored --nocapture`.
#[test]
#[ignore = "prints what is found on this computer"]
fn this_computer() {
    let scan = scan_bottles(&Places::system().expect("home"));
    for found in &scan.tf2_candidates {
        let bottle = found.bottle.as_ref().expect("bottle");
        println!("{}: {} with {:?}", bottle.label(), found.path.display(), bottle.wine);
    }
    println!("{} found", scan.tf2_candidates.len());
}

#[test]
fn a_scan_lists_tf2_with_its_bottle() {
    let dir = tempfile::tempdir().expect("tempdir");
    let places = places(dir.path());
    let game = steam_with_tf2(&crossover(&places, "Steam"));
    let other = steam_with_tf2(&places.home.join(".wine"));

    let scan = scan_bottles(&places);
    let canonical = |p: &Path| crate::steam::strip_verbatim(std::fs::canonicalize(p).expect("canonical"));
    let found: Vec<_> = scan.tf2_candidates.iter().map(|f| canonical(&f.path)).collect();
    assert_eq!(found, [canonical(&game), canonical(&other)]);
    assert_eq!(scan.bottle_of(&scan.tf2_candidates[0].path).map(|b| b.kind), Some(Kind::CrossOver));
    assert_eq!(scan.bottle_of(&scan.tf2_candidates[1].path).map(|b| b.kind), Some(Kind::Wine));
    assert_eq!(scan.bottle_of(Path::new("/elsewhere/Team Fortress 2")), None);
}

#[test]
fn a_folder_picked_by_hand_knows_its_bottle() {
    let dir = tempfile::tempdir().expect("tempdir");
    let places = places(dir.path());
    // A CrossOver bottle on another disk.
    let prefix = dir.path().join("Volumes/Games/My Bottle");
    write(&prefix.join("cxbottle.conf"), "");
    let game = steam_with_tf2(&prefix);
    let bottle = Bottle::around(&game, &places).expect("bottle");
    assert_eq!((bottle.kind, bottle.name.as_str()), (Kind::CrossOver, "My Bottle"));
    assert_eq!(Bottle::around(dir.path(), &places), None);
}

#[cfg(unix)]
#[test]
fn windows_paths_follow_the_drive_letters() {
    let dir = tempfile::tempdir().expect("tempdir");
    let places = places(dir.path());
    let prefix = crossover(&places, "Steam");
    steam_with_tf2(&prefix);
    let disk = dir.path().join("Volumes/Games");
    std::fs::create_dir_all(disk.join("SteamLibrary/steamapps/common/Team Fortress 2/tf")).expect("mkdir");
    std::fs::create_dir_all(prefix.join("dosdevices")).expect("mkdir");
    std::os::unix::fs::symlink("../drive_c", prefix.join("dosdevices/c:")).expect("link");
    std::os::unix::fs::symlink(&disk, prefix.join("dosdevices/d:")).expect("link");

    let bottle = Bottle::at(&prefix, &places).expect("bottle");
    let disk = std::fs::canonicalize(&disk).expect("canonical");
    let drive_c = std::fs::canonicalize(prefix.join("drive_c")).expect("canonical");
    assert_eq!(bottle.host_path(r"D:\SteamLibrary"), Some(disk.join("SteamLibrary")));
    assert_eq!(
        bottle.host_path(r"C:\Program Files (x86)\Steam"),
        Some(drive_c.join("Program Files (x86)/Steam"))
    );
    for bad in [r"E:\Games", r"D:\..\x", "/home/me", "CD:\\x", ""] {
        assert_eq!(bottle.host_path(bad), None, "{bad}");
    }

    // TF2 in the library on D: is found, and belongs to this bottle.
    write(
        &prefix.join("drive_c/Program Files (x86)/Steam/steamapps/libraryfolders.vdf"),
        r#""libraryfolders" { "0" { "path" "C:\\Program Files (x86)\\Steam" } "1" { "path" "D:\\SteamLibrary" "apps" { "440" "1" } } }"#,
    );
    let scan = scan_bottles(&places);
    let first = &scan.tf2_candidates[0];
    assert_eq!(first.path, disk.join("SteamLibrary/steamapps/common/Team Fortress 2"));
    assert_eq!(scan.bottle_of(&first.path).map(|b| b.name.as_str()), Some("Steam"));
    assert_eq!(scan.libraries.len(), 2);
}

#[test]
fn crossover_starts_the_link_in_its_bottle() {
    let dir = tempfile::tempdir().expect("tempdir");
    let places = places(dir.path());
    let prefix = crossover(&places, "Steam");
    steam_with_tf2(&prefix);
    let bottle = Bottle::at(&prefix, &places).expect("bottle");
    let ways = launches(&bottle, &link()).expect("launches");
    assert_eq!(ways.len(), 1);
    assert!(ways[0].program.ends_with("CrossOver.app/Contents/SharedSupport/CrossOver/bin/wine"));
    let exe = prefix.join("drive_c/Program Files (x86)/Steam").join("steam.exe");
    assert_eq!(Path::new(&ways[0].args[0]), exe);
    assert_eq!(ways[0].args[1..], ["--", LINK]);
    assert_eq!(env(&ways[0], "CX_BOTTLE"), Some("Steam".into()));
    assert_eq!(env(&ways[0], "CX_BOTTLE_PATH"), Some(places.crossover_bottles().into_os_string()));
}

#[test]
fn whisky_wine_apps_and_plain_wine_start_their_own_wine() {
    let dir = tempfile::tempdir().expect("tempdir");
    let places = places(dir.path());
    let app = places.apps[0].join("TF2.app");
    let cases = [
        (
            places.home.join("Library/Containers/com.franke.Whisky/Bottles/A"),
            places.home.join("Library/Application Support/com.franke.Whisky/Libraries/Wine/bin/wine64"),
        ),
        (app.join("Contents/SharedSupport/prefix"), app.join("Contents/SharedSupport/wine/bin/wine")),
        (places.home.join(".wine"), places.bins[0].join("wine")),
    ];
    for (prefix, wine) in &cases {
        steam_with_tf2(prefix);
        // Without its app there is nothing to start, and the player hears why.
        let bottle = Bottle::at(prefix, &places).expect("bottle");
        assert!(launches(&bottle, &link()).expect_err("no app").to_string().contains("not in Applications"));

        write(wine, "");
        let bottle = Bottle::at(prefix, &places).expect("bottle");
        let ways = launches(&bottle, &link()).expect("launches");
        assert_eq!(ways.len(), 3);
        for way in &ways {
            assert_eq!(&way.program, wine);
            assert_eq!(env(way, "WINEPREFIX"), Some(prefix.clone().into_os_string()));
            assert_eq!(way.args.last(), Some(&LINK.into()));
            assert_eq!(env(way, "DYLD_FALLBACK_LIBRARY_PATH").is_some(), bottle.kind == Kind::App);
        }
        let sync: Vec<_> =
            ways.iter().map(|w| (env(w, "WINEMSYNC").is_some(), env(w, "WINEESYNC").is_some())).collect();
        assert_eq!(sync, [(true, true), (false, true), (false, false)]);
    }
}

/// A stand-in Wine that answers like one whose bottle runs with esync.
#[cfg(unix)]
#[test]
fn a_link_is_handed_over_with_the_setting_the_bottle_runs_with() {
    use std::os::unix::fs::PermissionsExt;

    let dir = tempfile::tempdir().expect("tempdir");
    let places = places(dir.path());
    let prefix = places.home.join(".wine");
    steam_with_tf2(&prefix);
    let wine = places.bins[0].join("wine");
    write(
        &wine,
        concat!(
            "#!/bin/sh\n",
            "if [ -n \"$WINEMSYNC\" ]; then\n",
            "  echo 'Server is running with WINEESYNC but this process is not, please enable WINEESYNC or restart wineserver.' >&2\n",
            "  exit 1\n",
            "fi\n",
            "printf '%s|%s|%s' \"$WINEESYNC\" \"$2\" \"$3\" > \"$WINEPREFIX/took\"\n",
        ),
    );
    std::fs::set_permissions(&wine, std::fs::Permissions::from_mode(0o755)).expect("chmod");
    let bottle = Bottle::at(&prefix, &places).expect("bottle");
    super::ask_steam(&bottle, &link(), &dir.path().join("logs/steam.log")).expect("open");
    assert_eq!(std::fs::read_to_string(prefix.join("took")).expect("took"), format!("1|--|{LINK}"));
}
