//! Outdated Titan packs are updated before TF2 starts (#1442), so a player who
//! presses Play or Join has what the servers have. The auto-update looks every
//! half hour; a pack released since then is caught here.
//!
//! It never keeps anyone from playing: without an answer in time, or when an
//! update fails or is stopped, TF2 starts anyway, and Play pressed again skips
//! what is left. `join.rs` asks for it and starts TF2 afterwards.

use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::{AppHandle, Manager, Runtime};

use super::auto_update::to_queue;
use super::listing::list_titan_packs_in;
use super::manifest::{PackStatus, PackTarget};
use super::queue::{push_first, skip_updates, Item, Queue};
use super::{job_key, local_packs, mods, PackView};
use crate::offline::Reach;
use crate::state::AppState;

/// The page waits 30 seconds for a click on Play or Join (`time-limit.ts`).
/// The player waits too, and the list is one small answer (#2475).
const LOOK_LIMIT: Duration = Duration::from_secs(4);
const TICK: Duration = Duration::from_millis(300);
/// A skipped update gets this long to let go of its files.
const LET_GO: Duration = Duration::from_secs(5);

/// A pack TF2 waits for.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Updating {
    pub key: String,
    pub name: String,
}

/// The packs the newest click still waits for, with that click's number.
static SHOWN: Mutex<Option<(u32, Vec<Updating>)>> = Mutex::new(None);

fn board() -> MutexGuard<'static, Option<(u32, Vec<Updating>)>> {
    SHOWN.lock().unwrap_or_else(PoisonError::into_inner)
}

/// What PLAY says is updating; empty when TF2 waits for nothing.
pub fn shown() -> Vec<Updating> {
    board().as_ref().map(|(_, packs)| packs.clone()).unwrap_or_default()
}

/// Shows what `click` waits for; false once a newer click took over.
fn show(click: u32, packs: &[Updating], newest: fn() -> u32) -> bool {
    let mut board = board();
    if newest() == click {
        *board = (!packs.is_empty()).then(|| (click, packs.to_vec()));
        return true;
    }
    if board.as_ref().is_some_and(|(of, _)| *of == click) {
        *board = None;
    }
    false
}

/// One of Titan's own packs, in TF2, that titan.tf has a newer version of.
fn is_behind(pack: &PackView) -> bool {
    pack.status == PackStatus::Outdated && pack.target == PackTarget::Tf && mods::find(&pack.key).is_none()
}

async fn outdated(app: &AppHandle, state: &AppState) -> Vec<Item> {
    let on = crate::account_settings::settings_ready(app.state::<AppState>())
        .await
        .is_ok_and(|settings| settings.auto_update_content);
    if !on {
        return Vec::new();
    }
    behind(state, &app.state::<Queue>()).await
}

async fn behind(state: &AppState, queue: &Queue) -> Vec<Item> {
    let Ok(tf2) = state.tf2().await else { return Vec::new() };
    // Without a turned on pack there is nothing to ask titan.tf for.
    if local_packs(&tf2).await.iter().all(|(_, disabled)| *disabled) {
        return Vec::new();
    }
    match list_titan_packs_in(state).await {
        Ok(list) if list.offline_reason.is_none() => to_queue(list.packs.into_iter().filter(is_behind), queue),
        _ => Vec::new(),
    }
}

/// The packs that still wait or install, also by their own Update button,
/// which doesn't use the queue.
fn left<R: Runtime>(app: &AppHandle<R>, packs: Vec<Updating>) -> Vec<Updating> {
    let queue = app.state::<Queue>();
    let running = app.state::<AppState>().running_jobs();
    packs.into_iter().filter(|pack| queue.has(&pack.key) || running.contains(&job_key(&pack.key))).collect()
}

/// Looks for outdated packs and puts them at the front of the install queue.
/// Returns those to wait for: none when all is current, the player has
/// auto-update off or stopped these updates, or titan.tf doesn't answer.
pub async fn queue_outdated(app: &AppHandle, state: &AppState) -> Vec<Updating> {
    if !state.settings.read().await.auto_update_content {
        return Vec::new();
    }
    let start = Instant::now();
    let Ok(items) = tokio::time::timeout(LOOK_LIMIT, outdated(app, state)).await else {
        log::warn!("before TF2: no answer about newer packs after {} s", LOOK_LIMIT.as_secs());
        return Vec::new();
    };
    log::info!("before TF2: {} outdated packs, asked for {} ms", items.len(), start.elapsed().as_millis());
    if items.is_empty() {
        return Vec::new();
    }
    let name = |item: &Item| item.auto.clone().unwrap_or_else(|| item.key.clone());
    let packs = items.iter().map(|item| Updating { key: item.key.clone(), name: name(item) }).collect();
    push_first(app, items);
    left(app, packs)
}

/// Waits until each of `packs` is updated, failed or stopped; false when a
/// newer click took over. Updates wait for a lost connection to come back
/// (#2478), the player doesn't: they stop.
pub async fn wait(app: &AppHandle, click: u32, mut packs: Vec<Updating>, newest: fn() -> u32) -> bool {
    let start = Instant::now();
    loop {
        packs = left(app, packs);
        if !show(click, &packs, newest) {
            return false;
        }
        if packs.is_empty() {
            log::info!("#{click}: the updates took {} s", start.elapsed().as_secs());
            return true;
        }
        let state = app.state::<AppState>();
        if state.offline.now().state == Reach::Offline {
            log::info!("#{click}: no connection, {} updates wait until TF2 has closed", packs.len());
            stop(app, &state, packs).await;
            return show(click, &[], newest);
        }
        tokio::time::sleep(TICK).await;
    }
}

/// Stops the updates of `packs`; they come back once TF2 has closed. One the
/// player started goes on.
async fn stop(app: &AppHandle, state: &AppState, packs: Vec<Updating>) {
    let keys: Vec<String> = packs.into_iter().map(|pack| pack.key).collect();
    let Some(key) = skip_updates(app, &keys) else { return };
    let start = Instant::now();
    while app.state::<Queue>().has(&key) && start.elapsed() < LET_GO {
        state.cancel_job(&job_key(&key));
        tokio::time::sleep(TICK).await;
    }
}

/// Play pressed while TF2 waits for updates: they stop, and come back once TF2
/// has closed. False when TF2 waits for none.
pub async fn skip(app: &AppHandle, state: &AppState) -> bool {
    let Some((click, packs)) = board().take() else { return false };
    log::info!("#{click}: the player skips {} updates", packs.len());
    stop(app, state, packs).await;
    true
}

#[cfg(test)]
mod tests {
    use super::super::moved::tests::{Player, Published, Site};
    use super::super::queue::push;
    use super::*;
    use crate::settings::Settings;

    #[tokio::test]
    async fn a_pack_that_loses_its_files_again_is_repaired_once() {
        let site = Site::start().await;
        let player = Player::new(&site);
        let packs: [Published<'_>; 1] = [("core", "1", &[("sound/a.wav", "a"), ("sound/b.wav", "bb")])];
        site.publish_as(&packs, "tf");
        player.install("core").await.expect("install");
        let app = tauri::test::mock_app();
        app.manage(Queue::default());
        app.manage(player.state);
        let (state, queue) = (app.state::<AppState>(), app.state::<Queue>());
        assert!(behind(&state, &queue).await.is_empty());

        let sound = player.dir.path().join("tf/custom/titan-core/sound/a.wav");
        std::fs::remove_file(&sound).expect("damage");
        let items = behind(&state, &queue).await;
        assert!(items.len() == 1 && items[0].repair);
        push(app.handle(), items);
        while queue.has("core") {
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
        assert!(sound.is_file());
        std::fs::remove_file(&sound).expect("damage");
        assert!(behind(&state, &queue).await.is_empty(), "TF2 doesn't wait for it on every click");
    }

    #[test]
    fn tf2_waits_for_an_update_the_player_started() {
        let dir = tempfile::tempdir().expect("tempdir");
        let app = tauri::test::mock_app();
        app.manage(AppState::new(Settings::default(), dir.path().join("settings.json")).expect("state"));
        app.manage(Queue::default());
        let pack = |key: &str| Updating { key: key.into(), name: key.into() };
        let packs = || vec![pack("core"), pack("maps")];
        let state = app.state::<AppState>();
        let job = state.begin_job(&job_key("core")).expect("job");
        assert_eq!(left(app.handle(), packs()), [pack("core")]);
        assert_eq!(skip_updates(app.handle(), &["core".to_owned()]), None, "Play now lets it go on");
        drop(job);
        assert!(left(app.handle(), packs()).is_empty());
    }

    #[test]
    fn only_the_newest_click_shows_what_it_waits_for() {
        let core = [Updating { key: "core".into(), name: "Titan Core".into() }];
        assert!(show(1, &core, || 1));
        assert_eq!(shown(), core);
        assert!(!show(1, &core, || 2), "a newer click took over");
        assert!(shown().is_empty());
        assert!(show(2, &core, || 2));
        assert!(!show(1, &[], || 2));
        assert_eq!(shown(), core, "an older click leaves the newer one's packs");
        assert!(show(2, &[], || 2));
        assert!(shown().is_empty(), "all done");
        let json = serde_json::to_value(&core).expect("json");
        assert_eq!(json, serde_json::json!([{ "key": "core", "name": "Titan Core" }]));
    }
}
