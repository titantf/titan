use std::sync::Arc;

use tauri::Listener;

use super::*;
use crate::content::moved::tests::{Player, Site};
use crate::content::uninstall::uninstall;

fn item(key: &str) -> Item {
    Item::new(key)
}

fn fresh(key: &str) -> Item {
    Item { fresh: true, ..item(key) }
}

fn done(key: &str) -> Outcome {
    Outcome::of(&item(key), &Err(AppError::Cancelled))
}

#[test]
fn the_queue_installs_each_pack_once_in_order() {
    let mut lane = Lane::default();
    assert!(lane.push([item("core"), item("maps")]), "the first push starts the drain");
    assert!(!lane.push([item("maps"), item("hud")]), "a running drain takes new packs along");
    assert_eq!(lane.view().queued, ["core", "maps", "hud"]);
    assert_eq!(lane.next(), Some(item("core")));
    assert!(!lane.push([item("core")]), "the running pack is not queued again");
    assert_eq!(lane.view(), QueueView { queued: vec!["maps".into(), "hud".into()], running: Some("core".into()) });
    lane.drop_waiting(Some(&["maps".to_owned()][..]));
    assert_eq!(lane.next(), Some(item("hud")));
    assert_eq!(lane.next(), None);
    assert!(!lane.draining);
    assert!(lane.push([item("core")]), "a new push after the drain starts another");
}

#[test]
fn a_fresh_copy_comes_once_and_instead_of_a_plain_install() {
    let auto = Item { auto: Some("HUD".into()), ..item("hud") };
    let mut lane = Lane::default();
    lane.push([item("core"), item("maps"), auto]);
    lane.next();
    lane.push([fresh("core"), fresh("hud"), fresh("maps")]);
    lane.push([fresh("core"), item("hud"), item("maps")]);
    assert_eq!(lane.waiting, [fresh("maps"), fresh("hud"), fresh("core")], "the running install isn't a fresh one");
    lane.settle(done("core"));
    lane.next();
    lane.push([fresh("maps"), item("maps")]);
    assert_eq!(lane.view().queued, ["hud", "core"], "that copy is on its way");
}

#[test]
fn cancel_all_empties_the_waiting_packs() {
    let mut lane = Lane::default();
    lane.push([item("core"), item("maps"), item("hud")]);
    lane.next();
    lane.drop_waiting(None);
    assert_eq!(lane.view().queued, Vec::<String>::new());
    assert_eq!(lane.view().running.as_deref(), Some("core"));
}

/// Update all, then an uninstall of a pack that still waits (#3780).
#[tokio::test]
async fn a_waiting_pack_that_is_uninstalled_is_not_installed() {
    let site = Site::start().await;
    let Player { dir, state, .. } = Player::new(&site);
    let app = tauri::test::mock_app();
    app.manage(state);
    app.manage(Queue::default());
    let app = app.handle();
    let (state, queue) = (app.state::<AppState>(), app.state::<Queue>());
    let packs = [("core", "1", &[("a.txt", "a")]), ("hud", "1", &[("b.txt", "b")]), ("maps", "1", &[("c.txt", "c")])];
    site.publish_as(&packs.map(|(key, version, files)| (key, version, &files[..])), "tf");
    install_pack(app, &state, "hud", InstallMode::Install).await.expect("install");

    queue.lane().push([item("core"), item("hud"), item("maps")]);
    let shown = Arc::new(Mutex::new(Vec::new()));
    let seen = Arc::clone(&shown);
    app.listen(EVENT_QUEUE, move |event| seen.lock().expect("lock").push(event.payload().to_owned()));
    uninstall(app, &state, "hud").await.expect("uninstall");
    assert_eq!(*shown.lock().expect("lock"), [r#"{"queued":["core","maps"],"running":null}"#]);

    drain(app.clone()).await;
    let custom = dir.path().join("tf/custom");
    assert!(custom.join("titan-core/a.txt").is_file() && custom.join("titan-maps/c.txt").is_file());
    assert!(!custom.join("titan-hud").exists());
    assert_eq!(state.settings.read().await.uninstalled_packs, ["hud"]);
}

/// Update all, then a backup before the first pack began (#5282).
#[tokio::test]
async fn packs_the_player_queued_wait_for_a_backup() {
    let site = Site::start().await;
    let Player { dir, state, .. } = Player::new(&site);
    let app = tauri::test::mock_app();
    app.manage(state);
    app.manage(Queue::default());
    let app = app.handle();
    let (state, queue) = (app.state::<AppState>(), app.state::<Queue>());
    site.publish_as(&[("core", "1", &[("a.txt", "a")])], "tf");
    let file = dir.path().join("tf/custom/titan-core/a.txt");

    let backup = state.begin_job(JOB_BACKUP).expect("backup");
    queue.lane().push([Item { auto: Some("Core".into()), ..item("core") }]);
    drain(app.clone()).await;
    assert!(!file.exists() && queue.lane().view().queued.is_empty(), "auto-update comes again by itself");

    queue.lane().push([item("core")]);
    let waits = tokio::time::timeout(Duration::from_millis(200), drain(app.clone())).await;
    assert!(waits.is_err(), "the drain waits");
    assert_eq!(queue.lane().view(), QueueView { queued: vec!["core".into()], running: None });
    drop(backup);
    drain(app.clone()).await;
    assert!(file.is_file());
}

/// The old DLC was moved away: its packs come into new folders (#5649).
#[tokio::test]
async fn a_fresh_copy_leaves_nothing_of_the_old_folder_and_waits_for_the_packs_own_job() {
    let site = Site::start().await;
    let Player { dir, state, .. } = Player::new(&site);
    let app = tauri::test::mock_app();
    app.manage(state);
    app.manage(Queue::default());
    let app = app.handle();
    let (state, queue) = (app.state::<AppState>(), app.state::<Queue>());
    site.publish_as(&[("core", "1", &[("a.txt", "a")])], "tf");
    install_pack(app, &state, "core", InstallMode::Install).await.expect("install");
    let core = dir.path().join("tf/custom/titan-core");
    std::fs::write(core.join("left-behind.txt"), "old").expect("write");
    queue.lane().page = true;
    let told = Arc::new(Mutex::new(Vec::new()));
    let seen = Arc::clone(&told);
    app.listen(EVENT_INSTALLED, move |event| {
        let outcome: serde_json::Value = serde_json::from_str(event.payload()).expect("json");
        seen.lock().expect("lock").push((outcome["ok"].clone(), outcome["fresh"].clone()));
    });

    let own = state.begin_job(&job_key("core")).expect("job");
    queue.lane().push([fresh("core")]);
    let waits = tokio::time::timeout(Duration::from_millis(200), drain(app.clone())).await;
    assert!(waits.is_err(), "the drain waits for the pack's own Verify");
    drop(own);
    drain(app.clone()).await;
    assert!(core.join("a.txt").is_file() && !core.join("left-behind.txt").exists());
    assert_eq!(*told.lock().expect("lock"), [(true.into(), true.into())]);
}

/// Auto-update looked at the packs before the uninstall and queues them after.
#[tokio::test]
async fn auto_update_leaves_a_pack_uninstalled_meanwhile() {
    let site = Site::start().await;
    let Player { dir, state, .. } = Player::new(&site);
    let app = tauri::test::mock_app();
    app.manage(state);
    app.manage(Queue::default());
    let app = app.handle();
    let (state, queue) = (app.state::<AppState>(), app.state::<Queue>());
    site.publish_as(&[("hud", "1", &[("b.txt", "b")])], "tf");
    install_pack(app, &state, "hud", InstallMode::Install).await.expect("install");
    uninstall(app, &state, "hud").await.expect("uninstall");

    let file = dir.path().join("tf/custom/titan-hud/b.txt");
    queue.lane().push([Item { auto: Some("HUD".into()), ..item("hud") }]);
    drain(app.clone()).await;
    assert!(!file.exists());
    assert_eq!(state.settings.read().await.uninstalled_packs, ["hud"]);
    queue.lane().push([item("hud")]);
    drain(app.clone()).await;
    assert!(file.is_file(), "the player asked for it");

    // Put back by hand: updated again.
    crate::content::moved::set_uninstalled(&state, "hud", true).await.expect("settings");
    assert!(!is_uninstalled(&state, "hud").await);
}

#[test]
fn a_direct_result_goes_to_the_next_page_only() {
    let mut lane = Lane { page: true, pages: 1, ..Lane::default() };
    assert_eq!(lane.settle_direct(1, done("core")), None);
    assert!(lane.missed.is_empty(), "the command answers its own page");
    lane.page = false;
    assert_eq!(lane.settle_direct(1, done("core")), None);
    assert_eq!(lane.missed.len(), 1, "it waits for the next page");
    lane.page = true;
    lane.pages = 2;
    assert_eq!(lane.settle_direct(1, done("maps")).map(|o| o.key), Some("maps".into()), "the next page is there");
}

#[test]
fn an_outcome_says_what_verify_found() {
    let report = VerifyReport {
        key: "core".into(),
        ok: false,
        checked: 2,
        missing: vec!["a.txt".into()],
        corrupted: Vec::new(),
        extra: Vec::new(),
    };
    let found = Outcome::verified("core", &Ok(report));
    assert!(found.ok && found.code.is_none(), "Verify itself did not fail");
    assert_eq!(serde_json::to_value(&found).expect("json")["verified"]["missing"][0], "a.txt");
    let failed = Outcome::verified("core", &Err(AppError::Cancelled));
    assert_eq!((failed.ok, failed.code.as_deref(), failed.verified), (false, Some("CANCELLED"), None));
}

#[test]
fn results_wait_for_a_page() {
    let mut lane = Lane::default();
    assert_eq!(lane.settle(done("core")), None, "no page loaded");
    lane.page = true;
    assert_eq!(lane.settle(done("maps")).map(|o| o.key), Some("maps".into()));
    assert_eq!(lane.missed.len(), 1);
    lane.page = false;
    for i in 0..MISSED_MAX + 5 {
        lane.settle(done(&format!("p{i}")));
    }
    assert_eq!(lane.missed.len(), MISSED_MAX);
    assert_eq!(lane.missed.last().map(|o| o.key.as_str()), Some("p24"));
    lane.settle(done("p23"));
    assert_eq!(lane.missed.len(), MISSED_MAX, "a pack's newest result replaces its older one");
    assert_eq!(lane.missed.last().map(|o| o.key.as_str()), Some("p23"));
}

#[test]
fn auto_update_leaves_stopped_packs_alone() {
    let auto = |key: &str| Item { auto: Some(key.into()), ..item(key) };
    let queue = Queue::default();
    queue.lane().push([auto("core"), auto("maps"), auto("hud")]);
    queue.lane().next();
    queue.decline("core");
    queue.lane().drop_waiting(Some(&["maps".to_owned()][..]));
    assert_eq!(queue.lane().next(), Some(auto("hud")));
    queue.lane().settle(done("hud"));
    queue.lane().push([auto("core"), auto("maps")]);
    assert_eq!(queue.lane().view().queued, Vec::<String>::new());
    queue.lane().push([item("core")]);
    assert_eq!(queue.lane().view().queued, ["core"], "the player asked for it");
    queue.forget_declined();
    queue.lane().push([auto("maps")]);
    assert_eq!(queue.lane().view().queued, ["core", "maps"]);
    queue.decline("voice");
    queue.allow("voice");
    queue.lane().push([auto("voice")]);
    assert_eq!(queue.lane().view().queued, ["core", "maps", "voice"], "installed by its own button");
}

#[test]
fn packs_tf2_waits_for_go_first_and_can_be_skipped() {
    let auto = |key: &str| Item { auto: Some(key.into()), ..item(key) };
    let mut lane = Lane::default();
    assert!(lane.push([item("maps"), item("hud"), item("core")]));
    lane.next();
    assert!(!lane.push_first(vec![auto("core"), auto("sounds")]), "the drain runs already");
    assert_eq!(lane.view().queued, ["core", "sounds", "hud"]);
    assert!(lane.has("maps") && lane.has("sounds") && !lane.has("voice"));
    let keys = ["core".to_owned(), "sounds".to_owned()];
    assert_eq!(lane.skip(&keys), None, "the player's own install goes on");
    assert_eq!(lane.view().queued, ["core", "hud"], "the player asked for core too");
    lane.push_first(vec![auto("voice")]);
    assert_eq!(lane.next(), Some(auto("voice")));
    assert_eq!(lane.skip(&["voice".to_owned()]).as_deref(), Some("voice"));
    lane.settle(done("voice"));
    lane.push_first(vec![auto("sounds"), auto("voice")]);
    assert!(!lane.has("sounds") && !lane.has("voice"), "skipped until TF2 has closed");
}

#[test]
fn an_outcome_names_auto_updates_and_errors() {
    let auto = Item { auto: Some("Titan Core".into()), ..item("core") };
    let failed = Outcome::of(&auto, &Err(AppError::GameRunning));
    assert!(!failed.ok);
    assert_eq!(failed.code.as_deref(), Some("GAME_RUNNING"));
    let json = serde_json::to_value(&failed).expect("json");
    assert_eq!(json["autoName"], "Titan Core");
}

#[test]
fn the_board_keeps_only_running_packs() {
    let mut event = ProgressEvent::new("board-test", Phase::Downloading);
    record(&event);
    assert!(content_progress().iter().any(|e| e.key == "board-test"));
    event.phase = Phase::Done;
    record(&event);
    assert!(!content_progress().iter().any(|e| e.key == "board-test"));
}
