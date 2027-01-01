//! What Idle mode borrows from the player's TF2, and gives back (#1593).
//!
//! TF2 keeps its screen size and window mode in the registry, also when they
//! came from launch options. So before Idle mode starts TF2 in a small
//! window, the player's own values go into a file next to the launcher's
//! settings. They go back as soon as TF2 has loaded, when the launcher quits,
//! and again once TF2 has closed, also after a crash (#1900). What a closed
//! launcher missed goes back when it starts again. PLAY and a join look first
//! too. Values the player picks meanwhile stay.
//!
//! `+fps_max` needs none of this: TF2 doesn't save it (`game_settings`).
//!
//! `-condebug` adds to `tf/console.log`. The file is cut back to where it
//! was, so only what Idle mode's TF2 wrote goes ([`console`]).

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

use super::console::{self, Log};
use super::phase::START_WINDOW;
use super::process_open;
use crate::state::AppState;
use crate::steam::running;

/// The smallest size TF2's own video settings offer.
pub const SMALL: &str = "-windowed -w 640 -h 480";
const WIDTH: u32 = 640;

const FILE: &str = "idle-borrowed.json";
const LOOK_EVERY: Duration = Duration::from_secs(5);
/// TF2 has read its own values by then and won't write them again.
const LOADED: Duration = Duration::from_secs(60);
/// Steam's note may blink; two looks in a row say TF2 closed.
const CLOSED: u32 = 2;

/// One reader or writer of the file at a time.
static ONE: Mutex<()> = Mutex::new(());
/// Number of the newest watch, so an older one ends.
static NEWEST: AtomicU64 = AtomicU64::new(0);

/// TF2's own values, as they are in the registry.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Screen {
    pub width: u32,
    pub height: u32,
    pub windowed: u32,
    /// Older installs have no such value.
    pub no_border: Option<u32>,
}

impl Screen {
    /// By the width alone: `screen::write` puts it back last, so values that
    /// are only half back still count as Idle mode's.
    fn is_small(self) -> bool {
        self.width <= WIDTH
    }
}

/// The player's own values: the ones in the registry, unless Idle mode's
/// small window is what stands there.
fn own(saved: Option<Screen>, now: Screen) -> Screen {
    match saved {
        Some(saved) if now.is_small() => saved,
        _ => now,
    }
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
struct Borrowed {
    screen: Option<Screen>,
    log: Option<Log>,
}

/// Which of the options that need giving back TF2 may start with.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Lent {
    pub screen: bool,
    pub log: bool,
}

fn one() -> MutexGuard<'static, ()> {
    ONE.lock().unwrap_or_else(PoisonError::into_inner)
}

fn load(file: &Path) -> Option<Borrowed> {
    let bytes = fs::read(file).ok()?;
    serde_json::from_slice(&bytes)
        .inspect_err(|e| log::warn!("idle mode: cannot read what it borrowed: {e}"))
        .ok()
}

/// In one step and on the disk, so a power cut leaves the old or the new.
fn save(file: &Path, borrowed: &Borrowed) -> std::io::Result<()> {
    let new = file.with_extension("json.tmp");
    fs::write(&new, serde_json::to_vec(borrowed)?)?;
    fs::OpenOptions::new().write(true).open(&new)?.sync_all()?;
    fs::rename(&new, file)
}

/// Notes the player's values before a start; what can't be noted is not lent.
fn lend(file: &Path, log: Option<PathBuf>, now: Option<Screen>) -> Lent {
    let _one = one();
    let before = load(file).unwrap_or_default();
    if let Some(log) = &before.log {
        log.cut();
    }
    let borrowed = Borrowed {
        screen: now.map(|now| own(before.screen, now)).or(before.screen),
        log: log.map(Log::at_its_end),
    };
    match save(file, &borrowed) {
        Ok(()) => Lent { screen: now.is_some(), log: borrowed.log.is_some() },
        Err(e) => {
            log::warn!("idle mode: TF2 starts at the player's own size, that can't be noted: {e}");
            Lent::default()
        }
    }
}

/// Puts the player's values back where Idle mode's still stand. False when
/// Windows refused.
fn put_back(saved: Option<Screen>) -> bool {
    let (Some(saved), Some(now)) = (saved, screen::read()) else { return true };
    let own = own(Some(saved), now);
    if own == now {
        return true;
    }
    match screen::write(own) {
        Ok(()) => {
            log::info!("idle mode: TF2 has the player's own screen size and window mode again");
            true
        }
        Err(e) => {
            log::warn!("idle mode: cannot put back TF2's screen size: {e}");
            false
        }
    }
}

/// One look at what is borrowed. `over`: that TF2 is gone for good, so the
/// note goes too, once everything is back.
fn settle(file: &Path, running: bool, over: bool) {
    let _one = one();
    let Some(borrowed) = load(file) else { return };
    let back = put_back(borrowed.screen);
    if let Some(log) = &borrowed.log {
        if running {
            log.keep_small();
        } else {
            log.cut();
        }
    }
    if over && back {
        if let Err(e) = fs::remove_file(file) {
            log::warn!("idle mode: cannot remove its note: {e}");
        }
    }
}

fn path(state: &AppState) -> PathBuf {
    state.settings_path.with_file_name(FILE)
}

/// Before Idle mode starts TF2.
pub async fn before_start(state: &AppState) -> Lent {
    let file = path(state);
    let log = state.tf2().await.ok().map(|tf2| console::path(&tf2));
    tokio::task::spawn_blocking(move || lend(&file, log, screen::read())).await.unwrap_or_default()
}

/// Whether TF2 may still save Idle mode's size, so the note has to stay.
/// Steam's note goes off when Steam closes, also with TF2 still open.
fn may_be_open(steam: Option<bool>, process: Option<bool>) -> bool {
    steam != Some(false) || process == Some(true)
}

/// Whether PLAY or a join meets an open TF2 instead of starting one. After a
/// crash Steam may still say that TF2 runs, so the process counts first.
fn is_open(steam: Option<bool>, process: Option<bool>) -> bool {
    process.unwrap_or(steam == Some(true))
}

/// Before PLAY or a join starts TF2: at the player's own size, and what that
/// one writes to its console log is the player's. `steam`: whether Steam says
/// that TF2 runs. An open TF2 is left to [`watch`].
pub async fn before_play(state: &AppState, steam: Option<bool>) {
    let file = path(state);
    let _ = tokio::task::spawn_blocking(move || {
        if !file.exists() || is_open(steam, process_open()) {
            return;
        }
        settle(&file, false, false);
        let _one = one();
        if let Some(borrowed) = load(&file).filter(|borrowed| borrowed.log.is_some()) {
            if let Err(e) = save(&file, &Borrowed { log: None, ..borrowed }) {
                log::warn!("idle mode: cannot let go of the console log: {e}");
            }
        }
    })
    .await;
}

/// The launcher quits; TF2 may stay open.
pub fn quit(app: &AppHandle) {
    settle(&path(&app.state::<AppState>()), true, false);
}

/// Why the idle TF2 isn't on its server, from its own console.
pub async fn why_not(state: &AppState) -> Option<console::Why> {
    let file = path(state);
    tokio::task::spawn_blocking(move || {
        let _one = one();
        load(&file)?.log?.why()
    })
    .await
    .ok()
    .flatten()
}

/// The launcher starts: gives back what an earlier run could not.
pub fn resume(app: &AppHandle) {
    if path(&app.state::<AppState>()).exists() {
        watch(app);
    }
}

/// Whether that TF2 is gone for good: it ran and closed, or Steam had long
/// enough to start it.
fn is_over(seen: bool, closed: u32, age: Duration) -> bool {
    closed >= CLOSED && (seen || age > START_WINDOW)
}

/// Gives everything back while TF2 runs and after it, then ends.
pub fn watch(app: &AppHandle) {
    let ticket = NEWEST.fetch_add(1, Ordering::SeqCst) + 1;
    tauri::async_runtime::spawn(give_back(path(&app.state::<AppState>()), ticket, LOOK_EVERY, LOADED));
}

async fn give_back(file: PathBuf, ticket: u64, every: Duration, loaded: Duration) {
    let mut since: Option<Instant> = None;
    let mut closed = 0;
    while NEWEST.load(Ordering::SeqCst) == ticket {
        let file = file.clone();
        let look = tokio::task::spawn_blocking(move || {
            // Steam that doesn't say counts as running: nothing is over.
            let running = may_be_open(running::tf2_running(), process_open());
            let age = fs::metadata(&file).and_then(|meta| meta.modified());
            let age = age.ok().and_then(|at| at.elapsed().ok()).unwrap_or_default();
            closed = if running { 0 } else { closed + 1 };
            if running {
                since.get_or_insert_with(Instant::now);
            }
            let over = is_over(since.is_some(), closed, age);
            // A TF2 that loads is left alone.
            if !running || since.is_some_and(|since| since.elapsed() >= loaded) {
                settle(&file, running, over);
            }
            (since, closed, over)
        });
        let Ok((seen, off, over)) = look.await else { return };
        (since, closed) = (seen, off);
        if over {
            return;
        }
        tokio::time::sleep(every).await;
    }
}

#[cfg(target_os = "windows")]
mod screen {
    use winreg::enums::{HKEY_CURRENT_USER, KEY_SET_VALUE};
    use winreg::RegKey;

    use super::Screen;

    const KEY: &str = r"Software\Valve\Source\tf\Settings";

    /// `None` before TF2's first start, or when a value is missing.
    pub fn read() -> Option<Screen> {
        let key = RegKey::predef(HKEY_CURRENT_USER).open_subkey(KEY).ok()?;
        let value = |name: &str| key.get_value::<u32, _>(name).ok();
        let screen = Screen {
            width: value("ScreenWidth")?,
            height: value("ScreenHeight")?,
            windowed: value("ScreenWindowed")?,
            no_border: value("ScreenNoBorder"),
        };
        (screen.width > 0 && screen.height > 0).then_some(screen)
    }

    pub fn write(screen: Screen) -> std::io::Result<()> {
        let key = RegKey::predef(HKEY_CURRENT_USER).open_subkey_with_flags(KEY, KEY_SET_VALUE)?;
        key.set_value("ScreenWindowed", &screen.windowed)?;
        if let Some(no_border) = screen.no_border {
            key.set_value("ScreenNoBorder", &no_border)?;
        }
        // The width last: until it is back, the next look tries again.
        key.set_value("ScreenHeight", &screen.height)?;
        key.set_value("ScreenWidth", &screen.width)
    }
}

/// Elsewhere TF2 keeps them in a file of its own that nobody here has seen:
/// Idle mode starts it at the player's size.
#[cfg(not(target_os = "windows"))]
mod screen {
    use super::Screen;

    pub fn read() -> Option<Screen> {
        None
    }

    pub fn write(_: Screen) -> std::io::Result<()> {
        Ok(())
    }
}

#[cfg(all(test, target_os = "windows"))]
mod registry_tests;

#[cfg(test)]
mod tests {
    use super::*;

    const FULL: Screen = Screen { width: 2560, height: 1440, windowed: 0, no_border: Some(0) };
    const IDLE: Screen = Screen { width: 640, height: 480, windowed: 1, no_border: Some(0) };

    #[test]
    fn the_small_window_is_never_taken_for_the_players() {
        assert_eq!(own(None, FULL), FULL);
        assert_eq!(own(Some(FULL), IDLE), FULL, "Idle mode's window comes undone");
        let picked = Screen { width: 1920, height: 1080, ..FULL };
        assert_eq!(own(Some(FULL), picked), picked, "a new pick of the player's stays");
        assert_eq!(own(None, IDLE), IDLE, "someone who plays that small");
        let half = Screen { width: 640, ..FULL };
        assert_eq!(own(Some(FULL), half), FULL, "cut off while putting them back");
    }

    #[test]
    fn a_second_start_keeps_the_values_from_before_the_first() {
        let dir = tempfile::tempdir().expect("dir");
        let file = dir.path().join(FILE);
        assert!(lend(&file, None, Some(FULL)).screen);
        // A crash or a PC restart: the small values still stand there.
        assert!(lend(&file, None, Some(IDLE)).screen);
        assert_eq!(load(&file).expect("note").screen, Some(FULL));
    }

    #[test]
    fn without_the_old_values_the_size_is_not_touched() {
        let dir = tempfile::tempdir().expect("dir");
        assert!(!lend(&dir.path().join(FILE), None, None).screen, "nothing to read");
        let nowhere = dir.path().join("missing").join(FILE);
        assert_eq!(lend(&nowhere, None, Some(FULL)), Lent::default(), "nowhere to note it");
    }

    #[test]
    fn the_console_log_goes_back_to_where_it_was() {
        let dir = tempfile::tempdir().expect("dir");
        let (file, log) = (dir.path().join(FILE), dir.path().join("console.log"));
        fs::write(&log, "the player's own\n").expect("log");
        assert!(lend(&file, Some(log.clone()), None).log);
        fs::write(&log, "the player's own\nname :  hello\n").expect("log");
        settle(&file, true, false);
        assert!(fs::read_to_string(&log).expect("log").contains("hello"), "TF2 still runs");
        settle(&file, false, true);
        assert_eq!(fs::read_to_string(&log).expect("log"), "the player's own\n");
        assert!(!file.exists(), "nothing is borrowed any more");
    }

    #[test]
    fn a_stale_note_of_steams_does_not_decide() {
        assert!(!is_open(Some(true), Some(false)), "TF2 crashed, Steam hasn't noticed");
        assert!(is_open(Some(false), Some(true)), "Steam closed, TF2 didn't");
        assert!(is_open(Some(true), None), "only Steam can say");
        assert!(!is_open(Some(false), None));
        assert!(!is_open(None, None));

        assert!(may_be_open(Some(false), Some(true)), "it can still save its size");
        assert!(may_be_open(Some(true), Some(false)), "Steam is still starting it");
        assert!(may_be_open(None, None), "nobody says");
        assert!(!may_be_open(Some(false), Some(false)));
        assert!(!may_be_open(Some(false), None));
    }

    #[test]
    fn over_only_when_tf2_closed_or_never_came() {
        let soon = Duration::from_secs(20);
        assert!(!is_over(false, 9, soon), "Steam still starts it");
        assert!(is_over(false, 9, START_WINDOW + soon));
        assert!(!is_over(true, 1, soon), "Steam's note may blink");
        assert!(is_over(true, 2, soon));
        assert!(!is_over(true, 0, START_WINDOW + soon), "it runs");
    }
}
