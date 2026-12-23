//! The install queue behind Install all and Update all, and the update of
//! outdated packs (`auto_update.rs`, #1101). Both run here, not in the page: the page
//! is unloaded while the window is in the tray or TF2 runs (`unload.rs`), and
//! a download keeps going without it.
//!
//! The page shows the queue (`content://queue`) and each result
//! (`content://installed`). A result that ends while no page is loaded waits
//! for the next one, which asks [`install_queue`] when it starts, with the
//! progress of every running pack ([`content_progress`]).

use std::collections::{BTreeMap, BTreeSet, VecDeque};
use std::sync::Mutex;

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, Runtime, State};

pub use super::auto_update::spawn_auto_update;
use super::manifest::{is_valid_key, InstallMode};
use super::moved::MovedPack;
use super::{install_pack, InstallReport, Phase, ProgressEvent, EVENT_PROGRESS};
use crate::error::{AppError, AppResult};
use crate::state::AppState;

/// The packs waiting and the one installing ([`QueueView`]).
pub const EVENT_QUEUE: &str = "content://queue";
/// A queued pack finished ([`Outcome`]).
pub const EVENT_INSTALLED: &str = "content://installed";
/// Results kept for a page that is not loaded; older ones are dropped.
const MISSED_MAX: usize = 20;

/// Latest progress of each pack whose job is running.
static BOARD: Mutex<BTreeMap<String, ProgressEvent>> = Mutex::new(BTreeMap::new());

/// Sends a pack's progress to the page and keeps it for a page loaded later.
pub(super) fn emit<R: Runtime>(app: &AppHandle<R>, event: ProgressEvent) {
    record(&event);
    if let Err(e) = app.emit(EVENT_PROGRESS, event) {
        log::debug!("progress emit failed: {e}");
    }
}

fn record(event: &ProgressEvent) {
    let mut board = BOARD.lock().unwrap_or_else(|e| e.into_inner());
    if matches!(event.phase, Phase::Done | Phase::Cancelled | Phase::Failed) {
        board.remove(&event.key);
    } else {
        board.insert(event.key.clone(), event.clone());
    }
}

/// The last progress of every pack being installed, verified or repaired.
#[tauri::command]
pub fn content_progress() -> Vec<ProgressEvent> {
    BOARD.lock().unwrap_or_else(|e| e.into_inner()).values().cloned().collect()
}

/// A pack in the queue; `auto` holds its name when auto-update put it there.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct Item {
    pub key: String,
    pub auto: Option<String>,
}

/// How a queued pack ended, for the page's toast.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Outcome {
    pub key: String,
    /// The pack's name when auto-update installed it (it says "updated").
    pub auto_name: Option<String>,
    pub ok: bool,
    pub moved: Vec<MovedPack>,
    /// The error's code (`CANCELLED`, `GAME_RUNNING`, ...) and words.
    pub code: Option<String>,
    pub message: Option<String>,
}

impl Outcome {
    fn of(item: &Item, result: &AppResult<InstallReport>) -> Self {
        let (ok, moved, code, message) = match result {
            Ok(report) => (true, report.moved.clone(), None, None),
            Err(e) => (false, Vec::new(), Some(e.code().to_owned()), Some(e.friendly())),
        };
        Self {
            key: item.key.clone(),
            auto_name: item.auto.clone(),
            ok,
            moved,
            code,
            message,
        }
    }
}

/// What the page shows of the queue.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QueueView {
    /// Waiting, in order; not the one installing.
    pub queued: Vec<String>,
    pub running: Option<String>,
}

/// The queue's state; the logic is plain so it can be tested.
#[derive(Debug, Default)]
struct Lane {
    waiting: VecDeque<Item>,
    running: Option<String>,
    draining: bool,
    /// A page is loaded and listening.
    page: bool,
    missed: Vec<Outcome>,
    /// Packs whose install the player stopped: auto-update leaves them alone
    /// until TF2 has closed once more or the player installs them.
    declined: BTreeSet<String>,
}

impl Lane {
    /// Adds the packs not already waiting or installing; true when a drain
    /// must start.
    fn push(&mut self, items: impl IntoIterator<Item = Item>) -> bool {
        for item in items {
            if item.auto.is_none() {
                self.declined.remove(&item.key);
            } else if self.declined.contains(&item.key) {
                continue;
            }
            let known = self.running.as_deref() == Some(item.key.as_str()) || self.waiting.iter().any(|w| w.key == item.key);
            if !known {
                self.waiting.push_back(item);
            }
        }
        if self.draining || self.waiting.is_empty() {
            return false;
        }
        self.draining = true;
        true
    }

    /// The player takes waiting packs out: all, or the given ones.
    fn drop_waiting(&mut self, keys: Option<&[String]>) {
        let (dropped, kept): (VecDeque<Item>, _) = std::mem::take(&mut self.waiting)
            .into_iter()
            .partition(|item| keys.is_none_or(|keys| keys.contains(&item.key)));
        self.waiting = kept;
        self.declined.extend(dropped.into_iter().map(|item| item.key));
    }

    /// The next pack to install; `None` ends the drain.
    fn next(&mut self) -> Option<Item> {
        let next = self.waiting.pop_front();
        self.running = next.as_ref().map(|item| item.key.clone());
        if next.is_none() {
            self.draining = false;
        }
        next
    }

    /// Whether the result goes to the page now (`true`) or waits for one.
    fn settle(&mut self, outcome: Outcome) -> Option<Outcome> {
        self.running = None;
        if self.page {
            return Some(outcome);
        }
        // Auto-update tries a pack again: only its newest result counts.
        self.missed.retain(|missed| missed.key != outcome.key);
        if self.missed.len() >= MISSED_MAX {
            self.missed.remove(0);
        }
        self.missed.push(outcome);
        None
    }

    fn view(&self) -> QueueView {
        QueueView {
            queued: self.waiting.iter().map(|item| item.key.clone()).collect(),
            running: self.running.clone(),
        }
    }
}

/// Managed state: the one install queue.
#[derive(Default)]
pub struct Queue(Mutex<Lane>);

impl Queue {
    fn lane(&self) -> std::sync::MutexGuard<'_, Lane> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// The page went away (`unload.rs`): results wait for the next one.
    pub fn page_gone(&self) {
        self.lane().page = false;
    }

    /// The player stopped this pack's install.
    pub(super) fn decline(&self, key: &str) {
        self.lane().declined.insert(key.to_owned());
    }

    /// TF2 has closed: stopped updates may be tried again.
    pub(super) fn forget_declined(&self) {
        self.lane().declined.clear();
    }
}

fn announce<R: Runtime>(app: &AppHandle<R>, view: QueueView) {
    if let Err(e) = app.emit(EVENT_QUEUE, view) {
        log::debug!("queue emit failed: {e}");
    }
}

/// Queues `items` and starts installing if nothing was.
pub(super) fn push<R: Runtime>(app: &AppHandle<R>, items: Vec<Item>) -> QueueView {
    let queue = app.state::<Queue>();
    let (start, view) = {
        let mut lane = queue.lane();
        let start = lane.push(items);
        (start, lane.view())
    };
    announce(app, view.clone());
    if start {
        let app = app.clone();
        tauri::async_runtime::spawn(async move { drain(app).await });
    }
    view
}

/// Installs the queued packs one after another.
async fn drain<R: Runtime>(app: AppHandle<R>) {
    let queue = app.state::<Queue>();
    let state = app.state::<AppState>();
    loop {
        let (item, view) = {
            let mut lane = queue.lane();
            (lane.next(), lane.view())
        };
        announce(&app, view);
        let Some(item) = item else { return };
        let result = install_pack(&app, &state, &item.key, InstallMode::Install).await;
        let outcome = queue.lane().settle(Outcome::of(&item, &result));
        if let Some(outcome) = outcome {
            if let Err(e) = app.emit(EVENT_INSTALLED, outcome) {
                log::debug!("install result emit failed: {e}");
            }
        }
    }
}

/// Install all / Update all: these packs, one at a time, after any queued.
#[tauri::command]
pub fn enqueue_installs(app: AppHandle, keys: Vec<String>) -> AppResult<QueueView> {
    if keys.iter().any(|key| !is_valid_key(key)) {
        return Err(AppError::invalid("invalid pack key"));
    }
    Ok(push(&app, keys.into_iter().map(|key| Item { key, auto: None }).collect()))
}

/// Takes packs that have not started out of the queue (all of them without
/// `keys`); Cancel all then cancels the running one.
#[tauri::command]
pub fn drop_installs(app: AppHandle, queue: State<'_, Queue>, keys: Option<Vec<String>>) -> QueueView {
    let view = {
        let mut lane = queue.lane();
        lane.drop_waiting(keys.as_deref());
        lane.view()
    };
    announce(&app, view.clone());
    view
}

/// The queue for a page that just loaded, and the results it missed.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QueueStart {
    #[serde(flatten)]
    pub view: QueueView,
    pub missed: Vec<Outcome>,
}

/// Asked once by each page as it starts: from now on results go to it.
#[tauri::command]
pub fn install_queue(queue: State<'_, Queue>) -> QueueStart {
    let mut lane = queue.lane();
    lane.page = true;
    QueueStart {
        view: lane.view(),
        missed: std::mem::take(&mut lane.missed),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn item(key: &str) -> Item {
        Item { key: key.into(), auto: None }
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
    fn cancel_all_empties_the_waiting_packs() {
        let mut lane = Lane::default();
        lane.push([item("core"), item("maps"), item("hud")]);
        lane.next();
        lane.drop_waiting(None);
        assert_eq!(lane.view().queued, Vec::<String>::new());
        assert_eq!(lane.view().running.as_deref(), Some("core"));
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
        let auto = |key: &str| Item { key: key.into(), auto: Some(key.into()) };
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
    }

    #[test]
    fn an_outcome_names_auto_updates_and_errors() {
        let auto = Item { key: "core".into(), auto: Some("Titan Core".into()) };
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
}
