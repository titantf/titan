//! The HUDs page: which HUDs this PC has, switching to another one in one
//! step, parking one, and saving one as a zip. TF2 uses one HUD at a time, so
//! the one in use is parked in `tf/custom_disabled` ([`swap`](super::swap)).
//! Nothing is deleted here, and no HUD in use moves or goes while TF2 runs.

use std::path::{Path, PathBuf};

use serde::Serialize;
use tauri::State;

use super::built_hud::design::{is_note, made_name};
use super::swap::{self, Incoming, Swap};
use super::{archive, dirs_for, entry_files, entry_job_key, rel_lower, scan_dir};
use crate::content::manifest::{pack_dir_name, PACK_PREFIX, STATE_FILE};
use crate::content::mods;
use crate::content::mods::gamebanana::record::Source;
use crate::error::{AppError, AppResult};
use crate::state::AppState;
use crate::steam::running::{self, Running};
use crate::tf2::Tf2Install;

/// A HUD that changes the whole screen, not one panel such as the upgrade
/// station. `paths` are lowercase.
pub fn is_full_hud(paths: &[String]) -> bool {
    paths
        .iter()
        .any(|p| p == "resource/clientscheme.res" || p == "scripts/hudlayout.res")
}

/// A content pack of the Titan servers, which is never a HUD of the player's.
pub fn is_server_pack(name: &str, paths: &[String]) -> bool {
    name.to_ascii_lowercase()
        .strip_prefix(PACK_PREFIX)
        .is_some_and(|key| mods::find(key).is_none())
        && paths.iter().any(|p| p == STATE_FILE)
}

/// The download a HUD came from.
fn pack_of(name: &str) -> Option<&'static str> {
    let lower = name.to_ascii_lowercase();
    mods::find(lower.strip_prefix(PACK_PREFIX)?).map(|m| m.key)
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Hud {
    /// Its name in `tf/custom` or `tf/custom_disabled`.
    pub name: String,
    pub enabled: bool,
    /// Its key in Downloads, when it was installed from there.
    pub pack: Option<&'static str>,
    pub size: u64,
    pub file_count: u64,
    /// Where a GameBanana one comes from.
    pub source: Option<Source>,
    /// What the player called it, when it was made in the builder.
    pub made: Option<String>,
}

/// In the order TF2 loads them, then the parked ones.
fn list(tf2: &Tf2Install) -> Vec<Hud> {
    [(tf2.custom_dir.clone(), true), (tf2.disabled_dir(), false)]
        .into_iter()
        .flat_map(|(dir, enabled)| scan_dir(&dir, enabled).into_iter().map(move |s| (dir.clone(), s)))
        .filter(|(_, s)| is_full_hud(&s.paths) && !is_server_pack(&s.entry.name, &s.paths))
        .map(|(dir, s)| Hud {
            pack: pack_of(&s.entry.name),
            made: made_name(&dir.join(&s.entry.name), &s.paths),
            name: s.entry.name,
            enabled: s.entry.enabled,
            size: s.entry.size,
            file_count: s.entry.file_count,
            source: s.entry.source,
        })
        .collect()
}

#[tauri::command]
pub async fn list_huds(state: State<'_, AppState>) -> AppResult<Vec<Hud>> {
    let tf2 = state.tf2().await?;
    recover(&state).await;
    listed(tf2).await
}

pub(super) async fn listed(tf2: Tf2Install) -> AppResult<Vec<Hud>> {
    Ok(tokio::task::spawn_blocking(move || list(&tf2)).await?)
}

/// Puts a switch right that was cut off halfway, if there was one.
pub async fn recover(state: &AppState) {
    if let Ok(tf2) = state.tf2().await {
        if let Err(e) = swap::recover(state, &tf2, running::tf2_running).await {
            log::warn!("huds: a switch that was cut off waits: {e}");
        }
    }
}

/// Refuses to move or delete a HUD while TF2 runs; other entries may.
/// `dir` holds it.
pub fn check_closed(dir: &Path, name: &str, running: Running) -> AppResult<()> {
    let is_hud = |s: super::Scanned| s.entry.name == name && is_full_hud(&s.paths) && !is_server_pack(name, &s.paths);
    if running() == Some(true) && scan_dir(dir, true).into_iter().any(is_hud) {
        return Err(AppError::GameRunning);
    }
    Ok(())
}

/// The TF2 a download is uninstalled from, once its HUD may go.
pub async fn to_uninstall(state: &AppState, key: &str) -> AppResult<Tf2Install> {
    let tf2 = state.tf2().await?;
    let (dir, name) = (tf2.custom_dir.clone(), pack_dir_name(key));
    tokio::task::spawn_blocking(move || check_closed(&dir, &name, running::tf2_running)).await??;
    Ok(tf2)
}

/// Whether Steam says TF2 is running; null when it doesn't say.
#[tauri::command]
pub async fn tf2_running() -> AppResult<Option<bool>> {
    Ok(tokio::task::spawn_blocking(running::tf2_running).await?)
}

/// Makes `name` the HUD in use and parks every other one that is on.
/// `enabled`: where it is now. Returns the ones that were parked.
#[tauri::command]
pub async fn use_hud(state: State<'_, AppState>, name: String, enabled: bool) -> AppResult<Vec<String>> {
    switch(&state, name, enabled, running::tf2_running).await
}

pub(super) async fn switch(state: &AppState, name: String, enabled: bool, running: Running) -> AppResult<Vec<String>> {
    let tf2 = state.tf2().await?;
    let huds = listed(tf2.clone()).await?;
    if !huds.iter().any(|h| h.enabled == enabled && h.name == name) {
        if enabled || entry_files(&tf2.disabled_dir(), &name).is_err() {
            return Err(AppError::NotFound(name));
        }
        // Only some files of a HUD: it goes beside the one in use (#4156).
        super::turn(state, name, true, running).await?;
        return Ok(Vec::new());
    }
    let others: Vec<String> = huds
        .into_iter()
        .filter(|h| h.enabled && !(enabled && h.name == name))
        .map(|h| h.name)
        .collect();
    let incoming = if enabled {
        Incoming::Nothing
    } else {
        Incoming::Parked(name.clone())
    };
    let swap = Swap::start(state, &tf2, running, &others, incoming).await?;
    swap.finish().await;
    log::info!("huds: {name} is in use, parked: {others:?}");
    Ok(others)
}

/// Parks the HUD in use, so TF2 shows its own.
#[tauri::command]
pub async fn park_hud(state: State<'_, AppState>, name: String) -> AppResult<()> {
    park(&state, name, running::tf2_running).await
}

async fn park(state: &AppState, name: String, running: Running) -> AppResult<()> {
    let tf2 = state.tf2().await?;
    let huds = listed(tf2.clone()).await?;
    if !huds.iter().any(|h| h.enabled && h.name == name) {
        return Err(AppError::NotFound(name));
    }
    let swap = Swap::start(state, &tf2, running, std::slice::from_ref(&name), Incoming::Nothing).await?;
    swap.finish().await;
    log::info!("huds: {name} is parked");
    Ok(())
}

/// Saves one HUD as a zip that unpacks straight into `tf/custom`.
#[tauri::command]
pub async fn save_hud_file(
    state: State<'_, AppState>,
    name: String,
    enabled: bool,
    dest: PathBuf,
) -> AppResult<()> {
    archive::check_dest(&dest)?;
    let tf2 = state.tf2().await?;
    let _guard = state.begin_job(&entry_job_key(&name))?;
    let (dir, _) = dirs_for(&tf2, enabled);
    tokio::task::spawn_blocking(move || save(&dir, &name, &dest)).await?
}

pub(super) fn save(dir: &Path, name: &str, dest: &Path) -> AppResult<()> {
    // Without the launcher's own notes, and for Downloads its own name.
    let pack = pack_of(name);
    let top = pack.unwrap_or(name);
    let mut files = Vec::new();
    for path in entry_files(dir, name)? {
        if !path.is_dir() {
            let file = path.file_name().unwrap_or_default().to_string_lossy();
            files.push((path.clone(), file.into_owned()));
            continue;
        }
        for entry in walkdir::WalkDir::new(&path).follow_links(false) {
            let entry = entry.map_err(std::io::Error::from)?;
            if !entry.file_type().is_file() {
                continue;
            }
            let notes = rel_lower(&path, entry.path())
                .is_some_and(|p| is_note(&p) || (pack.is_some() && p == STATE_FILE));
            if let (false, Ok(rel)) = (notes, entry.path().strip_prefix(&path)) {
                let rel: Vec<_> = rel.components().map(|c| c.as_os_str().to_string_lossy()).collect();
                files.push((entry.path().to_path_buf(), format!("{top}/{}", rel.join("/"))));
            }
        }
    }
    archive::write(dest, &files, None, |_, _| ())
}

#[cfg(test)]
mod tests {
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
}
