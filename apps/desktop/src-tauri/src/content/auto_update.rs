//! Updates outdated packs by itself when the player has auto-update on
//! (#1442). The launcher sits in the tray for days, so one look at start is
//! not enough: it looks again every [`AUTO_EVERY`] and as soon as TF2 closes,
//! and never while TF2 runs, which has the old files open.
//!
//! Each look first puts back packs whose last update stopped halfway: they
//! are missing from `tf/custom`, so no update would find them.

use std::path::Path;
use std::time::{Duration, Instant};

use tauri::{AppHandle, Manager};

use super::manifest::{is_valid_key, PackStatus};
use super::mods::gamebanana::record::id_of;
use super::queue::{push, Item, Queue};
use super::{job_key, list_content_packs_in, remove_dir_if_exists, PackPaths};
use crate::state::AppState;
use crate::steam::running::tf2_running;

/// While the launcher is open, outdated packs are looked for this often.
const AUTO_EVERY: Duration = Duration::from_secs(30 * 60);
/// Without titan.tf the pack list is asked for again this often.
const AUTO_RETRY: Duration = Duration::from_secs(5 * 60);
/// How soon TF2 closing is noticed (Steam's own note, a registry read).
const TICK: Duration = Duration::from_secs(20);

/// Whether to look at the packs now. `since`: the last look; `reached`: it got
/// the list from titan.tf; `closed`: TF2 ran and has just closed.
fn due(since: Option<Duration>, reached: bool, closed: bool, running: Option<bool>) -> bool {
    let wait = if reached { AUTO_EVERY } else { AUTO_RETRY };
    match running {
        Some(true) => false,
        Some(false) => closed || since.is_none_or(|since| since >= wait),
        // Steam doesn't say (a Mac), so TF2 may be open: only at start, until
        // that look got its list.
        None => since.is_none_or(|since| !reached && since >= wait),
    }
}

/// Installed packs titan.tf has a newer version of; `None` when it can't be
/// reached.
async fn outdated(state: &AppState) -> Option<Vec<Item>> {
    let list = list_content_packs_in(state).await.ok()?;
    if list.offline_reason.is_some() {
        return None;
    }
    let packs = list.packs.into_iter().filter(|pack| pack.status == PackStatus::Outdated);
    Some(packs.map(|pack| Item { key: pack.key, auto: Some(pack.name) }).collect())
}

/// Packs with a copy of their last version set aside by a swap. Mods from
/// GameBanana have folders of another name and look after their own.
fn set_aside(staging: &Path) -> Vec<String> {
    let Ok(entries) = std::fs::read_dir(staging) else { return Vec::new() };
    entries
        .filter_map(Result::ok)
        .filter_map(|entry| Some(entry.file_name().to_str()?.strip_suffix(".old")?.to_owned()))
        .filter(|key| is_valid_key(key) && id_of(key).is_none())
        .collect()
}

/// Puts back every pack whose update stopped between its two renames, and
/// drops set-aside copies of packs that are in place.
async fn put_back(state: &AppState) {
    let Ok(tf2) = state.tf2().await else { return };
    let staging = tf2.packs_staging_dir();
    let keys = tokio::task::spawn_blocking(move || set_aside(&staging)).await.unwrap_or_default();
    for key in keys {
        // Busy: an update is swapping it right now.
        let Ok(_guard) = state.begin_job(&job_key(&key)) else { continue };
        let paths = PackPaths::new(&tf2, &key);
        let mut done = paths.recover().await;
        if done.is_ok() && paths.current().0.is_dir() {
            done = remove_dir_if_exists(&paths.old).await;
        }
        if let Err(e) = done {
            log::warn!("content {key}: its last version is still set aside: {e}");
        }
    }
}

/// Looks for outdated packs for as long as the launcher is open. The account's
/// settings come first, so a switch turned off on titan.tf counts.
pub fn spawn_auto_update(app: &AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let state = app.state::<AppState>();
        let (mut last, mut reached, mut played) = (None::<Instant>, true, false);
        loop {
            let running = tokio::task::spawn_blocking(tf2_running).await.ok().flatten();
            let closed = played && running == Some(false);
            if closed {
                app.state::<Queue>().forget_declined();
            }
            if due(last.map(|at| at.elapsed()), reached, closed, running) {
                put_back(&state).await;
                let on = crate::account_settings::settings_ready(app.state::<AppState>())
                    .await
                    .is_ok_and(|settings| settings.auto_update_content);
                // Off leaves `last` alone: turning it on is noticed at the next tick.
                if on {
                    let items = outdated(&state).await;
                    reached = items.is_some();
                    last = Some(Instant::now());
                    if let Some(items) = items.filter(|items| !items.is_empty()) {
                        log::info!("auto-update: {} outdated packs", items.len());
                        push(&app, items);
                    }
                }
            }
            // A lost note is not a closed game.
            played = running.unwrap_or(played);
            tokio::select! {
                () = tokio::time::sleep(TICK) => {}
                () = state.offline.back_online(), if !reached => last = None,
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn packs_are_looked_at_again_while_the_launcher_stays_open() {
        let closed = Some(false);
        assert!(due(None, true, false, closed), "at start");
        assert!(!due(Some(AUTO_RETRY), true, false, closed));
        assert!(due(Some(AUTO_EVERY), true, false, closed), "every half hour");
        assert!(due(Some(AUTO_RETRY), false, false, closed), "sooner after an offline look");
        assert!(due(Some(Duration::ZERO), true, true, closed), "TF2 just closed");
    }

    #[test]
    fn never_while_tf2_runs() {
        assert!(!due(None, true, false, Some(true)));
        assert!(!due(Some(AUTO_EVERY), false, false, Some(true)));
    }

    #[test]
    fn only_at_start_when_steam_does_not_say() {
        assert!(due(None, true, false, None));
        assert!(due(Some(AUTO_RETRY), false, false, None), "the start had no internet");
        assert!(!due(Some(AUTO_EVERY), true, false, None), "TF2 may be open");
    }

    #[test]
    fn finds_the_packs_a_swap_set_aside() {
        let dir = tempfile::tempdir().expect("tempdir");
        for name in ["core.old", "maps-cp", "gamebanana-123.old", "Not a key.old"] {
            std::fs::create_dir(dir.path().join(name)).expect("mkdir");
        }
        assert_eq!(set_aside(dir.path()), ["core"]);
        assert!(set_aside(&dir.path().join("missing")).is_empty());
    }
}
