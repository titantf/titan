//! The install queue behind Install all and Update all, and the update of
//! outdated packs (`auto_update.rs`, #1101). Both run here, not in the page: the page
//! is unloaded while the window is in the tray or TF2 runs (`unload.rs`), and
//! a download keeps going without it.
//!
//! The page shows the queue (`content://queue`) and each result
//! (`content://installed`). A result that ends while no page is loaded waits
//! for the next one, which asks [`install_queue`] when it starts, with the
//! progress of every running pack ([`content_progress`]). So does the result of
//! a pack's own Install, Repair or Verify whose page went away meanwhile, and
//! what a mod, a sound or a backup has to tell ([`late`]).

pub mod late;

use std::collections::{BTreeMap, BTreeSet, VecDeque};
use std::sync::Mutex;
use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, Runtime, State};

pub use super::auto_update::spawn_auto_update;
use self::late::Late;
use super::manifest::{is_valid_key, InstallMode};
use super::moved::MovedPack;
pub use super::report::spawn_report;
use super::{install_pack, job_key, InstallReport, PackPaths, Phase, ProgressEvent, VerifyReport, EVENT_PROGRESS};
use crate::custom::backup::running::{self, BackupProgress};
use crate::error::{AppError, AppResult};
use crate::state::{AppState, JOB_BACKUP};

/// The packs waiting and the one installing ([`QueueView`]).
pub const EVENT_QUEUE: &str = "content://queue";
/// A queued pack finished ([`Outcome`]).
pub const EVENT_INSTALLED: &str = "content://installed";
/// Results kept for a page that is not loaded; older ones are dropped.
const MISSED_MAX: usize = 20;
/// How often the queue looks whether a backup or restore is done.
const BACKUP_LOOK: Duration = Duration::from_secs(1);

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
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub(super) struct Item {
    pub key: String,
    pub auto: Option<String>,
    /// Auto-update found it damaged, not older (`damage.rs`).
    pub repair: bool,
    /// Downloaded into a new folder, with nothing of the old one: Titan content
    /// after the old DLC was moved away (#5649).
    pub fresh: bool,
}

impl Item {
    pub fn new(key: impl Into<String>) -> Self {
        Self { key: key.into(), ..Self::default() }
    }
}

/// How a pack ended, for the page's toast.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Outcome {
    pub key: String,
    /// The pack's name when auto-update installed it (it says "updated").
    pub auto_name: Option<String>,
    pub ok: bool,
    /// See [`Item::fresh`].
    pub fresh: bool,
    pub moved: Vec<MovedPack>,
    /// See [`InstallReport::saved_edits`].
    pub saved_edits: u64,
    /// The error's code (`CANCELLED`, `GAME_RUNNING`, ...) and words.
    pub code: Option<String>,
    pub message: Option<String>,
    /// What Verify found; `None` for an install.
    pub verified: Option<VerifyReport>,
}

impl Outcome {
    pub(super) fn of(item: &Item, result: &AppResult<InstallReport>) -> Self {
        let report = result.as_ref().ok();
        Self {
            auto_name: item.auto.clone(),
            fresh: item.fresh,
            moved: report.map(|report| report.moved.clone()).unwrap_or_default(),
            saved_edits: report.map_or(0, |report| report.saved_edits),
            ..Self::ended(&item.key, result.as_ref().err())
        }
    }

    pub(super) fn verified(key: &str, result: &AppResult<VerifyReport>) -> Self {
        Self { verified: result.as_ref().ok().cloned(), ..Self::ended(key, result.as_ref().err()) }
    }

    fn ended(key: &str, error: Option<&AppError>) -> Self {
        Self {
            key: key.to_owned(),
            auto_name: None,
            ok: error.is_none(),
            fresh: false,
            moved: Vec::new(),
            saved_edits: 0,
            code: error.map(|e| e.code().to_owned()),
            message: error.map(AppError::friendly),
            verified: None,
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
    running: Option<Item>,
    draining: bool,
    /// A page is loaded and listening.
    page: bool,
    /// The pages loaded so far, so a command knows whether its own is there.
    pages: u64,
    missed: Vec<Outcome>,
    late: Vec<Late>,
    /// Packs whose install the player stopped: auto-update leaves them alone
    /// until TF2 has closed once more or the player installs them.
    declined: BTreeSet<String>,
    /// Packs auto-update has repaired. A repair that failed doesn't count.
    repaired: BTreeSet<String>,
}

impl Lane {
    /// Adds the packs not already waiting or installing; true when a drain
    /// must start. A fresh copy takes the place of the pack's waiting install,
    /// and comes after one that has begun.
    fn push(&mut self, items: impl IntoIterator<Item = Item>) -> bool {
        for item in items {
            if item.auto.is_none() {
                self.declined.remove(&item.key);
            } else if self.declined.contains(&item.key) {
                continue;
            }
            if let Some(there) = self.waiting.iter_mut().find(|there| there.key == item.key) {
                if item.fresh {
                    *there = item;
                }
            } else if !self.running.as_ref().is_some_and(|now| now.key == item.key && (now.fresh || !item.fresh)) {
                self.waiting.push_back(item);
            }
        }
        if self.draining || self.waiting.is_empty() {
            return false;
        }
        self.draining = true;
        true
    }

    /// Like [`Lane::push`], at the front: TF2 waits for these packs.
    fn push_first(&mut self, items: Vec<Item>) -> bool {
        let keys: Vec<String> = items.iter().map(|item| item.key.clone()).collect();
        let start = self.push(items);
        let (first, rest): (VecDeque<Item>, VecDeque<Item>) =
            std::mem::take(&mut self.waiting).into_iter().partition(|item| keys.contains(&item.key));
        self.waiting = first;
        self.waiting.extend(rest);
        start
    }

    /// Whether the pack waits or installs.
    fn has(&self, key: &str) -> bool {
        self.running.iter().chain(&self.waiting).any(|item| item.key == key)
    }

    /// Takes auto-update's own packs among `keys` out. Returns the one that is
    /// installing, which must be cancelled; an install the player asked for
    /// goes on. Like a pack the player stopped, they wait until TF2 has closed.
    fn skip(&mut self, keys: &[String]) -> Option<String> {
        let ours = |item: &Item| item.auto.is_some() && keys.contains(&item.key);
        let waiting: Vec<String> = self.waiting.iter().filter(|item| ours(item)).map(|item| item.key.clone()).collect();
        self.drop_waiting(Some(&waiting));
        let installing = self.running.as_ref().filter(|item| ours(item)).map(|item| item.key.clone());
        self.declined.extend(installing.clone());
        installing
    }

    /// The player takes waiting packs out: all, or the given ones.
    fn drop_waiting(&mut self, keys: Option<&[String]>) {
        let (dropped, kept): (VecDeque<Item>, _) = std::mem::take(&mut self.waiting)
            .into_iter()
            .partition(|item| keys.is_none_or(|keys| keys.contains(&item.key)));
        self.waiting = kept;
        self.declined.extend(dropped.into_iter().map(|item| item.key));
    }

    /// A backup or restore has the same files, so no pack installs beside it.
    /// Those the player asked for wait for it (#5282); auto-update's own come
    /// again by themselves, and TF2 may be waiting for them. A fresh copy also
    /// waits for the pack's own Install or Verify.
    fn waits_for(&self, jobs: &[String]) -> bool {
        self.waiting.front().filter(|item| item.auto.is_none()).is_some_and(|item| {
            let own = item.fresh.then(|| job_key(&item.key));
            jobs.iter().any(|job| job == JOB_BACKUP || Some(job) == own.as_ref())
        })
    }

    /// The next pack to install; `None` ends the drain.
    fn next(&mut self) -> Option<Item> {
        let next = self.waiting.pop_front();
        self.running.clone_from(&next);
        if next.is_none() {
            self.draining = false;
        }
        next
    }

    /// Whether the result goes to the page now (`true`) or waits for one.
    fn settle(&mut self, outcome: Outcome) -> Option<Outcome> {
        let repaired = self.running.take().filter(|item| item.repair && outcome.ok);
        self.repaired.extend(repaired.map(|item| item.key));
        self.deliver(outcome)
    }

    /// The result of a pack's own button, pressed on page `asked_by`: the
    /// command's answer tells that page, so only a later one needs this.
    fn settle_direct(&mut self, asked_by: u64, outcome: Outcome) -> Option<Outcome> {
        if self.page && self.pages == asked_by {
            return None;
        }
        self.deliver(outcome)
    }

    fn deliver(&mut self, outcome: Outcome) -> Option<Outcome> {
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
            running: self.running.as_ref().map(|item| item.key.clone()),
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

    /// Whether the pack waits or installs.
    pub(super) fn has(&self, key: &str) -> bool {
        self.lane().has(key)
    }

    /// Whether auto-update repaired this pack since the launcher started.
    pub(super) fn was_repaired(&self, key: &str) -> bool {
        self.lane().repaired.contains(key)
    }

    /// The player stopped this pack's install.
    pub(super) fn decline(&self, key: &str) {
        self.lane().declined.insert(key.to_owned());
    }

    /// The player installs this pack: auto-update looks after it again.
    pub(super) fn allow(&self, key: &str) {
        self.lane().declined.remove(key);
    }

    /// The page a command comes from ([`tell_next_page`]).
    pub(super) fn page(&self) -> u64 {
        self.lane().pages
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
    add(app, |lane| lane.push(items))
}

/// Queues `items` before all others ([`super::before_play`]).
pub(super) fn push_first<R: Runtime>(app: &AppHandle<R>, items: Vec<Item>) -> QueueView {
    add(app, |lane| lane.push_first(items))
}

fn add<R: Runtime>(app: &AppHandle<R>, put: impl FnOnce(&mut Lane) -> bool) -> QueueView {
    let queue = app.state::<Queue>();
    let (start, view) = {
        let mut lane = queue.lane();
        let start = put(&mut lane);
        (start, lane.view())
    };
    announce(app, view.clone());
    if start {
        let app = app.clone();
        tauri::async_runtime::spawn(async move { drain(app).await });
    }
    view
}

/// Takes auto-update's own packs among `keys` out of the queue; the one that
/// is installing is returned, to be cancelled.
pub(super) fn skip_updates<R: Runtime>(app: &AppHandle<R>, keys: &[String]) -> Option<String> {
    let queue = app.state::<Queue>();
    let (installing, view) = {
        let mut lane = queue.lane();
        (lane.skip(keys), lane.view())
    };
    announce(app, view);
    installing
}

/// Takes waiting packs out of the queue (all of them without `keys`) and shows
/// the page what is left.
pub(super) fn drop_waiting<R: Runtime>(app: &AppHandle<R>, keys: Option<&[String]>) -> QueueView {
    let queue = app.state::<Queue>();
    let view = {
        let mut lane = queue.lane();
        lane.drop_waiting(keys);
        lane.view()
    };
    announce(app, view.clone());
    view
}

/// Tells how a pack ended, unless the result waits for a page.
fn tell<R: Runtime>(app: &AppHandle<R>, outcome: Option<Outcome>) {
    let Some(outcome) = outcome else { return };
    if let Err(e) = app.emit(EVENT_INSTALLED, outcome) {
        log::debug!("install result emit failed: {e}");
    }
}

/// How an install or Verify that page `asked_by` started has ended, for the
/// next page when that one was let go.
pub(super) fn tell_next_page<R: Runtime>(app: &AppHandle<R>, asked_by: u64, outcome: Outcome) {
    let queue = app.state::<Queue>();
    let outcome = queue.lane().settle_direct(asked_by, outcome);
    tell(app, outcome);
}

/// Whether the player uninstalled the pack. One put back since, such as from a
/// backup, is there again.
async fn is_uninstalled(state: &AppState, key: &str) -> bool {
    if !state.settings.read().await.uninstalled_packs.iter().any(|k| k == key) {
        return false;
    }
    !state.tf2().await.is_ok_and(|tf2| PackPaths::new(&tf2, key).current().0.is_dir())
}

/// Installs the queued packs one after another.
async fn drain<R: Runtime>(app: AppHandle<R>) {
    let queue = app.state::<Queue>();
    let state = app.state::<AppState>();
    loop {
        while queue.lane().waits_for(&state.running_jobs()) {
            tokio::time::sleep(BACKUP_LOOK).await;
        }
        let (item, view) = {
            let mut lane = queue.lane();
            (lane.next(), lane.view())
        };
        announce(&app, view);
        let Some(item) = item else { return };
        // Uninstalled after auto-update saw it and before it was queued.
        let result = if item.auto.is_some() && is_uninstalled(&state, &item.key).await {
            log::info!("content {}: not updated, the player uninstalled it", item.key);
            Err(AppError::Cancelled)
        } else {
            let mode = if item.fresh { InstallMode::Fresh } else { InstallMode::Install };
            install_pack(&app, &state, &item.key, mode).await
        };
        let outcome = queue.lane().settle(Outcome::of(&item, &result));
        tell(&app, outcome);
    }
}

/// Install all / Update all: these packs, one at a time, after any queued.
/// `fresh`: see [`Item::fresh`].
#[tauri::command]
pub fn enqueue_installs(app: AppHandle, keys: Vec<String>, fresh: Option<bool>) -> AppResult<QueueView> {
    if keys.iter().any(|key| !is_valid_key(key)) {
        return Err(AppError::invalid("invalid pack key"));
    }
    let fresh = fresh.unwrap_or_default();
    Ok(push(&app, keys.into_iter().map(|key| Item { fresh, ..Item::new(key) }).collect()))
}

/// Takes packs that have not started out of the queue (all of them without
/// `keys`); Cancel all then cancels the running one.
#[tauri::command]
pub fn drop_installs(app: AppHandle, keys: Option<Vec<String>>) -> QueueView {
    drop_waiting(&app, keys.as_deref())
}

/// The queue for a page that just loaded, and the results it missed.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QueueStart {
    #[serde(flatten)]
    pub view: QueueView,
    pub missed: Vec<Outcome>,
    pub late: Vec<Late>,
    /// The backup or restore that runs.
    pub backup: Option<BackupProgress>,
}

/// Asked once by each page as it starts: from now on results go to it.
#[tauri::command]
pub fn install_queue(queue: State<'_, Queue>) -> QueueStart {
    let mut lane = queue.lane();
    lane.page = true;
    lane.pages += 1;
    QueueStart {
        view: lane.view(),
        missed: std::mem::take(&mut lane.missed),
        late: lane.take_late(),
        backup: running::now(),
    }
}

#[cfg(test)]
mod tests;
