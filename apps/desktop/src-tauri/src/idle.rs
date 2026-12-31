//! Idle mode (#1211): TF2 without sound, at low priority and minimized
//! (Windows), joins a titan server the player picks.
//!
//! Start goes through Steam's own `-applaunch` like PLAY (`launcher::Ask`),
//! with Valve's own launch options only ([`IDLE_OPTIONS`] and `+connect`):
//! nothing is injected, no game file changes, never `-insecure`, and the
//! options the player saved in Steam stay as they are. Once TF2 is up,
//! Windows is asked which options it got ([`observe`], #1593). When the
//! server is missing, or Windows won't tell, the launcher says so and logs it
//! (never the player's own options). After that [`keep`] watches it.
//!
//! A TF2 that is open already is not refused (#1593, Windows): Idle mode
//! takes it over ([`take_over`]). It joins like a click on Join, or stays when
//! it is on that server, and goes down to the taskbar. Stop then leaves the
//! game open, because the player opened it.
//!
//! It starts small and light: a window of 640 by 480 at 30 frames a second.
//! TF2 saves that size as the player's own, so [`borrow`] notes the player's
//! first and puts them back; when it can't, TF2 starts at the player's size.
//!
//! Not `-textmode`: such a TF2 is in insecure mode, and VAC-secured servers,
//! so all of ours, refuse it (#1593).
//!
//! TF2 on a server may answer an X with a question nobody sees, so Stop
//! ([`stop`], Windows) first posts `WM_CLOSE` to every top-level window of
//! TF2's process, the same as an X, and ends the process only when it is
//! still there [`CLOSE_GRACE_MS`] later.
//!
//! With Auto (#1691) titan.tf names the server, and moves TF2 on ([`auto`]).

use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::{AppHandle, State};

use self::borrow::Lent;
use self::seats::{has_plus, is_full, seen_on};
use crate::error::{AppError, AppResult};
use crate::launcher::{self, Server};
use crate::state::AppState;
use crate::steam::running;
use crate::{current_game, join};

/// Low priority, so other programs go first; no intro video, sound,
/// controller, startup sound or in-game browser, and few frames. All of them
/// are Valve's own launch options, and TF2 saves none of them.
pub const IDLE_OPTIONS: &str = "-low -novid -nosound -nojoy -nostartupsound -nobrowser +fps_max 30";

/// How long an idle TF2 gets to close by itself before it is ended.
pub const CLOSE_GRACE_MS: u32 = 10_000;

/// Past this, a start Steam never turned into a running TF2 is forgotten.
/// Steam may update TF2 first, or wait for an answer to its own question.
const START_WINDOW: Duration = Duration::from_secs(15 * 60);

/// Past this the player hears that Steam is slow, and can try again or stop.
const LATE_AFTER: Duration = Duration::from_secs(60);

/// The launch options for idling on `address`, or an error when the address
/// is not a plain `host[:port]` (so nothing else can ride along). `lent`:
/// what [`borrow`] gives back afterwards.
fn idle_options(address: &str, lent: Lent) -> AppResult<String> {
    let address = launcher::validate_address(address)?;
    let small = if lent.screen { borrow::SMALL } else { "" };
    let log = if lent.log { "-condebug" } else { "" };
    let all = [small, log, IDLE_OPTIONS, "+connect", address];
    Ok(all.into_iter().filter(|option| !option.is_empty()).collect::<Vec<_>>().join(" "))
}

/// Every live titan server that has no password can be idled on.
pub fn can_idle_on(server: &Server) -> bool {
    server.live && !server.state.as_ref().is_some_and(|state| state.locked)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum IdlePhase {
    /// Steam was asked to start it; TF2 isn't running yet.
    Starting,
    /// The same, for longer than it should take.
    Late,
    /// TF2 runs and titan.tf doesn't see it on a server yet.
    Joining,
    /// TF2 is on a server, or got one to join and nobody can say more.
    Running,
    /// TF2 had its time to join and is still in its menus.
    NotJoined,
    /// It was on a server and isn't any more.
    Left,
    /// TF2 runs, but did not get the server to join: an ordinary game.
    NoServer,
    /// TF2 runs; which options it got can't be read here.
    Unknown,
}

#[derive(Debug, Clone, PartialEq, Eq)]
enum Phase {
    /// Since when, and the server it is for.
    Starting(Instant, String),
    /// It runs.
    Open(Open),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Open {
    /// What [`check`] found.
    got: Got,
    /// The player had this TF2 open already, so Stop leaves it open.
    kept: bool,
    seat: Seat,
}

impl Open {
    fn started(got: Got) -> Self {
        Self { got, kept: false, seat: Seat::Unasked }
    }
}

/// Whether titan.tf sees TF2 on a server ([`keep`]).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Seat {
    /// Not asked, or nobody knows (signed out, Steam doesn't say).
    Unasked,
    Joining,
    In,
    /// Never joined.
    Out,
    /// Joined, then gone.
    Left,
}

/// Whether the TF2 that runs really got the server to join.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Got {
    Server,
    NoServer,
    Unknown,
}

/// What Windows says about the TF2 that runs.
#[derive(Debug, Clone, PartialEq, Eq)]
#[cfg_attr(
    not(any(target_os = "windows", test)),
    expect(dead_code, reason = "only Windows says more than `Unknown`")
)]
enum Look {
    /// Steam says it runs, but its process isn't there yet.
    NotYet,
    /// Its options can't be read (another system, or no access).
    Unknown,
    /// The command line it was started with.
    Line(String),
}

/// Whether a TF2 started with `line` joins `address`.
fn check(line: &str, address: &str) -> Got {
    let words: Vec<&str> = line.split_whitespace().map(|word| word.trim_matches('"')).collect();
    if words.windows(2).any(|pair| pair[0].eq_ignore_ascii_case("+connect") && pair[1] == address) {
        Got::Server
    } else {
        Got::NoServer
    }
}

/// One line in the launcher's log for how a start went.
fn note(got: Got, address: &str) {
    match got {
        Got::Server => log::info!("idle mode: TF2 runs and got +connect {address}"),
        Got::NoServer => log::warn!("idle mode: TF2 runs, but did not get +connect {address}"),
        Got::Unknown => log::warn!("idle mode: TF2 runs, but its options can't be read here"),
    }
}

static PHASE: Mutex<Option<Phase>> = Mutex::new(None);

/// The next phase after a look at whether TF2 runs. `look` is only asked
/// when a start turns into a running TF2.
fn next(phase: Option<Phase>, running: bool, now: Instant, look: impl FnOnce() -> Look) -> Option<Phase> {
    match (phase?, running) {
        (Phase::Starting(at, address), true) => {
            let got = match look() {
                Look::NotYet => return Some(Phase::Starting(at, address)),
                Look::Unknown => Got::Unknown,
                Look::Line(line) => check(&line, &address),
            };
            note(got, &address);
            Some(Phase::Open(Open::started(got)))
        }
        (phase, true) => Some(phase),
        (Phase::Starting(at, address), false) if now.duration_since(at) < START_WINDOW => {
            Some(Phase::Starting(at, address))
        }
        _ => None,
    }
}

fn shown(phase: Option<&Phase>, now: Instant) -> Option<IdlePhase> {
    phase.map(|phase| match phase {
        Phase::Starting(at, _) if now.duration_since(*at) >= LATE_AFTER => IdlePhase::Late,
        Phase::Starting(..) => IdlePhase::Starting,
        Phase::Open(Open { got: Got::NoServer, .. }) => IdlePhase::NoServer,
        Phase::Open(open) => match (open.seat, open.got) {
            (Seat::In, _) => IdlePhase::Running,
            (Seat::Joining, _) => IdlePhase::Joining,
            (Seat::Out, _) => IdlePhase::NotJoined,
            (Seat::Left, _) => IdlePhase::Left,
            (Seat::Unasked, Got::Unknown) => IdlePhase::Unknown,
            (Seat::Unasked, _) => IdlePhase::Running,
        },
    })
}

fn with_phase<T>(f: impl FnOnce(&mut Option<Phase>) -> T) -> T {
    let mut phase = PHASE.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    f(&mut phase)
}

/// What Idle mode is doing, given whether TF2 runs now (`play::tf2_state`).
pub fn observe(running: bool) -> Option<IdlePhase> {
    with_phase(|phase| {
        let now = Instant::now();
        *phase = next(phase.take(), running, now, look);
        shown(phase.as_ref(), now)
    })
}

/// Where the idle TF2 stands; `None` until it is open.
fn seat() -> Option<Seat> {
    with_phase(|phase| match phase {
        Some(Phase::Open(open)) => Some(open.seat),
        _ => None,
    })
}

/// Notes what [`keep`] learned; false when Idle mode ended meanwhile.
fn sit(seat: Seat) -> bool {
    with_phase(|phase| match phase {
        Some(Phase::Open(open)) => {
            open.seat = seat;
            true
        }
        _ => false,
    })
}

#[cfg(target_os = "windows")]
fn look() -> Look {
    win::look()
}

#[cfg(not(target_os = "windows"))]
fn look() -> Look {
    Look::Unknown
}

/// Whether a TF2 process is there now, whatever Steam's note says: after a
/// crash that note can be stale. `None` where it can't be seen.
#[cfg(target_os = "windows")]
fn process_open() -> Option<bool> {
    Some(win::is_open())
}

#[cfg(not(target_os = "windows"))]
fn process_open() -> Option<bool> {
    None
}

/// Whether Idle mode asked for the TF2 that starts or runs now: the launcher
/// stays open beside it (`unload`).
pub fn is_on() -> bool {
    with_phase(|phase| phase.is_some())
}

/// Whether Steam still holds a start: forgotten here, TF2 can open later.
pub fn is_starting() -> bool {
    with_phase(|phase| matches!(phase, Some(Phase::Starting(..))))
}

/// Whether the TF2 running now is Idle mode's, for its own Stop.
pub fn is_running() -> bool {
    with_phase(|phase| matches!(phase, Some(Phase::Open(_))))
}

/// Whether the idle TF2 was the player's own: Stop leaves it open.
pub fn is_kept() -> bool {
    with_phase(|phase| matches!(phase, Some(Phase::Open(Open { kept: true, .. }))))
}

/// Whether the idle TF2 opened without its server.
pub fn is_lost() -> bool {
    with_phase(|phase| matches!(phase, Some(Phase::Open(Open { got: Got::NoServer, .. }))))
}

/// The TF2 that runs or starts is not an idle client, or no longer: PLAY
/// started it, or Stop left it to the player.
pub fn forget() {
    with_phase(|phase| *phase = None);
    auto::end();
}

/// The launcher quits. TF2 stays where it is, at its own speed again.
pub fn quit(app: &AppHandle) {
    #[cfg(target_os = "windows")]
    win::wake();
    borrow::quit(app);
    auto::quit(app);
}

/// Starts TF2 for idling on the server `server_id` names, from the live
/// list (never an address the UI sends), and remembers the pick. With
/// [`auto::PICK`] titan.tf names the server. A TF2 that is open already is
/// taken over ([`take_over`]) where the launcher can see its window.
#[tauri::command]
pub async fn start_idle(app: AppHandle, state: State<'_, AppState>, server_id: String) -> AppResult<()> {
    let open = tokio::task::spawn_blocking(running::tf2_running).await? == Some(true);
    if open && !cfg!(target_os = "windows") {
        return Err(AppError::GameRunning);
    }
    auto::end();
    let click = join::forget();
    let servers = launcher::fetch_servers(&state).await?;
    if server_id != auto::PICK {
        return start_on(&app, &state, &servers, (&server_id, &server_id), open, click).await;
    }
    let first = auto::first(&state, &servers).await?;
    let started = start_on(&app, &state, &servers, (first.server_id(), &server_id), open, click).await;
    if started.is_ok() {
        auto::follow(&app, first);
    } else {
        auto::tell_stop(&state).await;
    }
    started
}

/// Whether titan.tf sees the open TF2 on `server` already; `None`: it can't tell.
async fn is_there(state: &AppState, server: &Server) -> Option<bool> {
    seen_on(server, &current_game::my_game(state).await.ok()?)
}

/// Whether `at` is one of the ways to write the server's address.
fn is_at(server: &Server, at: &str) -> bool {
    at == server.address || at == server.connect_target() || server.connect_url.rsplit('/').next() == Some(at)
}

/// Starts TF2 on `server_id`, or sends the one that is `open` there; `pick`
/// is what the player chose. A join or PLAY clicked after `click`, while the
/// checks here still ran, counts instead.
async fn start_on(
    app: &AppHandle,
    state: &AppState,
    servers: &[Server],
    (server_id, pick): (&str, &str),
    open: bool,
    click: u32,
) -> AppResult<()> {
    let server = servers
        .iter()
        .find(|server| server.server_id == server_id && can_idle_on(server))
        .ok_or_else(|| AppError::invalid("That server is offline or locked now. Pick another one."))?;
    let there = if open { is_there(state, server).await } else { Some(false) };
    // titan.tf looks at the seats itself when it picks. When it can't tell
    // where TF2 is, a seat taken there may be the player's own (#4289).
    if pick != auto::PICK && there == Some(false) {
        if is_full(server, true) {
            return Err(AppError::invalid("That server is full now. Pick another one, or try again later."));
        }
        if is_full(server, false) && !has_plus(state).await {
            return Err(AppError::invalid("Only Titan+ seats are left there. Pick another one, or try again later."));
        }
    }
    // In numbers, so TF2 has no name to look up; it can try the name itself.
    let target = server.connect_target();
    let address = join::in_numbers(target).await.unwrap_or_else(|_| target.to_owned());
    {
        let mut settings = state.settings.write().await;
        if settings.idle_server.as_deref() != Some(pick) {
            settings.idle_server = Some(pick.to_owned());
            settings.save(&state.settings_path).await?;
        }
    }
    join::still_newest(click)?;
    if open {
        return take_over(app, state, &address, there == Some(true)).await;
    }
    let ask = launcher::start(&idle_options(&address, borrow::before_start(state).await)?)?;
    log::info!("idle mode: starting TF2 for {address}");
    with_phase(|phase| *phase = Some(Phase::Starting(Instant::now(), address)));
    borrow::watch(app);
    let opened = launcher::open(app, state, ask).await;
    if opened.is_err() {
        forget();
    } else {
        keep::watch(app);
    }
    opened
}

/// Idles with the TF2 that is open: sends it to `address` unless it is
/// `there`, like a click on Join. [`keep`] minimizes it.
async fn take_over(app: &AppHandle, state: &AppState, address: &str, there: bool) -> AppResult<()> {
    // "Try again" with Idle mode's own TF2: Stop still closes that one.
    let own = is_running() && !is_kept() && !is_lost();
    log::info!("idle mode: takes over the open TF2 for {address}; on that server already: {there}");
    if !there {
        join::connect(app, state, address, join::Place::Idle).await?;
    }
    let seat = if there { Seat::In } else { Seat::Unasked };
    with_phase(|phase| *phase = Some(Phase::Open(Open { got: Got::Server, kept: !own, seat })));
    keep::watch(app);
    Ok(())
}

/// How Stop went.
#[derive(Debug, PartialEq, Eq)]
pub enum Stopped {
    /// No TF2 process was found.
    NotFound,
    /// Every TF2 process closed when asked.
    Closed,
    /// At least one ignored the close message and was ended.
    Ended,
}

/// The few things Stop does to the game, so the order can be tested.
pub trait Game {
    type Process;
    /// TF2's processes, opened only to wait for them and end them.
    fn find(&mut self) -> AppResult<Vec<Self::Process>>;
    /// Posts `WM_CLOSE` to the process's top-level windows; how many.
    fn ask_to_close(&mut self, process: &Self::Process) -> usize;
    /// Whether it exits within `ms`.
    fn exits_within(&mut self, process: &Self::Process, ms: u32) -> bool;
    fn end(&mut self, process: &Self::Process) -> AppResult<()>;
}

/// Asks first; ends a process only when it had no window to ask or ignored
/// the request for [`CLOSE_GRACE_MS`].
pub fn stop_with<G: Game>(game: &mut G) -> AppResult<Stopped> {
    let processes = game.find()?;
    if processes.is_empty() {
        return Ok(Stopped::NotFound);
    }
    let mut stopped = Stopped::Closed;
    for process in &processes {
        if game.ask_to_close(process) > 0 && game.exits_within(process, CLOSE_GRACE_MS) {
            continue;
        }
        game.end(process)?;
        stopped = Stopped::Ended;
    }
    Ok(stopped)
}

/// TF2's own executables since its 64-bit update (2024).
#[cfg(any(target_os = "windows", test))]
fn is_tf2_exe(name: &str) -> bool {
    ["tf_win64.exe", "tf.exe"].iter().any(|exe| name.eq_ignore_ascii_case(exe))
}

/// Stops the idle client (`play::stop_tf2`). Without a TF2 process to find,
/// falls back to closing the game window like PLAY's Stop.
#[cfg(target_os = "windows")]
pub fn stop() -> AppResult<()> {
    // It saves its settings on the way out: at its own speed.
    win::wake();
    match stop_with(&mut win::WindowsGame)? {
        Stopped::NotFound => crate::play::close_window(),
        Stopped::Closed => {
            log::info!("idle mode: TF2 closed when asked");
            Ok(())
        }
        Stopped::Ended => {
            log::info!("idle mode: TF2 ignored the close message and was ended");
            Ok(())
        }
    }
}

#[cfg(not(target_os = "windows"))]
pub fn stop() -> AppResult<()> {
    crate::play::close_window()
}

pub mod auto;
pub mod borrow;
mod console;
mod keep;
mod seats;
#[cfg(target_os = "windows")]
mod win;

#[cfg(test)]
mod tests;
