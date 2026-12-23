//! Idle mode (#1211): TF2 in text mode, with no picture or sound, joins a
//! titan server the player picks.
//!
//! Start goes through Steam's own `-applaunch` like PLAY (`launcher::Ask`),
//! with Valve's own launch options only ([`IDLE_OPTIONS`] and `+connect`):
//! nothing is injected, no game file changes, never `-insecure`, and the
//! options the player saved in Steam stay as they are. Once TF2 is up,
//! Windows is asked which options it got ([`observe`], #1593). When text mode
//! or the server is missing, or Windows won't tell, the launcher says which
//! and logs it (never the player's own options).
//! A text-mode TF2 may have no window anyone can see, so Stop
//! ([`stop`], Windows) first posts `WM_CLOSE` to every top-level window of
//! TF2's process (the hidden game window or its console), the same as an X,
//! and ends the process only when it is still there [`CLOSE_GRACE_MS`] later.

use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::{AppHandle, State};

use crate::error::{AppError, AppResult};
use crate::launcher::{self, Server};
use crate::state::AppState;
use crate::steam::running;

/// Text console only, no intro video, sound, controller, startup sound or
/// in-game browser. All of them are Valve's own launch options.
pub const IDLE_OPTIONS: &str = "-textmode -novid -nosound -nojoy -nostartupsound -nobrowser";

/// How long a text-mode TF2 gets to close by itself before it is ended.
pub const CLOSE_GRACE_MS: u32 = 10_000;

/// Past this, a start Steam never turned into a running TF2 is forgotten.
/// Steam has started TF2 as late as two minutes after the click.
const START_WINDOW: Duration = Duration::from_secs(180);

/// The launch options for idling on `address`, or an error when the address
/// is not a plain `host[:port]` (so nothing else can ride along).
pub fn idle_options(address: &str) -> AppResult<String> {
    Ok(format!("{IDLE_OPTIONS} +connect {}", launcher::validate_address(address)?))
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
    /// The TF2 running now got text mode and the server to join.
    Running,
    /// TF2 runs without text mode: an ordinary game.
    Plain,
    /// TF2 runs in text mode, but did not get the server to join.
    NoServer,
    /// TF2 runs; which options it got can't be read here.
    Unknown,
}

#[derive(Debug, Clone, PartialEq, Eq)]
enum Phase {
    /// Since when, and the server it is for.
    Starting(Instant, String),
    /// It runs, and what [`check`] found.
    Open(Got),
}

/// Which of Idle mode's options the TF2 that runs really got.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Got {
    All,
    NoTextMode,
    NoServer,
    Unknown,
}

/// What Windows says about the TF2 that runs.
#[derive(Debug, Clone, PartialEq, Eq)]
enum Look {
    /// Steam says it runs, but its process isn't there yet.
    NotYet,
    /// Its options can't be read (another system, or no access).
    Unknown,
    /// The command line it was started with.
    Line(String),
}

/// What a TF2 started with `line` got of text mode and `address`.
fn check(line: &str, address: &str) -> Got {
    let words: Vec<&str> = line.split_whitespace().map(|word| word.trim_matches('"')).collect();
    if !words.iter().any(|word| word.eq_ignore_ascii_case("-textmode")) {
        Got::NoTextMode
    } else if words.windows(2).any(|pair| pair[0].eq_ignore_ascii_case("+connect") && pair[1] == address) {
        Got::All
    } else {
        Got::NoServer
    }
}

/// One line in the launcher's log for how a start went.
fn note(got: Got, address: &str) {
    match got {
        Got::All => log::info!("idle mode: TF2 runs in text mode and got +connect {address}"),
        Got::NoTextMode => log::warn!("idle mode: TF2 runs, but Steam started it without -textmode"),
        Got::NoServer => log::warn!("idle mode: TF2 runs in text mode, but did not get +connect {address}"),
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
            Some(Phase::Open(got))
        }
        (phase, true) => Some(phase),
        (Phase::Starting(at, address), false) if now.duration_since(at) < START_WINDOW => {
            Some(Phase::Starting(at, address))
        }
        _ => None,
    }
}

fn shown(phase: Option<&Phase>) -> Option<IdlePhase> {
    phase.map(|phase| match phase {
        Phase::Starting(..) => IdlePhase::Starting,
        Phase::Open(Got::All) => IdlePhase::Running,
        Phase::Open(Got::NoTextMode) => IdlePhase::Plain,
        Phase::Open(Got::NoServer) => IdlePhase::NoServer,
        Phase::Open(Got::Unknown) => IdlePhase::Unknown,
    })
}

fn with_phase<T>(f: impl FnOnce(&mut Option<Phase>) -> T) -> T {
    let mut phase = PHASE.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    f(&mut phase)
}

/// What Idle mode is doing, given whether TF2 runs now (`play::tf2_state`).
pub fn observe(running: bool) -> Option<IdlePhase> {
    with_phase(|phase| {
        *phase = next(phase.take(), running, Instant::now(), look);
        shown(phase.as_ref())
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

/// Whether Idle mode asked for the TF2 that starts or runs now: the launcher
/// stays open beside it (`unload`).
pub fn is_on() -> bool {
    with_phase(|phase| phase.is_some())
}

/// Whether the TF2 running now is, or may be, a text-mode one, which can
/// have no window to close.
pub fn is_running() -> bool {
    with_phase(|phase| matches!(phase, Some(Phase::Open(got)) if *got != Got::NoTextMode))
}

/// PLAY started TF2 as usual: it is not an idle client.
pub fn forget() {
    with_phase(|phase| *phase = None);
}

/// Starts TF2 in text mode on the server `server_id` names, from the live
/// list (never an address the UI sends), and remembers the pick.
#[tauri::command]
pub async fn start_idle(app: AppHandle, state: State<'_, AppState>, server_id: String) -> AppResult<()> {
    if tokio::task::spawn_blocking(running::tf2_running).await? == Some(true) {
        return Err(AppError::GameRunning);
    }
    let servers = launcher::fetch_servers(&state).await?;
    let server = servers
        .iter()
        .find(|server| server.server_id == server_id && can_idle_on(server))
        .ok_or_else(|| AppError::invalid("That server is offline or locked now. Pick another one."))?;
    let address = server.connect_target().to_owned();
    let ask = launcher::start(&idle_options(&address)?)?;
    {
        let mut settings = state.settings.write().await;
        if settings.idle_server.as_deref() != Some(server_id.as_str()) {
            settings.idle_server = Some(server_id);
            settings.save(&state.settings_path).await?;
        }
    }
    log::info!("idle mode: starting TF2 in text mode for {address}");
    with_phase(|phase| *phase = Some(Phase::Starting(Instant::now(), address)));
    let opened = launcher::open(&app, &state, ask).await;
    if opened.is_err() {
        forget();
    }
    opened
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

#[cfg(target_os = "windows")]
mod win {
    use windows_sys::Wdk::System::Threading::NtQueryInformationProcess;
    use windows_sys::Win32::Foundation::{
        CloseHandle, GetLastError, ERROR_ACCESS_DENIED, HANDLE, HWND, INVALID_HANDLE_VALUE, LPARAM, UNICODE_STRING,
    };
    use windows_sys::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS,
    };
    use windows_sys::Win32::System::Threading::{
        OpenProcess, TerminateProcess, WaitForSingleObject, PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_SYNCHRONIZE,
        PROCESS_TERMINATE,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetWindowThreadProcessId, PostMessageW, WM_CLOSE,
    };

    use super::{is_tf2_exe, AppError, AppResult, Game, Look};

    /// `WaitForSingleObject`: the process has exited.
    const WAIT_OBJECT_0: u32 = 0;

    /// A handle closed when dropped.
    pub struct Owned(HANDLE);

    impl Drop for Owned {
        fn drop(&mut self) {
            // SAFETY: the handle is ours and closed only here.
            unsafe { CloseHandle(self.0) };
        }
    }

    pub struct Process {
        id: u32,
        handle: Owned,
    }

    fn admin() -> AppError {
        AppError::invalid(
            "TF2 runs as administrator, so Windows doesn't let the launcher close it. Press Stop on TF2 in your Steam library.",
        )
    }

    /// The process ids of TF2's executables, from Windows' process list.
    fn tf2_ids() -> Vec<u32> {
        // SAFETY: no pointers; a failed snapshot is checked below.
        let snapshot = unsafe { CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) };
        if snapshot == INVALID_HANDLE_VALUE || snapshot.is_null() {
            return Vec::new();
        }
        let snapshot = Owned(snapshot);
        let mut entry = PROCESSENTRY32W {
            dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32,
            ..Default::default()
        };
        let mut ids = Vec::new();
        // SAFETY: `entry` is ours, its size is set, and it outlives each call.
        let mut more = unsafe { Process32FirstW(snapshot.0, &mut entry) } != 0;
        while more {
            let len = entry.szExeFile.iter().position(|&c| c == 0).unwrap_or(entry.szExeFile.len());
            if is_tf2_exe(&String::from_utf16_lossy(&entry.szExeFile[..len])) {
                ids.push(entry.th32ProcessID);
            }
            // SAFETY: as above.
            more = unsafe { Process32NextW(snapshot.0, &mut entry) } != 0;
        }
        ids
    }

    /// `ProcessCommandLineInformation`: a `UNICODE_STRING` and its text.
    const COMMAND_LINE: i32 = 60;
    /// The longest command line Windows allows, with its header.
    const LINE_BYTES: usize = 65_536 + 64;

    /// The options TF2 was started with, as Windows keeps them for every
    /// process (what Task Manager shows under "Command line"). It asks for the
    /// least access there is, which can't read the game's memory.
    pub fn look() -> Look {
        let ids = tf2_ids();
        if ids.is_empty() {
            return Look::NotYet;
        }
        ids.into_iter().find_map(command_line).map_or(Look::Unknown, Look::Line)
    }

    fn command_line(id: u32) -> Option<String> {
        // SAFETY: no pointers; a null handle is checked below.
        let handle = unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, id) };
        if handle.is_null() {
            return None;
        }
        let handle = Owned(handle);
        // u64s, so that the header at the start is aligned.
        let mut answer = vec![0u64; LINE_BYTES.div_ceil(8)];
        let mut used = 0u32;
        // SAFETY: `answer` is ours, its size in bytes is passed along, and
        // both pointers outlive the call.
        let status = unsafe {
            NtQueryInformationProcess(
                handle.0,
                COMMAND_LINE,
                answer.as_mut_ptr().cast(),
                (answer.len() * 8) as u32,
                &mut used,
            )
        };
        if status < 0 {
            return None;
        }
        // SAFETY: on success the buffer starts with a UNICODE_STRING whose
        // text lies in the same buffer, `Length` bytes long; `answer` lives
        // until the text is copied.
        let text = unsafe {
            let header = &*answer.as_ptr().cast::<UNICODE_STRING>();
            if header.Buffer.is_null() {
                return None;
            }
            std::slice::from_raw_parts(header.Buffer, usize::from(header.Length) / 2)
        };
        Some(String::from_utf16_lossy(text))
    }

    #[cfg(test)]
    #[test]
    fn windows_tells_a_process_its_own_command_line() {
        let line = command_line(std::process::id()).expect("our own command line");
        let program = std::env::current_exe().expect("exe");
        let name = program.file_stem().expect("name").to_string_lossy().into_owned();
        assert!(line.contains(&name), "{line}");
    }

    /// The top-level windows of one process, gathered by [`each_window`].
    struct Search {
        id: u32,
        found: Vec<HWND>,
    }

    unsafe extern "system" fn each_window(window: HWND, data: LPARAM) -> windows_sys::core::BOOL {
        // SAFETY: `data` is the `Search` that `ask_to_close` passes, alive
        // for the whole `EnumWindows` call.
        let wanted = unsafe { &mut *(data as *mut Search) };
        let mut id = 0u32;
        // SAFETY: `id` is ours.
        unsafe { GetWindowThreadProcessId(window, &mut id) };
        if id == wanted.id {
            wanted.found.push(window);
        }
        1
    }

    /// The real game, through Windows.
    pub struct WindowsGame;

    impl Game for WindowsGame {
        type Process = Process;

        fn find(&mut self) -> AppResult<Vec<Process>> {
            let mut processes = Vec::new();
            for id in tf2_ids() {
                // SAFETY: no pointers; a null handle is checked below.
                let handle = unsafe { OpenProcess(PROCESS_TERMINATE | PROCESS_SYNCHRONIZE, 0, id) };
                if handle.is_null() {
                    // SAFETY: reads this thread's last error.
                    if unsafe { GetLastError() } == ERROR_ACCESS_DENIED {
                        return Err(admin());
                    }
                    // It exited between the two looks.
                    continue;
                }
                processes.push(Process { id, handle: Owned(handle) });
            }
            Ok(processes)
        }

        fn ask_to_close(&mut self, process: &Process) -> usize {
            let mut search = Search { id: process.id, found: Vec::new() };
            // SAFETY: the callback uses `search` only during this call.
            unsafe { EnumWindows(Some(each_window), &mut search as *mut Search as LPARAM) };
            search
                .found
                .iter()
                // SAFETY: posts a message without pointers; a window gone by
                // now only makes the call fail.
                .filter(|&&window| unsafe { PostMessageW(window, WM_CLOSE, 0, 0) } != 0)
                .count()
        }

        fn exits_within(&mut self, process: &Process, ms: u32) -> bool {
            // SAFETY: the handle is open and has SYNCHRONIZE access.
            unsafe { WaitForSingleObject(process.handle.0, ms) == WAIT_OBJECT_0 }
        }

        fn end(&mut self, process: &Process) -> AppResult<()> {
            // SAFETY: the handle is open with PROCESS_TERMINATE access.
            if unsafe { TerminateProcess(process.handle.0, 1) } != 0 || self.exits_within(process, 0) {
                return Ok(());
            }
            // SAFETY: reads this thread's last error.
            let code = unsafe { GetLastError() };
            log::warn!("idle mode: couldn't end TF2: error {code}");
            Err(AppError::invalid("Couldn't stop TF2. Press Stop on TF2 in your Steam library."))
        }
    }
}

#[cfg(test)]
mod tests;
