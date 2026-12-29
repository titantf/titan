//! Idle mode's Auto (#1691): titan.tf names the server that needs players
//! most, and the idle TF2 follows.
//!
//! `POST /api/servers/auto-seed/next` says where to be and when to ask again
//! (`packages/contracts/src/auto-seed.ts`). It picks, reserves and limits;
//! nothing of that is decided here. It gets this PC's ping to each server and
//! answers with a server's id, never an address: the address comes from the
//! launcher's own live list. A move is the same `steam://connect/` link as a
//! join, so TF2 stays open.
//!
//! This runs here and not in the page, which is gone while the launcher is in
//! the tray (`unload`). While it asks, titan.tf leaves the account's moves to
//! the launcher, so it says when it is done ([`STOP`]): Stop, PLAY, a join,
//! TF2 closed, signed out or the launcher quits.

use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use tauri::{AppHandle, Manager};
use tokio::sync::Notify;

use super::{can_idle_on, Seat};
use crate::error::{AppError, AppResult};
use crate::launcher::{self, Server};
use crate::state::AppState;
use crate::steam::running;
use crate::{api, join, ping, play};

/// What the UI sends, and the settings keep, in place of a server's id.
pub const PICK: &str = "auto";

const NEXT: &str = "/servers/auto-seed/next";
pub const STOP: &str = "/servers/auto-seed/stop";

/// `AUTO_SEED_MIN_ASK_SECONDS`: never asked more often.
const MIN_ASK: Duration = Duration::from_secs(60);
/// titan.tf takes the account back after 10 minutes without a question.
const MAX_ASK: Duration = Duration::from_secs(8 * 60);
/// How often Auto looks whether TF2 still runs.
const LOOK_EVERY: Duration = Duration::from_secs(5);
/// The highest ping the API takes, in ms.
const MAX_PING: u32 = 5000;
/// What quitting waits for the last word to titan.tf.
const QUIT_LIMIT: Duration = Duration::from_secs(2);
/// After a move, how many seconds a minimized TF2 is kept minimized.
const KEEP_DOWN_LOOKS: u32 = 10;

/// The launcher's own reasons, beside the API's.
const OFFLINE: &str = "offline";
const SIGNED_OUT: &str = "signedOut";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Place {
    pub id: String,
    pub name: String,
}

/// The extra XP on that server.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Boost {
    pub active_players: u32,
    pub ends_at_players: u32,
    pub percent: u32,
    pub xp_left_today: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
enum Action {
    Stay,
    Move,
    None,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Answer {
    action: Action,
    boost: Option<Boost>,
    check_again_at: String,
    reason: String,
    server: Option<Place>,
}

/// What the UI shows of Auto (`GameRun::auto`); it has the words for each reason.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Shown {
    pub boost: Option<Boost>,
    pub reason: String,
    pub server: Place,
}

/// Where Auto starts, and how long until it asks again.
pub struct First {
    ticket: u64,
    shown: Shown,
    wait: Duration,
}

impl First {
    pub fn server_id(&self) -> &str {
        &self.shown.server.id
    }
}

struct Run {
    ticket: u64,
    shown: Shown,
}

static RUN: Mutex<Option<Run>> = Mutex::new(None);
/// Number of the newest start, so an older one's task ends.
static NEWEST: AtomicU64 = AtomicU64::new(0);
/// Auto ended: its task need not wait for the next look.
static WAKE: Notify = Notify::const_new();

fn run() -> MutexGuard<'static, Option<Run>> {
    RUN.lock().unwrap_or_else(PoisonError::into_inner)
}

pub fn shown() -> Option<Shown> {
    run().as_ref().map(|run| run.shown.clone())
}

/// Auto is over; its task tells titan.tf.
pub fn end() {
    if run().take().is_some() {
        WAKE.notify_one();
    }
}

/// Ends Auto at sign-out; true when it ran, so titan.tf has to hear [`STOP`].
/// Its own task can't say it any more: the session is gone by then.
pub fn leave() -> bool {
    let ran = run().take().is_some();
    if ran {
        WAKE.notify_one();
    }
    ran
}

/// The launcher quits. TF2 stays where it is.
pub fn quit(app: &AppHandle) {
    if run().take().is_none() {
        return;
    }
    let Some(state) = app.try_state::<AppState>() else { return };
    tauri::async_runtime::block_on(async {
        let _ = tokio::time::timeout(QUIT_LIMIT, tell_stop(&state)).await;
    });
}

pub(super) async fn signed_in(state: &AppState) -> bool {
    let site = state.settings.read().await.site_origin();
    state.session.read().await.as_ref().is_some_and(|session| session.origin == site)
}

/// Lets titan.tf have the account's moves back.
pub async fn tell_stop(state: &AppState) {
    if !signed_in(state).await {
        return;
    }
    if let Err(e) = api::post_json(state, STOP, &json!({})).await {
        log::warn!("auto: titan.tf didn't hear the stop: {e}");
    }
}

/// A server's id as the API takes it.
fn is_id(id: &str) -> bool {
    id.len() == 24 && id.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
}

/// The question: where the player is, and the ping to each server that answered.
fn question(current: Option<&str>, pings: impl IntoIterator<Item = (String, Option<u32>)>) -> Value {
    let pings: Map<String, Value> = pings
        .into_iter()
        .filter_map(|(id, ms)| Some((id, ms.filter(|ms| *ms <= MAX_PING)?.into())))
        .collect();
    json!({ "current": current.filter(|id| is_id(id)), "pings": pings })
}

async fn ask(state: &AppState, servers: &[Server], current: Option<&str>) -> AppResult<Answer> {
    if !signed_in(state).await {
        return Err(AppError::NotSignedIn);
    }
    let (ids, addresses): (Vec<String>, Vec<String>) = servers
        .iter()
        .filter(|server| can_idle_on(server) && is_id(&server.server_id))
        .take(ping::MAX_SERVERS)
        .map(|server| (server.server_id.clone(), server.connect_target().to_owned()))
        .unzip();
    let pings = ping::measure(addresses).await;
    let body = question(current, ids.into_iter().zip(pings.into_iter().map(|ping| ping.ms)));
    api::send_json(state, reqwest::Method::POST, NEXT, Some(&body), &api::new_idempotency_key()).await
}

/// Seconds since 1970 of the API's times ("2026-12-23T14:00:00.000Z").
fn unix_seconds(iso: &str) -> Option<i64> {
    let (date, time) = iso.strip_suffix('Z')?.split_once('T')?;
    let numbers = |text: &str, mark: char| -> Option<[i64; 3]> {
        let parts: Vec<i64> = text.split(mark).map(|part| part.parse().ok()).collect::<Option<_>>()?;
        parts.try_into().ok()
    };
    let [year, month, day] = numbers(date, '-')?;
    let [hour, minute, second] = numbers(time.split('.').next()?, ':')?;
    if !(1970..=9999).contains(&year) || !(1..=12).contains(&month) || !(1..=31).contains(&day) {
        return None;
    }
    // Years that start in March, so the leap day comes last.
    let year = if month <= 2 { year - 1 } else { year };
    let day_of_year = (153 * ((month + 9) % 12) + 2) / 5 + day - 1;
    let days = year * 365 + year / 4 - year / 100 + year / 400 + day_of_year - 719_468;
    Some(days * 86_400 + hour * 3600 + minute * 60 + second)
}

/// How long until the next question. A PC with a wrong clock still asks
/// between [`MIN_ASK`] and [`MAX_ASK`].
fn wait_until(check_again_at: &str, now: SystemTime) -> Duration {
    let now = now.duration_since(UNIX_EPOCH).map_or(0, |since| since.as_secs());
    unix_seconds(check_again_at)
        .and_then(|at| u64::try_from(at).ok())
        .map_or(MIN_ASK, |at| Duration::from_secs(at.saturating_sub(now)))
        .clamp(MIN_ASK, MAX_ASK)
}

/// The server a start goes to, or why there is none.
fn start_place(answer: &Answer) -> Result<Place, &'static str> {
    const NONE: &str = "No server needs players right now. Pick one yourself, or try again later.";
    const MOVED_ENOUGH: &str = "Auto moved you enough for this hour. Pick a server yourself, or try again later.";
    match (answer.action, answer.reason.as_str()) {
        (_, "playing") => Err("Titan still sees you in a game. Try again in a minute."),
        (_, "off") => Err("Auto is switched off right now. Pick a server yourself."),
        (Action::None, "hourlyLimit") => Err(MOVED_ENOUGH),
        (Action::None, _) => Err(NONE),
        (Action::Stay | Action::Move, _) => answer.server.clone().ok_or(NONE),
    }
}

/// Asks where to start. Once this answers, titan.tf counts Auto as on: call
/// [`follow`] or [`tell_stop`].
pub async fn first(state: &AppState, servers: &[Server]) -> AppResult<First> {
    let ticket = NEWEST.fetch_add(1, Ordering::SeqCst) + 1;
    let answer = ask(state, servers, None).await?;
    log::info!("auto: starts with {:?}, {}", answer.action, answer.reason);
    match start_place(&answer) {
        Ok(server) => Ok(First {
            ticket,
            wait: wait_until(&answer.check_again_at, SystemTime::now()),
            shown: Shown { boost: answer.boost, reason: answer.reason, server },
        }),
        Err(why) => {
            tell_stop(state).await;
            Err(AppError::invalid(why))
        }
    }
}

/// Follows titan.tf's answers until Auto ends.
pub fn follow(app: &AppHandle, first: First) {
    let First { ticket, shown, mut wait } = first;
    *run() = Some(Run { ticket, shown });
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let state = app.state::<AppState>();
        while rest(ticket, wait).await {
            wait = match step(&app, &state, ticket).await {
                Ok(wait) => wait,
                Err(e) => {
                    log::warn!("auto: no answer: {e}");
                    let reason = why_no_answer(&e);
                    update(ticket, |shown| {
                        shown.boost = None;
                        shown.reason = reason.to_owned();
                    });
                    MIN_ASK
                }
            };
        }
        log::info!("auto: over");
        // A newer start has already asked titan.tf: its Auto stays on.
        if NEWEST.load(Ordering::SeqCst) == ticket {
            tell_stop(&state).await;
        }
    });
}

fn why_no_answer(e: &AppError) -> &'static str {
    match e {
        AppError::NotSignedIn | AppError::Api { status: 401, .. } => SIGNED_OUT,
        _ => OFFLINE,
    }
}

fn is_current(ticket: u64) -> bool {
    run().as_ref().is_some_and(|run| run.ticket == ticket)
}

fn update(ticket: u64, change: impl FnOnce(&mut Shown)) {
    if let Some(run) = run().as_mut().filter(|run| run.ticket == ticket) {
        change(&mut run.shown);
    }
}

/// Waits for the next question; false once Auto is over.
async fn rest(ticket: u64, wait: Duration) -> bool {
    let until = Instant::now() + wait;
    loop {
        let left = until.saturating_duration_since(Instant::now());
        let nap = if left.is_zero() { LOOK_EVERY } else { left.min(LOOK_EVERY) };
        let _ = tokio::time::timeout(nap, WAKE.notified()).await;
        let running = tokio::task::spawn_blocking(running::tf2_running).await.ok().flatten();
        super::observe(running == Some(true));
        if !is_current(ticket) {
            return false;
        }
        // TF2 closed, or it opened without a server: nothing to move.
        if !super::is_on() || super::is_lost() {
            end();
            return false;
        }
        if Instant::now() >= until && super::is_running() {
            return true;
        }
    }
}

/// TF2 left its server or never got there ([`super::keep`]).
fn is_off(seat: Option<Seat>) -> bool {
    matches!(seat, Some(Seat::Out | Seat::Left))
}

/// The server titan.tf is told the player is on. None once TF2 isn't there:
/// titan.tf would answer "stay", so TF2 would never be sent back.
fn current_of(shown: Option<Shown>, seat: Option<Seat>) -> Option<String> {
    shown.filter(|_| !is_off(seat)).map(|shown| shown.server.id)
}

/// One question and what follows from it; how long until the next one.
async fn step(app: &AppHandle, state: &AppState, ticket: u64) -> AppResult<Duration> {
    let servers = launcher::fetch_servers(state).await?;
    let current = current_of(shown(), super::seat());
    let answer = ask(state, &servers, current.as_deref()).await?;
    let wait = wait_until(&answer.check_again_at, SystemTime::now());
    // Stop or PLAY was pressed while titan.tf thought about it.
    if !is_current(ticket) {
        return Ok(wait);
    }
    let moves = answer.action == Action::Move;
    if moves {
        let place = answer.server.as_ref();
        let Some(server) = place.and_then(|to| servers.iter().find(|s| s.server_id == to.id && can_idle_on(s))) else {
            log::warn!("auto: the server to move to can't be joined now");
            return Ok(wait);
        };
        move_to(app, state, server.connect_target()).await?;
    }
    update(ticket, |shown| {
        shown.boost = answer.boost;
        shown.reason = answer.reason;
        if let Some(server) = answer.server {
            shown.server = server;
        }
    });
    // On its way again: `keep` gives it the time to join.
    if moves && is_current(ticket) && is_off(super::seat()) {
        super::sit(Seat::Joining);
    }
    Ok(wait)
}

/// Sends the TF2 that runs to `address`, minimized when it was.
async fn move_to(app: &AppHandle, state: &AppState, address: &str) -> AppResult<()> {
    let minimized = tokio::task::spawn_blocking(play::window_minimized).await?;
    join::connect(app, state, address, join::Place::Auto).await?;
    if minimized {
        tauri::async_runtime::spawn(async {
            for _ in 0..KEEP_DOWN_LOOKS {
                tokio::time::sleep(Duration::from_secs(1)).await;
                let up = tokio::task::spawn_blocking(|| !play::window_minimized() && play::minimize_window());
                if up.await.unwrap_or(true) {
                    return;
                }
            }
        });
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    const ID: &str = "65f0a1b2c3d4e5f6a7b8c9d0";

    fn answer(action: &str, reason: &str, server: bool) -> Answer {
        serde_json::from_value(json!({
            "action": action,
            "boost": { "activePlayers": 1, "endsAtPlayers": 12, "percent": 40, "xpLeftToday": 3000 },
            "checkAgainAt": "2026-12-23T14:00:00.000Z",
            "reason": reason,
            "reservedUntil": null,
            "server": server.then(|| json!({ "id": ID, "name": "Titan SEA #2" })),
        }))
        .expect("answer")
    }

    #[test]
    fn asks_with_the_server_and_the_pings_that_answered() {
        let pings = [("a".to_owned(), Some(42)), ("b".to_owned(), None), ("c".to_owned(), Some(MAX_PING + 1))];
        assert_eq!(question(Some(ID), pings), json!({ "current": ID, "pings": { "a": 42 } }));
        assert_eq!(question(None, []), json!({ "current": null, "pings": {} }));
        assert_eq!(question(Some("sea1"), [])["current"], Value::Null);
    }

    #[test]
    fn only_ids_the_api_takes_are_sent() {
        assert!(is_id(ID));
        for bad in ["", "sea1", "65F0A1B2C3D4E5F6A7B8C9D0", "65f0a1b2c3d4e5f6a7b8c9d", "65f0a1b2c3d4e5f6a7b8c9dg"] {
            assert!(!is_id(bad), "{bad}");
        }
    }

    #[test]
    fn a_start_goes_where_titan_says_or_says_why_not() {
        for (action, reason) in [("move", "needed"), ("stay", "helping"), ("stay", "minStay")] {
            assert_eq!(start_place(&answer(action, reason, true)).expect("place").id, ID, "{reason}");
        }
        for (action, reason, server) in
            [("none", "noServer", false), ("none", "off", false), ("stay", "playing", true), ("move", "needed", false)]
        {
            assert!(start_place(&answer(action, reason, server)).is_err(), "{reason}");
        }
        let limit = start_place(&answer("none", "hourlyLimit", false)).expect_err("no place");
        assert!(limit.contains("this hour"), "{limit}");
    }

    #[test]
    fn reads_the_apis_times() {
        assert_eq!(unix_seconds("1970-01-01T00:00:00Z"), Some(0));
        assert_eq!(unix_seconds("2024-02-29T12:00:00.000Z"), Some(1_709_208_000));
        assert_eq!(unix_seconds("2026-12-23T14:00:00.123Z"), Some(1_798_034_400));
        for bad in ["", "soon", "2026-12-23", "2026-13-01T00:00:00Z", "2026-12-23T14:00Z", "2026-12-23T14:00:00+08:00"] {
            assert_eq!(unix_seconds(bad), None, "{bad}");
        }
    }

    #[test]
    fn asks_again_when_told_within_its_limits() {
        let at = |seconds: u64| UNIX_EPOCH + Duration::from_secs(1_798_034_400 - seconds);
        let wait = |now| wait_until("2026-12-23T14:00:00.000Z", now);
        assert_eq!(wait(at(120)), Duration::from_secs(120));
        assert_eq!(wait(at(5)), MIN_ASK);
        assert_eq!(wait(at(3600)), MAX_ASK);
        assert_eq!(wait(at(0) + Duration::from_secs(900)), MIN_ASK, "a clock that is ahead");
        assert_eq!(wait_until("soon", at(0)), MIN_ASK);
    }

    #[test]
    fn the_ui_gets_the_servers_name_and_boost() {
        let Answer { boost, reason, server, .. } = answer("stay", "helping", true);
        let shown = Shown { boost, reason, server: server.expect("server") };
        assert_eq!(
            serde_json::to_value(shown).expect("json"),
            json!({
                "boost": { "activePlayers": 1, "endsAtPlayers": 12, "percent": 40, "xpLeftToday": 3000 },
                "reason": "helping",
                "server": { "id": ID, "name": "Titan SEA #2" },
            })
        );
    }

    #[test]
    fn a_tf2_that_is_off_its_server_is_on_none() {
        let Answer { boost, reason, server, .. } = answer("move", "needed", true);
        let shown = Shown { boost, reason, server: server.expect("server") };
        for seat in [None, Some(Seat::Unasked), Some(Seat::Joining), Some(Seat::In)] {
            assert_eq!(current_of(Some(shown.clone()), seat).as_deref(), Some(ID), "{seat:?}");
        }
        for seat in [Seat::Out, Seat::Left] {
            assert_eq!(current_of(Some(shown.clone()), Some(seat)), None, "{seat:?}");
        }
        assert_eq!(current_of(None, Some(Seat::In)), None);
    }

    #[test]
    fn no_answer_says_whether_to_sign_in() {
        assert_eq!(why_no_answer(&AppError::NotSignedIn), SIGNED_OUT);
        let api = |status| AppError::Api { status, code: "X".into(), message: String::new() };
        assert_eq!(why_no_answer(&api(401)), SIGNED_OUT);
        assert_eq!(why_no_answer(&api(503)), OFFLINE);
        assert_eq!(why_no_answer(&AppError::Offline), OFFLINE);
    }
}
