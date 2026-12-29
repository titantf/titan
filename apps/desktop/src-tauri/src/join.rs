//! Joining a server and starting TF2, each step in the log (#1457).
//!
//! - `steam://connect/` takes numbers only: given a DNS name, Steam's own
//!   window stops with a script error and nothing else happens. So a name is
//!   looked up here first ([`numeric`]), and a link never carries one.
//! - Steam reports nothing back. When its own note says TF2 is closed, the
//!   launcher watches that note ([`watch`]) and tells the player when TF2
//!   doesn't come up.
//! - PLAY pressed while a join is still starting TF2 joins that server too,
//!   instead of opening TF2 without it.
//! - Outdated Titan packs are updated before TF2 starts (`before_play.rs`,
//!   #1442): the click is answered and TF2 starts after them.
//! - TF2 isn't started for a server that went offline meanwhile (`gone.rs`).

use std::collections::HashMap;
use std::future::Future;
use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};

use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_dialog::{DialogExt, MessageDialogKind};
use url::Url;

use crate::content::before_play;
use crate::error::{AppError, AppResult};
use crate::launcher::{connect_url, open, start, validate_address, Ask};
use crate::state::AppState;
use crate::steam::running::tf2_running;
use crate::window_chrome::main_window;

mod gone;

/// A sentence about a join or start that went wrong after the click was
/// answered (`src/components/site-connect.tsx` shows it).
pub const EVENT_PROBLEM: &str = "launcher://problem";

/// The site's own join link (`apps/server/src/routes/servers/public.ts`): it
/// leads to `steam://connect/` with the server's numeric address.
pub const JOIN_PATH: &str = "/api/servers/join";

const NOT_FOUND: &str = "Couldn't find that server's address. Check your internet and try again.";
const NOT_STARTED: &str = "TF2 hasn't started yet. Check Steam for a message, then press Play.";

/// Steam's port when an address has none.
const DEFAULT_PORT: u16 = 27015;
const LOOKUP_LIMIT: Duration = Duration::from_secs(5);
const LOOK_EVERY: Duration = Duration::from_secs(2);
/// Steam usually starts TF2 within seconds; past this the player hears of it.
const TELL_AFTER: Duration = Duration::from_secs(60);
/// Steam has started TF2 as late as two minutes after the click.
const GIVE_UP_AFTER: Duration = Duration::from_secs(180);

/// Where the player clicked, for the log.
#[derive(Debug, Clone, Copy)]
pub enum Place {
    Window,
    Tray,
    /// Idle mode's Auto moves on (`idle::auto`).
    Auto,
    /// Idle mode takes over the TF2 that is open (`idle::take_over`).
    Idle,
}

impl Place {
    fn name(self) -> &'static str {
        match self {
            Self::Window => "the window",
            Self::Tray => "the tray",
            Self::Auto => "Auto",
            Self::Idle => "Idle mode",
        }
    }

    /// The player clicked it, not Idle mode.
    fn is_click(self) -> bool {
        matches!(self, Self::Window | Self::Tray)
    }
}

/// Number of the newest click; the log lines of one click share it.
static NEWEST: AtomicU32 = AtomicU32::new(0);

/// The server a click is starting TF2 for, with that click's number.
static WAITING: Mutex<Option<(u32, String)>> = Mutex::new(None);

/// The last address of each name, for when DNS doesn't answer.
static KNOWN: Mutex<Option<HashMap<String, Ipv4Addr>>> = Mutex::new(None);

fn locked<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

fn next_click() -> u32 {
    NEWEST.fetch_add(1, Ordering::SeqCst) + 1
}

fn newest() -> u32 {
    NEWEST.load(Ordering::SeqCst)
}

/// A PLAY pressed while a join is starting TF2 joins that server itself.
fn carry_join(click: u32) {
    if let Some((of, _)) = locked(&WAITING).as_mut() {
        *of = click;
    }
}

/// `click` starts TF2 for no server any more.
fn end_join(click: u32) {
    let mut waiting = locked(&WAITING);
    if waiting.as_ref().is_some_and(|(of, _)| *of == click) {
        *waiting = None;
    }
}

/// Idle mode starts TF2: a click that still waits for updates is over.
pub fn forget() {
    next_click();
    *locked(&WAITING) = None;
}

/// Host and port of a checked address; no port for one that names none, and
/// none for an IPv6 address, which is left as it is.
fn split(address: &str) -> (&str, Option<u16>) {
    match address.rsplit_once(':') {
        Some((host, port)) if !host.contains(':') => (host, port.parse().ok()),
        _ => (address, None),
    }
}

/// `address` with its DNS name replaced by the name's IPv4 address. Numeric
/// addresses come back unchanged.
async fn numeric<F>(address: &str, lookup: impl FnOnce(String, u16) -> F) -> AppResult<String>
where
    F: Future<Output = std::io::Result<Vec<SocketAddr>>>,
{
    let (host, port) = split(address);
    if host.contains([':', '[']) || host.parse::<Ipv4Addr>().is_ok() {
        return Ok(address.to_owned());
    }
    let port = port.unwrap_or(DEFAULT_PORT);
    let name = host.to_ascii_lowercase();
    let why = match tokio::time::timeout(LOOKUP_LIMIT, lookup(name.clone(), port)).await {
        Ok(Ok(found)) => {
            let ip = found.iter().find_map(|at| match at.ip() {
                IpAddr::V4(ip) if !ip.is_unspecified() => Some(ip),
                _ => None,
            });
            if let Some(ip) = ip {
                locked(&KNOWN).get_or_insert_default().insert(name, ip);
                return Ok(format!("{ip}:{port}"));
            }
            "it has no IPv4 address".to_owned()
        }
        Ok(Err(e)) => e.to_string(),
        Err(_) => "DNS did not answer in time".to_owned(),
    };
    let known = locked(&KNOWN).as_ref().and_then(|known| known.get(&name).copied());
    log::warn!("cannot look up {name}: {why}; last known address: {known:?}");
    known.map(|ip| format!("{ip}:{port}")).ok_or_else(|| AppError::invalid(NOT_FOUND))
}

async fn dns(name: String, port: u16) -> std::io::Result<Vec<SocketAddr>> {
    Ok(tokio::net::lookup_host((name, port)).await?.collect())
}

/// `address` for TF2's own `+connect` (Idle mode), without a name to look up.
pub async fn in_numbers(address: &str) -> AppResult<String> {
    numeric(validate_address(address)?, dns).await
}

/// Steam's note, read off the async threads (the registry or a file).
async fn is_running() -> Option<bool> {
    tokio::task::spawn_blocking(tf2_running).await.ok().flatten()
}

fn told(running: Option<bool>) -> &'static str {
    match running {
        Some(true) => "TF2 is open",
        Some(false) => "TF2 is closed",
        None => "Steam doesn't say whether TF2 is open",
    }
}

/// Auto moves the TF2 that is open; one the player closed stays closed.
fn reopens_for_auto(from: Place, running: Option<bool>) -> bool {
    matches!(from, Place::Auto) && running == Some(false)
}

/// The player's launch options, plus the server a join is starting TF2 for.
fn with_join(options: &str, join: Option<&str>) -> String {
    match join {
        Some(address) => format!("{} +connect {address}", options.trim()).trim_start().to_owned(),
        None => options.to_owned(),
    }
}

/// Joins `address` through Steam.
pub async fn connect(app: &AppHandle, state: &AppState, address: &str, from: Place) -> AppResult<()> {
    let click = next_click();
    log::info!("join #{click} from {}: {address:?}", from.name());
    if from.is_click() {
        // The player picked a server: Auto must not move them off it.
        crate::idle::auto::end();
    }
    if validate_address(address).is_ok() && updates_first(app, state, click, from, Some(address)).await {
        return Ok(());
    }
    let done = join(app, state, address, click, from).await;
    if let Err(e) = &done {
        log::error!("join #{click} stopped before Steam: {e}");
        end_join(click);
    }
    done
}

/// Updates outdated packs before TF2 starts. True when the click is answered:
/// the join of `address`, or the start without one, goes on by itself.
async fn updates_first(app: &AppHandle, state: &AppState, click: u32, from: Place, address: Option<&str>) -> bool {
    // Only a closed TF2 can wait: an open one has the old files anyway.
    if !from.is_click() || is_running().await != Some(false) {
        return false;
    }
    if let Some(address) = address {
        *locked(&WAITING) = Some((click, address.to_owned()));
    }
    let packs = before_play::queue_outdated(app, state).await;
    if newest() != click {
        log::info!("#{click}: click #{} replaced it", newest());
        end_join(click);
        return true;
    }
    if packs.is_empty() {
        return false;
    }
    let names: Vec<&str> = packs.iter().map(|pack| pack.name.as_str()).collect();
    log::info!("#{click}: TF2 starts after the update of {}", names.join(", "));
    if matches!(from, Place::Tray) {
        crate::tray::show_main_window(app);
    }
    let (app, address) = (app.clone(), address.map(str::to_owned));
    tauri::async_runtime::spawn(async move {
        if !before_play::wait(&app, click, packs, newest).await {
            log::info!("#{click}: click #{} replaced it", newest());
            end_join(click);
            return;
        }
        let state = app.state::<AppState>();
        let done = match &address {
            Some(address) => join(&app, &state, address, click, from).await,
            None => play(&app, &state, click).await,
        };
        if let Err(e) = done {
            log::error!("#{click} stopped before Steam: {e}");
            end_join(click);
            tell(&app, &e.friendly());
        }
    });
    true
}

async fn join(app: &AppHandle, state: &AppState, address: &str, click: u32, from: Place) -> AppResult<()> {
    let address = validate_address(address)?;
    // Idle mode looks at the server itself before it asks for this.
    let look = async { from.is_click() && gone::is_gone(state, address).await };
    let (is_gone, target) = tokio::join!(look, numeric(address, dns));
    if is_gone {
        return Err(AppError::invalid(gone::OFFLINE));
    }
    let target = target?;
    let url = connect_url(&target)?;
    let running = is_running().await;
    if reopens_for_auto(from, running) {
        return Err(AppError::invalid("TF2 was closed, so Auto does not move it."));
    }
    log::info!("join #{click}: asking Steam for {target}; {}", told(running));
    crate::idle::borrow::before_play(state, running).await;
    open(app, state, Ask::Link(url)).await?;
    log::info!("join #{click}: handed to Steam");
    if from.is_click() {
        // The player plays there: that TF2 is not Idle mode's any more (#4123).
        crate::idle::forget();
    }
    if running == Some(false) {
        watch(app, click, Some(target));
    } else {
        end_join(click);
    }
    Ok(())
}

/// Starts TF2 through Steam with the player's launch options. Pressed while
/// packs are updated first, it skips them.
pub async fn launch(app: &AppHandle, state: &AppState, from: Place) -> AppResult<()> {
    let click = next_click();
    log::info!("play #{click} from {}", from.name());
    carry_join(click);
    if !before_play::skip(app, state).await && updates_first(app, state, click, from, None).await {
        return Ok(());
    }
    let done = play(app, state, click).await;
    if let Err(e) = &done {
        log::error!("play #{click} stopped before Steam: {e}");
        end_join(click);
    }
    done
}

async fn play(app: &AppHandle, state: &AppState, click: u32) -> AppResult<()> {
    let running = is_running().await;
    // An open TF2 takes no options, so there is no join left to carry.
    let waiting = match running {
        Some(false) => locked(&WAITING).clone(),
        _ => None,
    };
    if let Some((join, address)) = &waiting {
        log::info!("play #{click}: carries join #{join} to {address}");
    }
    let join = match waiting {
        // A join that waited for updates still has the server's name.
        Some((_, address)) => {
            let (is_gone, target) = tokio::join!(gone::is_gone(state, &address), numeric(&address, dns));
            if is_gone {
                log::warn!("play #{click}: {address} is offline, starting TF2 without it");
                tell(app, gone::WITHOUT);
            }
            (!is_gone).then(|| target.unwrap_or(address))
        }
        None => None,
    };
    let own = state.settings.read().await.launch_options.clone();
    // The game settings from Downloads go in before the server (#844).
    let with = crate::game_settings::play_options(state, &own, running).await;
    let options = with_join(with.as_deref().unwrap_or(&own), join.as_deref());
    let ask = start(&options)?;
    crate::idle::borrow::before_play(state, running).await;
    // A TF2 started by PLAY is not Idle mode's, whatever ran before.
    crate::idle::forget();
    open(app, state, ask).await?;
    log::info!("play #{click}: handed to Steam; {}", told(running));
    if running == Some(false) {
        watch(app, click, join);
    } else {
        end_join(click);
    }
    Ok(())
}

/// Follows a start until TF2 runs, a newer click replaces it or time is up.
/// `join`: the server it is for; a PLAY in the meantime joins it too.
fn watch(app: &AppHandle, click: u32, join: Option<String>) {
    *locked(&WAITING) = join.map(|address| (click, address));
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        follow(&app, click).await;
        end_join(click);
    });
}

async fn follow(app: &AppHandle, click: u32) {
    let start = Instant::now();
    let mut warned = false;
    loop {
        tokio::time::sleep(LOOK_EVERY).await;
        if newest() != click {
            log::info!("#{click}: click #{} replaced it", newest());
            return;
        }
        let waited = start.elapsed();
        if is_running().await == Some(true) {
            log::info!("#{click}: TF2 started after {} s", waited.as_secs());
            return;
        }
        if waited >= GIVE_UP_AFTER {
            log::warn!("#{click}: still no TF2 after {} s", waited.as_secs());
            return;
        }
        if waited >= TELL_AFTER && !warned {
            warned = true;
            log::warn!("#{click}: no TF2 after {} s, telling the player", waited.as_secs());
            tell(app, NOT_STARTED);
        }
    }
}

/// Shows `text` in the launcher's window, or in a message of its own while
/// the window is in the tray, minimized or let go (`unload`).
pub fn tell(app: &AppHandle, text: &str) {
    let on_screen = main_window(app)
        .is_some_and(|window| window.is_visible().unwrap_or(false) && !window.is_minimized().unwrap_or(false));
    if on_screen && app.emit(EVENT_PROBLEM, text).is_ok() {
        return;
    }
    app.dialog()
        .message(text)
        .title("Titan Launcher")
        .kind(MessageDialogKind::Warning)
        .show(|_| {});
}

/// The address a site link to [`JOIN_PATH`] asks for; empty without one.
pub fn asked_address(link: &Url) -> String {
    link.query_pairs()
        .find(|(key, _)| key == "address")
        .map(|(_, address)| address.into_owned())
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use std::io::{Error, ErrorKind};

    use super::*;

    async fn found(ips: &[&str], port: u16) -> std::io::Result<Vec<SocketAddr>> {
        Ok(ips.iter().map(|ip| SocketAddr::new(ip.parse().expect("ip"), port)).collect())
    }

    async fn no_dns() -> std::io::Result<Vec<SocketAddr>> {
        Err(Error::new(ErrorKind::TimedOut, "no DNS"))
    }

    #[tokio::test]
    async fn numbers_are_never_looked_up() {
        for address in ["203.0.113.7:27015", "203.0.113.7", "[2001:db8::1]:27015"] {
            let kept = numeric(address, |_, _| no_dns()).await;
            assert_eq!(kept.expect("kept"), address);
        }
    }

    #[tokio::test]
    async fn a_name_becomes_its_ipv4_address() {
        let named = numeric("MvM.example.test:27016", |name, port| async move {
            assert_eq!(name, "mvm.example.test");
            found(&["2001:db8::1", "203.0.113.7"], port).await
        });
        assert_eq!(named.await.expect("address"), "203.0.113.7:27016");
        let no_port = numeric("x1000.example.test", |_, port| async move { found(&["203.0.113.8"], port).await });
        assert_eq!(no_port.await.expect("address"), "203.0.113.8:27015");
    }

    #[tokio::test]
    async fn the_last_answer_serves_while_dns_is_down() {
        let first = numeric("kept.example.test:27015", |_, port| async move { found(&["203.0.113.9"], port).await });
        first.await.expect("address");
        let again = numeric("Kept.example.test:27020", |_, _| no_dns()).await;
        assert_eq!(again.expect("kept"), "203.0.113.9:27020");
    }

    #[tokio::test]
    async fn an_unknown_name_is_an_error_never_a_link() {
        let failed = numeric("gone.example.test:27015", |_, _| no_dns()).await.expect_err("no address");
        assert_eq!(failed.friendly(), NOT_FOUND);
        let blocked = numeric("blocked.example.test", |_, port| async move { found(&["0.0.0.0"], port).await });
        assert!(blocked.await.is_err(), "a blocked name");
        let six = numeric("six.example.test", |_, port| async move { found(&["2001:db8::1"], port).await });
        assert!(six.await.is_err(), "TF2 has no IPv6");
    }

    #[test]
    fn play_after_a_join_keeps_the_server() {
        assert_eq!(with_join("-novid", None), "-novid");
        assert_eq!(with_join(" -novid ", Some("203.0.113.7:27015")), "-novid +connect 203.0.113.7:27015");
        assert_eq!(with_join("", Some("203.0.113.7:27015")), "+connect 203.0.113.7:27015");
        assert_eq!(
            start(&with_join("", Some("203.0.113.7:27015"))).expect("start").steam_args(),
            ["-applaunch", "440", "+connect", "203.0.113.7:27015"]
        );
    }

    #[test]
    fn only_the_players_own_click_ends_idle_mode_and_opens_tf2() {
        assert!(Place::Window.is_click() && Place::Tray.is_click());
        assert!(!Place::Auto.is_click() && !Place::Idle.is_click());
        assert!(reopens_for_auto(Place::Auto, Some(false)) && !reopens_for_auto(Place::Auto, Some(true)));
        assert!(!reopens_for_auto(Place::Auto, None) && !reopens_for_auto(Place::Window, Some(false)));
    }

    #[test]
    fn a_later_play_takes_the_join_over() {
        *locked(&WAITING) = Some((1, "203.0.113.7:27015".into()));
        carry_join(2);
        end_join(1);
        assert_eq!(*locked(&WAITING), Some((2, "203.0.113.7:27015".into())), "the join's own end keeps it");
        end_join(2);
        assert_eq!(*locked(&WAITING), None);
        carry_join(3);
        assert_eq!(*locked(&WAITING), None);
    }

    #[test]
    fn the_sites_join_link_names_the_address() {
        let link = |text: &str| asked_address(&Url::parse(text).expect("link"));
        assert_eq!(link("https://titan.tf/api/servers/join?address=mvm.titan.tf%3A27015"), "mvm.titan.tf:27015");
        assert_eq!(link("https://titan.tf/api/servers/join"), "");
    }
}
