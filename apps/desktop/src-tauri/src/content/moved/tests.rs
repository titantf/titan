//! The pack split: who takes over what, and whole installs against a local
//! server and a TF2 folder on disk.

use std::collections::HashMap;
use std::path::Path;
use std::sync::{Arc, Mutex};

use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use tokio::io::{AsyncReadExt, AsyncWriteExt};

use super::super::manifest::{ManifestFile, PackSummary};
use super::super::install_pack;
use super::*;
use crate::settings::Settings;

fn manifest(key: &str, paths: &[&str]) -> Manifest {
    Manifest {
        summary: PackSummary {
            key: key.to_owned(),
            name: key.to_owned(),
            description: String::new(),
            version: "2".to_owned(),
            tree_hash: "b".repeat(64),
            total_size: paths.len() as u64,
            file_count: paths.len() as u64,
            published_at: String::new(),
            target: Default::default(),
        },
        files: paths
            .iter()
            .map(|path| ManifestFile {
                path: (*path).to_owned(),
                size: 1,
                sha256: "a".repeat(64),
                url: "https://downloads.titan.tf/a".to_owned(),
            })
            .collect(),
    }
}

fn installed(paths: &[&str]) -> Vec<LocalFile> {
    paths
        .iter()
        .map(|path| LocalFile { path: (*path).to_owned(), size: 1, sha256: "a".repeat(64) })
        .collect()
}

#[test]
fn a_pack_that_holds_dropped_files_takes_over() {
    let files = installed(&["sound/ui/a.wav", "sound/ff2/b.mp3", "models/ff2/c.mdl"]);
    let next = manifest("core", &["sound/ui/a.wav"]);
    let leaving = leaving_paths(&files, &next);
    assert_eq!(leaving, HashSet::from(["sound/ff2/b.mp3", "models/ff2/c.mdl"]));

    // Also with files of its own that were never in the old pack.
    assert!(takes_over(&manifest("mode-ff2", &["sound/ff2/b.mp3", "models/ff2/c.mdl", "models/ff2/new.mdl"]), &leaving));
    assert!(!takes_over(&manifest("maps-koth", &["maps/koth_a.bsp"]), &leaving));
    assert!(!takes_over(&manifest("empty", &[]), &leaving));
}

#[test]
fn one_shared_file_does_not_pull_in_a_pack() {
    let leaving = HashSet::from(["sound/shared.wav"]);
    let paths = ["sound/shared.wav", "a.vtf", "b.vtf", "c.vtf", "d.vtf"];
    assert!(!takes_over(&manifest("mode-mvm", &paths), &leaving));
}

#[test]
fn a_large_pack_takes_over_a_small_share() {
    // A shared model is a handful of files; the live Freak Fortress pack took 34.
    let pack: Vec<String> = (0..321).map(|i| format!("models/freak_fortress/{i}.mdl")).collect();
    let pack: Vec<&str> = pack.iter().map(String::as_str).collect();
    let ff2 = manifest("mode-ff2", &pack);
    let leaving = |count: usize| pack[..count].iter().copied().collect::<HashSet<_>>();
    assert!(takes_over(&ff2, &leaving(34)));
    assert!(takes_over(&ff2, &leaving(MOVED_FILES)));
    assert!(!takes_over(&ff2, &leaving(MOVED_FILES - 1)));
    assert!(!takes_over(&ff2, &leaving(0)));
}

#[test]
fn only_packs_that_can_take_over_are_asked_for() {
    let paths: Vec<String> = (0..60).map(|i| format!("maps/{i}.bsp")).collect();
    let paths: Vec<&str> = paths.iter().map(String::as_str).collect();
    for size in [0, 1, 3, 4, 5, 36, 37, 40, 41, 60] {
        for count in 1..=12 {
            let leaving: HashSet<&str> = paths[..count].iter().copied().collect();
            let pack = manifest("maps-koth", &paths[..size]);
            if takes_over(&pack, &leaving) {
                assert!(can_take_over(size as u64, count), "{count} files leave, the pack has {size}");
            }
        }
    }
    assert!(!can_take_over(5, 1) && !can_take_over(321, 9), "their lists stay on the server");
}

#[test]
fn an_update_that_drops_nothing_moves_nothing() {
    let files = installed(&["a.wav"]);
    assert!(leaving_paths(&files, &manifest("core", &["a.wav", "b.wav"])).is_empty());
    // A player who never had the files: nothing is leaving.
    assert!(leaving_paths(&[], &manifest("core", &["a.wav"])).is_empty());
}

#[tokio::test]
async fn remembers_uninstalled_packs() {
    let dir = tempfile::tempdir().expect("tempdir");
    let path = dir.path().join("settings.json");
    let state = AppState::new(Settings::default(), path.clone()).expect("state");
    set_uninstalled(&state, "mode-ff2", true).await.expect("uninstall");
    set_uninstalled(&state, "mode-ff2", true).await.expect("again");
    assert_eq!(Settings::load(&path).await.uninstalled_packs, ["mode-ff2"]);
    set_uninstalled(&state, "mode-ff2", false).await.expect("install");
    assert!(Settings::load(&path).await.uninstalled_packs.is_empty());
}

/// `(key, version, [(path, contents)])`
pub(crate) type Published<'a> = (&'a str, &'a str, &'a [(&'a str, &'a str)]);

/// A local titan.tf: pack list, manifests and files. `requests` records every
/// path that was asked for.
pub(crate) struct Site {
    pub(crate) url: String,
    routes: Arc<Mutex<HashMap<String, Vec<u8>>>>,
    requests: Arc<Mutex<Vec<String>>>,
    /// Where titan.tf doesn't work, and for how many more answers ([`Site::lose`]).
    lost: Arc<Mutex<(String, usize)>>,
}

impl Site {
    pub(crate) async fn start() -> Self {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.expect("bind");
        let url = format!("http://{}", listener.local_addr().expect("addr"));
        let site = Self { url, routes: Arc::default(), requests: Arc::default(), lost: Arc::default() };
        let (routes, requests, lost) = (Arc::clone(&site.routes), Arc::clone(&site.requests), Arc::clone(&site.lost));
        tokio::spawn(async move {
            while let Ok((mut socket, _)) = listener.accept().await {
                let mut buf = vec![0u8; 4096];
                let read = socket.read(&mut buf).await.unwrap_or(0);
                let request = String::from_utf8_lossy(&buf[..read]).into_owned();
                let path = request.split(' ').nth(1).unwrap_or_default().to_owned();
                // The query (`?targets=`) is not part of the route.
                let route = path.split('?').next().unwrap_or_default();
                let away = {
                    let mut lost = lost.lock().expect("lock");
                    let away = lost.1 > 0 && route.starts_with(&lost.0);
                    lost.1 -= usize::from(away);
                    away
                };
                let body = routes.lock().expect("lock").get(route).filter(|_| !away).cloned();
                requests.lock().expect("lock").push(path);
                let status = match body {
                    Some(_) => "200 OK",
                    None if away => "503 Service Unavailable",
                    None => "404 Not Found",
                };
                let body = body.unwrap_or_default();
                let head = format!("HTTP/1.1 {status}\r\ncontent-length: {}\r\nconnection: close\r\n\r\n", body.len());
                let _ = socket.write_all(head.as_bytes()).await;
                let _ = socket.write_all(&body).await;
            }
        });
        site
    }

    /// Publishes exactly these packs.
    fn publish(&self, packs: &[Published<'_>]) {
        self.publish_as(packs, "tf");
    }

    /// Publishes exactly these packs, all with this `target`.
    pub(crate) fn publish_as(&self, packs: &[Published<'_>], target: &str) {
        let mut routes = self.routes.lock().expect("lock");
        let mut list = Vec::new();
        for (key, version, files) in packs {
            let entries: Vec<Value> = files
                .iter()
                .map(|(path, contents)| {
                    let sha = hex::encode(Sha256::digest(contents.as_bytes()));
                    routes.insert(format!("/blob/{sha}"), contents.as_bytes().to_vec());
                    json!({ "path": path, "size": contents.len(), "sha256": sha, "url": format!("{}/blob/{sha}", self.url) })
                })
                .collect();
            let mut summary = json!({
                "key": key, "name": format!("{key} pack"), "version": version,
                "treeHash": hex::encode(Sha256::digest(Value::from(entries.clone()).to_string())),
                "totalSize": files.iter().map(|(_, c)| c.len()).sum::<usize>(),
                "fileCount": files.len(), "publishedAt": "2026-12-16T00:00:00.000Z", "target": target,
            });
            list.push(summary.clone());
            summary["files"] = Value::from(entries);
            routes.insert(format!("/api/content/packs/{key}/manifest"), summary.to_string().into_bytes());
        }
        routes.insert("/api/content/packs".to_owned(), json!({ "packs": list }).to_string().into_bytes());
    }

    /// The next `answers` under `prefix` say that titan.tf doesn't work, which
    /// counts as out of reach.
    pub(crate) fn lose(&self, prefix: &str, answers: usize) {
        *self.lost.lock().expect("lock") = (prefix.to_owned(), answers);
    }

    /// titan.tf works, but its pack list answers with an error.
    pub(crate) fn withhold_list(&self) {
        self.routes.lock().expect("lock").remove("/api/content/packs").expect("published");
    }

    /// The file with these contents is gone until it is published again.
    pub(crate) fn withhold(&self, contents: &str) {
        let blob = format!("/blob/{}", hex::encode(Sha256::digest(contents)));
        self.routes.lock().expect("lock").remove(&blob).expect("published");
    }

    pub(crate) fn lists_of(&self, key: &str) -> usize {
        let path = format!("/api/content/packs/{key}/manifest");
        self.requests.lock().expect("lock").iter().filter(|asked| asked.starts_with(&path)).count()
    }

    pub(crate) fn downloads(&self) -> usize {
        self.requests.lock().expect("lock").iter().filter(|p| p.starts_with("/blob/")).count()
    }
}

/// A player's TF2 folder and launcher.
pub(crate) struct Player {
    pub(crate) dir: tempfile::TempDir,
    pub(crate) state: AppState,
    app: tauri::App<tauri::test::MockRuntime>,
}

impl Player {
    pub(crate) fn new(site: &Site) -> Self {
        let dir = tempfile::tempdir().expect("tempdir");
        std::fs::create_dir_all(dir.path().join("tf/custom")).expect("mkdir");
        std::fs::write(dir.path().join("tf/gameinfo.txt"), "\"GameInfo\"\n{\n}\n").expect("gameinfo");
        let settings = Settings {
            tf2_path: Some(dir.path().to_path_buf()),
            site_url: site.url.clone(),
            ..Settings::default()
        };
        let state = AppState::new(settings, dir.path().join("settings.json")).expect("state");
        Self { dir, state, app: tauri::test::mock_app() }
    }

    pub(crate) async fn install(&self, key: &str) -> AppResult<super::super::InstallReport> {
        install_pack(self.app.handle(), &self.state, key, InstallMode::Install).await
    }

    pub(crate) fn has(&self, path: &str) -> bool {
        self.dir.path().join("tf").join(path).is_file()
    }
}

const SOUND: (&str, &str) = ("sound/ui/hit.wav", "hit");
const BOSS: (&str, &str) = ("models/freak_fortress/boss.mdl", "boss");
const THEME: (&str, &str) = ("sound/freak_fortress/theme.mp3", "theme");
const NEW_BOSS: (&str, &str) = ("models/freak_fortress/new.mdl", "new boss");

/// Titan Core with everything in it is installed; then it is split. The new
/// pack is already published while Titan Core still has the files.
async fn split(site: &Site) -> Player {
    let player = Player::new(site);
    site.publish(&[("core", "1", &[SOUND, BOSS, THEME]), ("mode-ff2", "1", &[BOSS, THEME, NEW_BOSS])]);
    let report = player.install("core").await.expect("first install");
    assert!(report.moved.is_empty(), "nothing leaves Titan Core yet");
    assert!(!player.has("custom/titan-mode-ff2/models/freak_fortress/boss.mdl"));
    site.publish(&[("core", "2", &[SOUND]), ("mode-ff2", "1", &[BOSS, THEME, NEW_BOSS])]);
    player
}

#[tokio::test]
async fn an_update_moves_the_files_to_the_new_pack() {
    let site = Site::start().await;
    let player = split(&site).await;
    let before = site.downloads();
    let report = player.install("core").await.expect("update");
    assert_eq!(report.moved, [MovedPack { key: "mode-ff2".into(), name: "mode-ff2 pack".into() }]);
    assert_eq!(site.downloads() - before, 1, "only the new boss is downloaded");
    assert!(player.has("custom/titan-mode-ff2/models/freak_fortress/boss.mdl"));
    assert!(player.has("custom/titan-mode-ff2/sound/freak_fortress/theme.mp3"));
    assert!(player.has("custom/titan-mode-ff2/models/freak_fortress/new.mdl"));
    assert!(player.has("custom/titan-core/sound/ui/hit.wav"));
    assert!(!player.has("custom/titan-core/models/freak_fortress/boss.mdl"));

    // The new pack is a normal one: up to date, and gone after an uninstall.
    assert!(player.install("mode-ff2").await.expect("check").up_to_date);
}

/// The live split (#713): 34 of the new pack's 321 files were in Titan Core,
/// 12 of them with other contents.
#[tokio::test]
async fn a_small_share_of_a_large_pack_moves_too() {
    let site = Site::start().await;
    let player = Player::new(&site);
    let paths: Vec<String> = (0..321).map(|i| format!("models/freak_fortress/{i}.mdl")).collect();
    let new: Vec<String> = (0..321).map(|i| format!("boss {i}")).collect();
    let old: Vec<String> = (0..34).map(|i| if i < 12 { format!("old boss {i}") } else { new[i].clone() }).collect();
    let ff2: Vec<(&str, &str)> = paths.iter().zip(&new).map(|(p, c)| (p.as_str(), c.as_str())).collect();
    let mut core = vec![SOUND];
    core.extend(paths.iter().zip(&old).map(|(p, c)| (p.as_str(), c.as_str())));

    site.publish(&[("core", "1", &core), ("mode-ff2", "1", &ff2)]);
    player.install("core").await.expect("first install");
    site.publish(&[("core", "2", &[SOUND]), ("mode-ff2", "1", &ff2)]);
    let before = site.downloads();
    let report = player.install("core").await.expect("update");
    assert_eq!(report.moved, [MovedPack { key: "mode-ff2".into(), name: "mode-ff2 pack".into() }]);
    assert_eq!(site.downloads() - before, 321 - 22, "the 22 files with the same contents are reused");
    for path in &paths {
        assert!(player.has(&format!("custom/titan-mode-ff2/{path}")), "{path}");
        assert!(!player.has(&format!("custom/titan-core/{path}")), "{path}");
    }
    assert!(player.install("mode-ff2").await.expect("check").up_to_date);
}

/// Every other pack's file list was asked for, one after the other: 7 seconds
/// for one dropped file (measured with 0.2.47).
#[tokio::test]
async fn one_dropped_file_asks_for_no_other_list() {
    let site = Site::start().await;
    let player = Player::new(&site);
    let maps = [("maps/a.bsp", "a"), ("maps/b.bsp", "b"), ("maps/c.bsp", "c"), ("maps/d.bsp", "d"), ("maps/e.bsp", "e")];
    site.publish(&[("core", "1", &[SOUND, BOSS]), ("maps-koth", "1", &maps)]);
    player.install("core").await.expect("first install");
    site.publish(&[("core", "2", &[SOUND]), ("maps-koth", "1", &maps)]);
    assert!(player.install("core").await.expect("update").moved.is_empty());
    assert!(!player.has("custom/titan-core/models/freak_fortress/boss.mdl"));
    assert_eq!(site.lists_of("maps-koth"), 0);
}

/// titan.tf answers 60 lists a minute: every update that drops many files
/// asked for all of them, so the third one in a row was refused.
#[tokio::test]
async fn a_list_is_asked_for_once_for_each_version() {
    let site = Site::start().await;
    let player = Player::new(&site);
    let names: Vec<String> = (0..MOVED_FILES).map(|i| format!("models/{i}.mdl")).collect();
    let many: Vec<(&str, &str)> = names.iter().map(|name| (name.as_str(), name.as_str())).collect();
    let mut old = vec![SOUND];
    old.extend(&many);
    site.publish(&[("core", "1", &old), ("mode-mvm", "1", &old), ("maps-koth", "1", &[BOSS])]);
    for key in ["core", "mode-mvm"] {
        player.install(key).await.expect("first install");
    }
    let next = |koth| [("core", "2", &[SOUND][..]), ("mode-mvm", "2", &[SOUND][..]), ("maps-koth", koth, &[BOSS][..])];
    site.publish(&next("1"));
    for key in ["core", "mode-mvm"] {
        assert!(player.install(key).await.expect("update").moved.is_empty());
    }
    assert_eq!(site.lists_of("maps-koth"), 1);

    // A new version of the other pack is asked for.
    site.publish(&[("core", "3", &old), ("maps-koth", "1", &[BOSS])]);
    player.install("core").await.expect("update");
    site.publish(&next("2"));
    player.install("core").await.expect("update");
    assert_eq!(site.lists_of("maps-koth"), 2);
}

#[tokio::test]
async fn files_stay_in_the_old_pack_until_they_are_moved() {
    let site = Site::start().await;
    let player = split(&site).await;
    let blob = format!("/blob/{}", hex::encode(Sha256::digest(NEW_BOSS.1)));
    let body = site.routes.lock().expect("lock").remove(&blob).expect("published");
    assert!(player.install("core").await.is_err());
    assert!(player.has("custom/titan-core/models/freak_fortress/boss.mdl"), "nothing is dropped on an error");
    assert!(player.state.running_jobs().is_empty());

    site.routes.lock().expect("lock").insert(blob, body);
    assert_eq!(player.install("core").await.expect("retry").moved.len(), 1);
    assert!(player.has("custom/titan-mode-ff2/models/freak_fortress/boss.mdl"));
}

/// The saved list of the new pack's last version has none of the files yet.
#[tokio::test]
async fn an_old_list_does_not_decide_what_is_dropped() {
    let site = Site::start().await;
    let player = Player::new(&site);
    site.publish(&[("core", "1", &[SOUND, BOSS, THEME]), ("mode-ff2", "1", &[NEW_BOSS])]);
    player.install("core").await.expect("first install");
    fetch_manifest(&player.state, "mode-ff2").await.expect("saved");
    site.publish(&[("core", "2", &[SOUND]), ("mode-ff2", "2", &[BOSS, THEME, NEW_BOSS])]);
    site.lose("/api/content/packs/mode-ff2/", usize::MAX);
    assert!(player.install("core").await.is_err_and(|e| e.is_unreachable()));
    assert!(player.has("custom/titan-core/models/freak_fortress/boss.mdl"));

    site.lose("", 0);
    assert_eq!(player.install("core").await.expect("retry").moved.len(), 1);
    assert!(player.has("custom/titan-mode-ff2/models/freak_fortress/boss.mdl"));
}

#[tokio::test]
async fn an_uninstalled_pack_does_not_come_back() {
    let site = Site::start().await;
    let player = split(&site).await;
    set_uninstalled(&player.state, "mode-ff2", true).await.expect("uninstalled earlier");
    assert!(player.install("core").await.expect("update").moved.is_empty());
    assert!(!player.has("custom/titan-mode-ff2/models/freak_fortress/boss.mdl"));

    player.install("mode-ff2").await.expect("installed by hand");
    assert!(player.state.settings.read().await.uninstalled_packs.is_empty());
}

#[tokio::test]
async fn players_without_the_files_do_not_get_the_pack() {
    let site = Site::start().await;
    let player = Player::new(&site);
    site.publish(&[("core", "2", &[SOUND]), ("mode-ff2", "1", &[BOSS, THEME])]);
    assert!(player.install("core").await.expect("first install").moved.is_empty());
    site.publish(&[("core", "3", &[SOUND, ("sound/ui/new.wav", "new")]), ("mode-ff2", "1", &[BOSS, THEME])]);
    assert!(player.install("core").await.expect("update").moved.is_empty());
    assert!(!player.dir.path().join("tf/custom/titan-mode-ff2").exists());
}

#[tokio::test]
async fn a_disabled_pack_stays_disabled_when_it_is_split() {
    let site = Site::start().await;
    let player = split(&site).await;
    let tf2 = player.state.tf2().await.expect("tf2");
    std::fs::create_dir_all(tf2.disabled_dir()).expect("mkdir");
    std::fs::rename(tf2.custom_dir.join("titan-core"), tf2.disabled_dir().join("titan-core")).expect("disable");
    assert_eq!(player.install("core").await.expect("update").moved.len(), 1);
    assert!(tf2.disabled_dir().join("titan-mode-ff2/models/freak_fortress/boss.mdl").is_file());
    assert!(!Path::new(&tf2.custom_dir.join("titan-mode-ff2")).exists());
}
