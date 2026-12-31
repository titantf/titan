//! What Idle mode does for the TF2 it started or took over, until it ends
//! (#1593): keeps its window down while it loads and joins, asks titan.tf
//! whether it really is on a server, and lets it use less power once it is.
//!
//! Every message has a reason the player can act on ([`why_not`]). Nothing
//! here reads the game: the window's state and the process's priority come
//! from Windows, the server from titan.tf (`current_game`).

use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, Instant};

use tauri::{AppHandle, Manager};

use super::console::Why;
use super::seats::{has_plus, is_full, seen_on};
use super::{auto, borrow, IdlePhase, Seat};
use crate::current_game::{self, MyGame, Place};
use crate::launcher::{self, Server};
use crate::state::AppState;
use crate::steam::running;
use crate::{join, play};

/// How often TF2 is looked at while it starts and joins, and after that.
const LOOK_FAST: Duration = Duration::from_millis(500);
const LOOK_EVERY: Duration = Duration::from_secs(2);
/// TF2 brings its window up again while it loads and when it joins. After
/// this long, or this often, the window is the player's.
const KEEP_DOWN: Duration = Duration::from_secs(90);
const KEEP_DOWN_TIMES: u32 = 5;
/// A busy TF2 takes a moment to answer.
const KEEP_DOWN_GAP: Duration = Duration::from_secs(3);
/// TF2 on an old disk loads for minutes before it joins.
const JOIN_LIMIT: Duration = Duration::from_secs(180);
const ASK_JOINING: Duration = Duration::from_secs(15);
const ASK_JOINED: Duration = Duration::from_secs(60);
/// What one question to titan.tf may take; the window is watched meanwhile.
const ANSWER_LIMIT: Duration = Duration::from_secs(8);
/// One "in the menus" may be a map change.
const MENUS: u32 = 2;

const LATE: &str = "TF2 hasn't started yet. Check Steam for a message. Idle mode goes on once TF2 opens.";

/// Number of the newest watch, so an older one ends.
static NEWEST: AtomicU64 = AtomicU64::new(0);

/// Keeps TF2's window down for a while, then leaves it to the player.
#[derive(Default)]
struct Down {
    seen: Option<Instant>,
    last: Option<Instant>,
    times: u32,
}

impl Down {
    /// Whether to minimize now. `minimized`: `None` while there is no window.
    fn now(&mut self, minimized: Option<bool>, now: Instant) -> bool {
        let Some(minimized) = minimized else { return false };
        let seen = *self.seen.get_or_insert(now);
        let rested = self.last.is_none_or(|last| now.duration_since(last) >= KEEP_DOWN_GAP);
        if minimized || !rested || self.times >= KEEP_DOWN_TIMES || now.duration_since(seen) > KEEP_DOWN {
            return false;
        }
        self.last = Some(now);
        self.times += 1;
        true
    }
}

/// Where TF2 stands after an answer. `menus`: how many answers in a row said
/// "in the menus"; `waited`: since TF2 opened or was sent to the server.
fn judge(seat: Seat, place: Place, menus: &mut u32, waited: Duration) -> Seat {
    let over = waited >= JOIN_LIMIT;
    match place {
        Place::Server => {
            *menus = 0;
            Seat::In
        }
        // Steam doesn't say, or titan.tf didn't answer.
        Place::Unknown if seat == Seat::Joining && over => Seat::Unasked,
        Place::Unknown => seat,
        Place::Menu => {
            *menus += 1;
            match seat {
                Seat::In if *menus >= MENUS => Seat::Left,
                Seat::Joining | Seat::Unasked if *menus >= MENUS && over => Seat::Out,
                _ => seat,
            }
        }
    }
}

/// Whether an answer shows TF2 where it was before it was sent to `to`: it
/// isn't there yet. `before` keeps those servers, so a TF2 that stays on one
/// isn't taken for joined later on. Any other server is the player's own move.
fn is_still_before(seat: Seat, game: &MyGame, to: Option<&Server>, before: &mut Vec<String>) -> bool {
    let Some(at) = &game.address else { return false };
    if seat == Seat::Joining {
        match to.and_then(|server| seen_on(server, game)) {
            Some(true) => return false,
            Some(false) if !before.contains(at) => before.push(at.clone()),
            _ => {}
        }
    }
    matches!(seat, Seat::Joining | Seat::Unasked | Seat::Out) && before.contains(at)
}

/// Less power only once TF2 has nothing left to load, and never while the
/// player looks at it.
fn may_rest(seat: Seat, minimized: bool, waited: Duration) -> bool {
    minimized && (seat == Seat::In || waited >= JOIN_LIMIT)
}

/// Why TF2 isn't on the server, in words the player can act on: what the
/// server list says now, else what TF2's own console said. `plus`: Titan+ or staff.
fn why_not(server: Option<&Server>, plus: bool, console: Option<Why>) -> &'static str {
    match server {
        Some(server) if !server.live => "TF2 is open, but the server is offline now. Pick another one in the Play menu.",
        Some(server) if is_full(server, true) => {
            "TF2 is open, but the server is full now. Pick another one in the Play menu."
        }
        Some(server) if is_full(server, plus) => {
            "TF2 is open, but only Titan+ seats are left there now. Pick another one in the Play menu."
        }
        Some(server) if server.state.as_ref().is_some_and(|state| state.locked) => {
            "TF2 is open, but the server has a password now. Pick another one in the Play menu."
        }
        _ => console.map_or(
            "TF2 is open, but it hasn't joined the server. Open the Play menu to try again.",
            Why::text,
        ),
    }
}

/// The server TF2 was sent to, as the live list has it now.
async fn sent_to(state: &AppState) -> Option<Server> {
    let on = auto::shown().map(|shown| shown.server.id);
    let on = match on {
        Some(id) => id,
        None => state.settings.read().await.idle_server.clone()?,
    };
    let servers = launcher::fetch_servers(state).await.unwrap_or_default();
    servers.into_iter().find(|server| server.server_id == on)
}

async fn tell_why(app: &AppHandle, state: &AppState) {
    let server = sent_to(state).await;
    let console = borrow::why_not(state).await;
    log::warn!("idle mode: not joined; TF2's console says {console:?}");
    let why = why_not(server.as_ref(), has_plus(state).await, console);
    join::tell(app, why);
}

/// Where TF2 is now. A server from [`is_still_before`] counts as the menus.
async fn ask(state: &AppState, seat: Seat, before: &mut Vec<String>) -> Place {
    let game = match tokio::time::timeout(ANSWER_LIMIT, current_game::my_game(state)).await {
        Ok(Ok(game)) => game,
        Ok(Err(e)) => {
            log::warn!("idle mode: titan.tf didn't say where TF2 is: {e}");
            return Place::Unknown;
        }
        Err(_) => return Place::Unknown,
    };
    let to = if seat == Seat::Joining && game.address.is_some() {
        tokio::time::timeout(ANSWER_LIMIT, sent_to(state)).await.ok().flatten()
    } else {
        None
    };
    if is_still_before(seat, &game, to.as_ref(), before) {
        Place::Menu
    } else {
        game.state
    }
}

/// Asks Windows to let TF2 rest, or not. Off the async threads.
fn rest(on: bool) {
    #[cfg(target_os = "windows")]
    {
        if on {
            super::win::rest();
        } else {
            super::win::wake();
        }
    }
    #[cfg(not(target_os = "windows"))]
    let _ = on;
}

/// Watches the idle TF2 until it ends or a newer start replaces it.
pub fn watch(app: &AppHandle) {
    let ticket = NEWEST.fetch_add(1, Ordering::SeqCst) + 1;
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        follow(&app, ticket).await;
        // Nothing of Idle mode stays with a TF2 it no longer has.
        if is_newest(ticket) {
            let _ = tokio::task::spawn_blocking(|| rest(false)).await;
        }
    });
}

fn is_newest(ticket: u64) -> bool {
    NEWEST.load(Ordering::SeqCst) == ticket
}

/// One look at TF2, off the async threads: Idle mode's phase, and whether
/// the window is minimized (`None`: no window).
fn see() -> (Option<IdlePhase>, Option<bool>) {
    let running = running::tf2_running() == Some(true);
    (super::observe(running), if running { play::window_state() } else { None })
}

async fn follow(app: &AppHandle, ticket: u64) {
    let state = app.state::<AppState>();
    let mut down = Down::default();
    let mut told_late = false;
    let mut opened: Option<Instant> = None;
    let mut next_ask = Instant::now();
    let mut menus = 0;
    let mut before = Vec::new();
    let (mut off, mut told_why) = (false, false);
    loop {
        let Ok((phase, minimized)) = tokio::task::spawn_blocking(see).await else { return };
        if !is_newest(ticket) {
            return;
        }
        let Some(phase) = phase else {
            log::info!("idle mode: over");
            return;
        };
        let Some(seat) = super::seat() else {
            // Steam still has to start it.
            if phase == IdlePhase::Late && !told_late {
                told_late = true;
                log::warn!("idle mode: no TF2 yet, telling the player");
                join::tell(app, LATE);
            }
            tokio::time::sleep(if told_late { LOOK_EVERY } else { LOOK_FAST }).await;
            continue;
        };
        // An ordinary game: its window and its speed are the player's.
        if phase == IdlePhase::NoServer {
            tokio::time::sleep(LOOK_EVERY).await;
            continue;
        }
        let now = Instant::now();
        if opened.is_none() && seat == Seat::Unasked && auto::signed_in(&state).await {
            super::sit(Seat::Joining);
            opened = Some(now);
            continue;
        }
        if off && seat == Seat::Joining {
            // Auto sent it to a server again, which takes its own time.
            (off, opened, menus) = (false, Some(now), 0);
            before.clear();
        }
        let waited = now.duration_since(*opened.get_or_insert(now));
        let minimize = down.now(minimized, now);
        let may = may_rest(seat, minimized == Some(true), waited);
        let _ = tokio::task::spawn_blocking(move || {
            if minimize {
                play::minimize_window();
            }
            rest(may);
        })
        .await;
        if now >= next_ask {
            let place = if auto::signed_in(&state).await { Some(ask(&state, seat, &mut before).await) } else { None };
            if !is_newest(ticket) {
                return;
            }
            let seen = place.map_or(Seat::Unasked, |place| judge(seat, place, &mut menus, waited));
            if seen != seat && super::sit(seen) {
                log::info!("idle mode: {seen:?} after {} s", waited.as_secs());
                off = matches!(seen, Seat::Out | Seat::Left);
                // Once until it is on a server: Auto keeps trying, all night.
                told_why &= seen != Seat::In;
                if seen == Seat::Out && !std::mem::replace(&mut told_why, true) {
                    tell_why(app, &state).await;
                }
            }
            next_ask = Instant::now() + if seen == Seat::In { ASK_JOINED } else { ASK_JOINING };
        }
        tokio::time::sleep(if waited < KEEP_DOWN { LOOK_FAST } else { LOOK_EVERY }).await;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const EARLY: Duration = Duration::from_secs(30);

    #[test]
    fn the_window_stays_down_while_tf2_loads_then_it_is_the_players() {
        let start = Instant::now();
        let at = |seconds: u64| start + Duration::from_secs(seconds);
        let mut down = Down::default();
        assert!(!down.now(None, at(0)), "no window yet");
        assert!(down.now(Some(false), at(20)));
        assert!(!down.now(Some(false), at(21)), "a busy TF2 gets a moment");
        assert!(!down.now(Some(true), at(24)), "it is down");
        assert!(down.now(Some(false), at(40)), "the join brought it up");
        assert!(!down.now(Some(false), at(111)), "now the player opened it");
        // A player who keeps opening it wins.
        let mut fought = Down::default();
        let times = (0..20).filter(|i| fought.now(Some(false), at(i * 4))).count();
        assert_eq!(times, KEEP_DOWN_TIMES as usize);
    }

    #[test]
    fn a_server_seen_by_titan_is_joined() {
        for seat in [Seat::Joining, Seat::Unasked, Seat::Out, Seat::Left, Seat::In] {
            let mut menus = 1;
            assert_eq!(judge(seat, Place::Server, &mut menus, EARLY), Seat::In);
            assert_eq!(menus, 0);
        }
    }

    #[test]
    fn the_menus_count_as_not_joined_only_after_time_to_load() {
        let mut menus = 0;
        for _ in 0..5 {
            assert_eq!(judge(Seat::Joining, Place::Menu, &mut menus, EARLY), Seat::Joining);
        }
        assert_eq!(judge(Seat::Joining, Place::Menu, &mut menus, JOIN_LIMIT), Seat::Out);
        assert_eq!(judge(Seat::Out, Place::Menu, &mut menus, JOIN_LIMIT), Seat::Out);
    }

    fn server() -> Server {
        serde_json::from_value(serde_json::json!({
            "id": "#1", "serverId": "a", "alias": "", "address": "sea1.example.test:27015",
            "connectUrl": "steam://connect/203.0.113.10:27015", "live": true, "state": null,
        }))
        .expect("server")
    }

    fn game(state: &str, address: Option<&str>) -> MyGame {
        serde_json::from_value(serde_json::json!({ "address": address, "server": null, "state": state })).expect("game")
    }

    #[test]
    fn the_server_tf2_was_on_before_is_not_joined() {
        let (to, old) = (server(), game("server", Some("198.51.100.7:27015")));
        let mut before = Vec::new();
        assert!(is_still_before(Seat::Joining, &old, Some(&to), &mut before));
        assert!(is_still_before(Seat::Joining, &old, None, &mut before), "no server list this time");
        // It never left: that doesn't make it joined after the limit.
        assert!(is_still_before(Seat::Out, &old, None, &mut before));
        assert!(is_still_before(Seat::Unasked, &old, None, &mut before));
        assert_eq!(before.len(), 1);
        // As the menus it ends in Out, where the player hears why.
        let mut menus = 0;
        assert_eq!(judge(Seat::Joining, Place::Menu, &mut menus, EARLY), Seat::Joining);
        assert_eq!(judge(Seat::Joining, Place::Menu, &mut menus, JOIN_LIMIT), Seat::Out);
    }

    #[test]
    fn the_right_server_and_the_players_own_moves_are_joined() {
        let to = server();
        let mut before = vec!["198.51.100.7:27015".to_owned()];
        for at in ["sea1.example.test:27015", "203.0.113.10:27015"] {
            assert!(!is_still_before(Seat::Joining, &game("server", Some(at)), Some(&to), &mut before), "{at}");
        }
        let own = game("server", Some("198.51.100.8:27015"));
        for seat in [Seat::Out, Seat::Unasked, Seat::In, Seat::Left] {
            assert!(!is_still_before(seat, &own, None, &mut before), "{seat:?}");
        }
        // Once joined, no server is the wrong one.
        let old = game("server", Some("198.51.100.7:27015"));
        assert!(!is_still_before(Seat::In, &old, None, &mut before));
        assert!(!is_still_before(Seat::Left, &old, None, &mut before));
        // Steam doesn't say which server, or there is none.
        for state in ["server", "menu", "unknown"] {
            assert!(!is_still_before(Seat::Joining, &game(state, None), Some(&to), &mut before), "{state}");
        }
        assert_eq!(before.len(), 1);
    }

    #[test]
    fn one_look_at_the_menus_is_a_map_change() {
        let mut menus = 0;
        assert_eq!(judge(Seat::In, Place::Menu, &mut menus, EARLY), Seat::In);
        assert_eq!(judge(Seat::In, Place::Server, &mut menus, EARLY), Seat::In);
        assert_eq!(judge(Seat::In, Place::Menu, &mut menus, EARLY), Seat::In);
        assert_eq!(judge(Seat::In, Place::Menu, &mut menus, EARLY), Seat::Left);
    }

    #[test]
    fn no_answer_is_never_called_a_failure() {
        let mut menus = 0;
        assert_eq!(judge(Seat::Joining, Place::Unknown, &mut menus, EARLY), Seat::Joining);
        assert_eq!(judge(Seat::Joining, Place::Unknown, &mut menus, JOIN_LIMIT), Seat::Unasked);
        for seat in [Seat::In, Seat::Out, Seat::Left, Seat::Unasked] {
            assert_eq!(judge(seat, Place::Unknown, &mut menus, JOIN_LIMIT), seat);
        }
    }

    #[test]
    fn rests_only_when_joined_and_out_of_sight() {
        assert!(may_rest(Seat::In, true, EARLY));
        assert!(!may_rest(Seat::In, false, EARLY), "the player looks at it");
        assert!(!may_rest(Seat::Joining, true, EARLY), "it still loads");
        assert!(may_rest(Seat::Unasked, true, JOIN_LIMIT));
    }

    #[test]
    fn says_why_a_server_was_not_joined() {
        let server = |live: bool, players: u32, locked: bool| -> Server {
            serde_json::from_value(serde_json::json!({
                "id": "#1", "serverId": "a", "alias": "", "address": "203.0.113.10:27015", "live": live,
                "state": { "locked": locked, "players": players, "reserved": 1, "slots": 24 },
            }))
            .expect("server")
        };
        for plus in [true, false] {
            assert!(why_not(Some(&server(false, 0, false)), plus, None).contains("offline"));
            assert!(why_not(Some(&server(true, 24, false)), plus, None).contains("full"));
            assert!(why_not(Some(&server(true, 3, true)), plus, None).contains("password"));
            assert!(why_not(Some(&server(true, 3, false)), plus, None).contains("try again"));
            assert!(why_not(None, plus, None).contains("try again"));
            assert!(why_not(Some(&server(true, 3, false)), plus, Some(Why::Banned)).contains("banned"));
        }
        assert!(why_not(Some(&server(true, 23, false)), false, None).contains("only Titan+ seats"));
        assert!(why_not(Some(&server(true, 23, false)), true, None).contains("try again"));
    }
}
