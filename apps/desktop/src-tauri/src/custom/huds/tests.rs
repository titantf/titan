use super::*;
use crate::custom::detect::build_vpk;
use crate::settings::Settings;

fn closed() -> Option<bool> {
    Some(false)
}

fn open() -> Option<bool> {
    Some(true)
}

struct Player {
    dir: tempfile::TempDir,
    state: AppState,
}

impl Player {
    fn new(files: &[&str]) -> Self {
        let dir = tempfile::tempdir().expect("tempdir");
        let settings = Settings {
            tf2_path: Some(dir.path().to_path_buf()),
            ..Settings::default()
        };
        let state = AppState::new(settings, dir.path().join("settings.json")).expect("state");
        let player = Self { dir, state };
        player.write("gameinfo.txt", b"\"GameInfo\"\n{\n}\n");
        std::fs::create_dir_all(player.tf("custom")).expect("mkdir");
        for file in files {
            player.write(file, file.as_bytes());
        }
        player
    }

    fn tf(&self, path: &str) -> PathBuf {
        self.dir.path().join("tf").join(path)
    }

    fn write(&self, path: &str, data: &[u8]) {
        let path = self.tf(path);
        std::fs::create_dir_all(path.parent().expect("parent")).expect("mkdir");
        std::fs::write(path, data).expect("write");
    }

    /// Every file in the two folders, and where it came from.
    fn files(&self) -> Vec<(String, String)> {
        let mut files: Vec<_> = ["custom", "custom_disabled"]
            .iter()
            .flat_map(|dir| walkdir::WalkDir::new(self.tf(dir)))
            .filter_map(Result::ok)
            .filter(|e| e.file_type().is_file())
            .map(|e| {
                let rel = e.path().strip_prefix(self.tf("")).expect("inside");
                let data = std::fs::read_to_string(e.path()).expect("read");
                (rel.to_string_lossy().replace('\\', "/"), data)
            })
            .collect();
        files.sort();
        files
    }

    async fn delete(&self, name: &str, enabled: bool, running: Running) -> AppResult<()> {
        crate::custom::delete(&self.state, name.into(), enabled, running).await
    }

    async fn huds(&self) -> Vec<(String, bool)> {
        let tf2 = self.state.tf2().await.expect("tf2");
        list(&tf2).into_iter().map(|h| (h.name, h.enabled)).collect()
    }
}

#[tokio::test]
async fn lists_huds_only() {
    let player = Player::new(&[
        "custom/toonhud/resource/clientscheme.res",
        "custom/station/scripts/ma_pu/mvm_pu.txt",
        "custom/titan-core/resource/clientscheme.res",
        "custom/titan-mysthud/scripts/HudLayout.res",
        "custom_disabled/rayshud/scripts/hudlayout.res",
        "custom_disabled/skins/materials/a.vtf",
    ]);
    player.write(&format!("custom/titan-core/{STATE_FILE}"), b"{}");
    player.write(&format!("custom/titan-mysthud/{STATE_FILE}"), b"{}");
    player.write(
        "custom/packed.vpk",
        &build_vpk(1, &[("res", "scripts", "hudlayout")]),
    );

    let tf2 = player.state.tf2().await.expect("tf2");
    let huds = list(&tf2);
    let names: Vec<_> = huds.iter().map(|h| (h.name.as_str(), h.enabled)).collect();
    assert_eq!(
        names,
        [("packed.vpk", true), ("titan-mysthud", true), ("toonhud", true), ("rayshud", false)]
    );
    assert_eq!(huds[1].pack, Some("mysthud"));
    assert_eq!(huds[2].pack, None);
}

#[tokio::test]
async fn switching_parks_the_hud_in_use_and_back() {
    let player = Player::new(&[
        "custom/toonhud/resource/clientscheme.res",
        "custom/hits/sound/ui/hitsound.wav",
        "custom_disabled/rayshud/scripts/hudlayout.res",
        "custom_disabled/bars/resource/ui/bar.res",
    ]);
    assert!(switch(&player.state, "bars".into(), false, closed).await.expect("add-on").is_empty());
    assert!(player.tf("custom/bars/resource/ui/bar.res").exists());
    let parked = switch(&player.state, "rayshud".into(), false, closed).await.expect("switch");
    assert_eq!(parked, ["toonhud"]);
    assert_eq!(
        player.huds().await,
        [("rayshud".to_owned(), true), ("toonhud".to_owned(), false)]
    );
    assert!(player.tf("custom/hits/sound/ui/hitsound.wav").exists());

    switch(&player.state, "toonhud".into(), false, closed).await.expect("back");
    assert_eq!(
        player.huds().await,
        [("toonhud".to_owned(), true), ("rayshud".to_owned(), false)]
    );
}

#[tokio::test]
async fn turning_on_an_upgrade_station_parks_the_other_one() {
    let player = Player::new(&[
        "custom/toonhud/resource/clientscheme.res",
        "custom/station/scripts/ma_pu/mvm_pu.txt",
        "custom/bars/resource/ui/bar.res",
        "custom_disabled/other/scripts/ma_pu/mvm_pu.txt",
    ]);
    let before = player.files();
    let refused = switch(&player.state, "other".into(), false, open).await;
    assert!(matches!(refused, Err(AppError::GameRunning)));
    assert_eq!(player.files(), before);

    let parked = switch(&player.state, "other".into(), false, closed).await.expect("switch");
    assert_eq!(parked, ["station"]);
    assert!(player.tf("custom/other/scripts/ma_pu/mvm_pu.txt").exists());
    assert!(player.tf("custom_disabled/station/scripts/ma_pu/mvm_pu.txt").exists());
    assert!(!player.tf("custom/station").exists());
    assert!(player.tf("custom/toonhud/resource/clientscheme.res").exists(), "the HUD stays on");
    assert!(player.tf("custom/bars/resource/ui/bar.res").exists());
}

#[tokio::test]
async fn an_older_copy_with_the_same_name_swaps_too() {
    let player = Player::new(&["custom/hud/resource/clientscheme.res"]);
    player.write("custom_disabled/hud/resource/clientscheme.res", b"older");
    switch(&player.state, "hud".into(), false, closed).await.expect("switch");
    let now = std::fs::read(player.tf("custom/hud/resource/clientscheme.res")).expect("read");
    assert_eq!(now, b"older");
    assert!(player.tf("custom_disabled/2 hud/resource/clientscheme.res").exists());
}

#[tokio::test]
async fn a_failed_switch_changes_nothing() {
    let player = Player::new(&[
        "custom/toonhud/resource/clientscheme.res",
        // Something else, not a HUD, has the parked HUD's name.
        "custom/rayshud/readme.txt",
        "custom_disabled/rayshud/scripts/hudlayout.res",
    ]);
    let before = player.huds().await;
    assert!(matches!(
        switch(&player.state, "rayshud".into(), false, closed).await,
        Err(AppError::AlreadyExists(_))
    ));
    assert_eq!(player.huds().await, before);
    for name in ["missing", "../custom/toonhud", "toonhud"] {
        assert!(matches!(
            switch(&player.state, name.into(), false, closed).await,
            Err(AppError::NotFound(_))
        ));
    }
    assert_eq!(player.huds().await, before);
}

#[tokio::test]
async fn one_of_two_stays_and_one_can_be_parked() {
    let player = Player::new(&[
        "custom/toonhud/resource/clientscheme.res",
        "custom/rayshud/scripts/hudlayout.res",
    ]);
    let parked = switch(&player.state, "toonhud".into(), true, closed).await;
    assert_eq!(parked.expect("switch"), ["rayshud"]);
    park(&player.state, "toonhud".into(), closed).await.expect("park");
    assert_eq!(
        player.huds().await,
        [("rayshud".to_owned(), false), ("toonhud".to_owned(), false)]
    );
    let again = park(&player.state, "toonhud".into(), closed).await;
    assert!(matches!(again, Err(AppError::NotFound(_))));
}

#[tokio::test]
async fn a_restored_hud_takes_the_place_of_one_that_stayed() {
    let player = Player::new(&[
        "custom/toonhud/resource/clientscheme.res",
        "custom/titan-mysthud/scripts/hudlayout.res",
        "custom/titan-station/scripts/ma_pu/mvm_pu.txt",
    ]);
    let kept = ["titan-mysthud".to_owned(), "titan-station".to_owned()];
    let on = |name: &str, on: bool| (name.to_owned(), on);
    assert!(make_room(&player.state, &[], closed).await.expect("nothing stayed").is_empty());
    assert_eq!(make_room(&player.state, &kept, closed).await.expect("parked"), ["titan-mysthud"]);
    assert_eq!(player.huds().await, [on("toonhud", true), on("titan-mysthud", false)]);
    assert!(player.tf("custom/titan-station").is_dir());
    let all = ["toonhud".to_owned()];
    assert!(make_room(&player.state, &all, closed).await.expect("the backup had no HUD").is_empty());
    assert_eq!(player.huds().await[0], on("toonhud", true));
}

#[tokio::test]
async fn no_hud_moves_while_tf2_runs() {
    let player = Player::new(&[
        "custom/toonhud/resource/clientscheme.res",
        "custom/hits/sound/ui/hitsound.wav",
        "custom_disabled/rayshud/scripts/hudlayout.res",
    ]);
    let before = player.huds().await;
    let switched = switch(&player.state, "rayshud".into(), false, open).await;
    assert!(matches!(switched, Err(AppError::GameRunning)));
    let parked = park(&player.state, "toonhud".into(), open).await;
    assert!(matches!(parked, Err(AppError::GameRunning)));
    assert_eq!(player.huds().await, before);

    // Turned on or off in the custom folder's list.
    let custom = player.tf("custom");
    assert!(matches!(
        check_closed(&custom, "toonhud", open),
        Err(AppError::GameRunning)
    ));
    assert!(check_closed(&custom, "toonhud", closed).is_ok());
    assert!(check_closed(&custom, "toonhud", || None).is_ok());
    assert!(check_closed(&custom, "hits", open).is_ok());
}

#[tokio::test]
async fn deleting_one_hud_leaves_every_other_file() {
    let player = Player::new(&[
        "custom/toonhud/resource/clientscheme.res",
        "custom/hits/sound/ui/hitsound.wav",
        "custom_disabled/toonhud/resource/clientscheme.res",
        "custom_disabled/2 toonhud/resource/clientscheme.res",
        "custom_disabled/ray_dir.vpk",
        "custom_disabled/ray_000.vpk",
        "custom_disabled/ray2_000.vpk",
    ]);
    let mut left = player.files();
    for name in ["missing", "../custom/toonhud", "..", ""] {
        assert!(player.delete(name, false, closed).await.is_err(), "{name}");
    }
    assert!(matches!(
        player.delete("toonhud", true, open).await,
        Err(AppError::GameRunning)
    ));
    assert_eq!(player.files(), left);

    // Parked ones may go any time: TF2 doesn't have them loaded.
    for (name, running) in [("toonhud", open as Running), ("ray_dir.vpk", closed)] {
        player.delete(name, false, running).await.expect("delete");
    }
    left.retain(|(path, _)| {
        !path.starts_with("custom_disabled/toonhud/") && !path.starts_with("custom_disabled/ray_")
    });
    assert_eq!(left.len(), 4);
    assert_eq!(player.files(), left);

    player.delete("toonhud", true, closed).await.expect("delete");
    assert!(!player.tf("custom/toonhud").exists());
    assert!(player.tf("custom_disabled/2 toonhud/resource/clientscheme.res").exists());
    let kept = walkdir::WalkDir::new(player.tf("titan_staging")).into_iter().filter_map(Result::ok);
    assert_eq!(kept.filter(|e| e.file_type().is_file()).count(), 0);
}

/// Another program has a file of it open: it stays whole.
#[cfg(windows)]
#[tokio::test]
async fn a_hud_that_cannot_be_deleted_stays_whole() {
    let player = Player::new(&[
        "custom_disabled/rayshud/a.res",
        "custom_disabled/rayshud/scripts/hudlayout.res",
        "custom_disabled/rayshud/z.res",
    ]);
    let before = player.files();
    let held = std::fs::File::open(player.tf("custom_disabled/rayshud/scripts/hudlayout.res")).expect("open");
    assert!(matches!(
        player.delete("rayshud", false, closed).await,
        Err(AppError::InUse { .. })
    ));
    assert_eq!(player.files(), before);
    drop(held);
    player.delete("rayshud", false, closed).await.expect("delete");
    assert!(player.files().is_empty());
}

#[test]
fn saves_a_zip_that_unpacks_into_custom() {
    let player = Player::new(&[
        "custom/titan-mysthud/scripts/hudlayout.res",
        "custom/titan-mysthud/resource/ui/a.res",
    ]);
    player.write(&format!("custom/titan-mysthud/{STATE_FILE}"), b"{}");
    let dest = player.dir.path().join("my hud.zip");
    save(&player.tf("custom"), "titan-mysthud", &dest).expect("save");

    let file = std::fs::File::open(&dest).expect("open");
    let zip = zip::ZipArchive::new(file).expect("zip");
    let mut names: Vec<_> = zip.file_names().map(|n| n.expect("name").into_owned()).collect();
    names.sort_unstable();
    assert_eq!(names, ["mysthud/resource/ui/a.res", "mysthud/scripts/hudlayout.res"]);
    assert!(!player.dir.path().join("my hud.zip.tmp").exists());

    assert!(save(&player.tf("custom"), "../custom", &dest).is_err());
    assert!(archive::check_dest(Path::new("hud.exe")).is_err());
}
