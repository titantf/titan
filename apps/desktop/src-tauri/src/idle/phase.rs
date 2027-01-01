//! Where Idle mode's TF2 stands, from one look to the next (`idle.rs`).

use std::time::{Duration, Instant};

use serde::Serialize;

/// Past this, a start Steam never turned into a running TF2 is forgotten.
/// Steam may update TF2 first, or wait for an answer to its own question.
pub(super) const START_WINDOW: Duration = Duration::from_secs(15 * 60);

/// Past this the player hears that Steam is slow, and can try again or stop.
pub(super) const LATE_AFTER: Duration = Duration::from_secs(60);

/// Steam's note can say "not running" for a moment while TF2 runs: the whole
/// of Idle mode ended on one such look. Where nobody can see TF2's process, it
/// counts once it has said so for this long.
pub(super) const BLINK: Duration = Duration::from_secs(5);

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
pub(super) enum Phase {
    /// Since when, and the server it is for.
    Starting(Instant, String),
    /// It runs.
    Open(Open),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) struct Open {
    /// What [`check`] found.
    pub(super) got: Got,
    /// The player had this TF2 open already, so Stop leaves it open.
    pub(super) kept: bool,
    pub(super) seat: Seat,
    /// Since when Steam says it doesn't run, while nobody knows better.
    pub(super) gone: Option<Instant>,
}

impl Open {
    pub(super) fn started(got: Got) -> Self {
        Self { got, kept: false, seat: Seat::Unasked, gone: None }
    }
}

/// Whether titan.tf sees TF2 on a server (`keep.rs`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Seat {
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
pub(super) enum Got {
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
pub(super) enum Look {
    /// Steam says it runs, but its process isn't there yet.
    NotYet,
    /// Its options can't be read (another system, or no access).
    Unknown,
    /// The command line it was started with.
    Line(String),
}

/// Whether a TF2 started with `line` joins `address`.
pub(super) fn check(line: &str, address: &str) -> Got {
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

/// The next phase after a look at whether TF2 runs. `look` is only asked
/// when a start turns into a running TF2, `process` (whether its process is
/// there, `None`: nobody can say) when Steam says an open one doesn't run.
pub(super) fn next(
    phase: Option<Phase>,
    running: bool,
    now: Instant,
    look: impl FnOnce() -> Look,
    process: impl FnOnce() -> Option<bool>,
) -> Option<Phase> {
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
        (Phase::Open(open), true) => Some(Phase::Open(Open { gone: None, ..open })),
        (Phase::Starting(at, address), false) if now.duration_since(at) < START_WINDOW => {
            Some(Phase::Starting(at, address))
        }
        (Phase::Starting(..), false) => None,
        (Phase::Open(open), false) => {
            let since = open.gone.unwrap_or(now);
            let stays = process().unwrap_or_else(|| now.duration_since(since) < BLINK);
            stays.then_some(Phase::Open(Open { gone: Some(since), ..open }))
        }
    }
}

pub(super) fn shown(phase: Option<&Phase>, now: Instant) -> Option<IdlePhase> {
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
