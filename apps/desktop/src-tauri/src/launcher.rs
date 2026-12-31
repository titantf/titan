//! Server browser data, favorites and the `steam://` links; `join` uses them
//! to join servers and start TF2.

use std::collections::HashMap;
use std::sync::atomic::{AtomicUsize, Ordering};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, State};
use tauri_plugin_opener::OpenerExt;

use crate::error::{AppError, AppResult};
use crate::{api, favorite_sync, favorites, join, tf2};
use crate::offline::{Keep, SERVERS_PATH};
use crate::settings::{validate_launch_options, FavoriteServer};
use crate::state::AppState;
use crate::steam::{self, bottles, TF2_APP_ID};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ServerState {
    #[serde(default)]
    pub map: String,
    #[serde(default)]
    pub map_name: String,
    #[serde(default)]
    pub hostname: String,
    #[serde(default)]
    pub players: u32,
    /// Players still loading in; not part of `players`.
    #[serde(default)]
    pub connecting: u32,
    #[serde(default)]
    pub slots: u32,
    /// The last free slots, kept for Titan+ and staff.
    #[serde(default)]
    pub reserved: u32,
    #[serde(default)]
    pub bots: u32,
    #[serde(default)]
    pub locked: bool,
    #[serde(default)]
    pub status: String,
    /// The map's picture from the maps database; None when it has none.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub map_cover: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Server {
    pub id: String,
    pub server_id: String,
    pub alias: String,
    pub address: String,
    /// The site's `steam://connect/` link: the numeric address even when
    /// `address` is a name. Empty from an older server.
    #[serde(default)]
    pub connect_url: String,
    #[serde(default)]
    pub region: String,
    /// The region's display name from the API's `region-<code>` section
    /// (e.g. "Southeast Asia (Singapore)"); empty when it has none.
    #[serde(default)]
    pub region_name: String,
    /// Who hosts the machine, as the API reports it (e.g. "Azure").
    #[serde(default)]
    pub host: String,
    #[serde(default)]
    pub country_id: String,
    #[serde(default)]
    pub live: bool,
    #[serde(default)]
    pub featured: bool,
    #[serde(default)]
    pub tags: Vec<String>,
    /// Runs today's daily raid gamemode, so Home's raid card can join it.
    #[serde(default)]
    pub daily_raid: bool,
    pub state: Option<ServerState>,
}

#[derive(Deserialize)]
struct ServersResponse {
    servers: Vec<Server>,
    #[serde(default)]
    sections: Vec<Section>,
}

#[derive(Deserialize)]
struct Section {
    key: String,
    #[serde(default)]
    title: String,
}

impl ServersResponse {
    /// The servers, each with its region's name from the `region-<code>` sections.
    fn into_servers(self) -> Vec<Server> {
        let names: HashMap<String, String> = self
            .sections
            .into_iter()
            .filter_map(|s| Some((s.key.strip_prefix("region-")?.to_owned(), s.title)))
            .collect();
        self.servers
            .into_iter()
            .map(|mut server| {
                if let Some(name) = names.get(&server.region) {
                    server.region_name.clone_from(name);
                }
                server
            })
            .collect()
    }
}

/// `host[:port]` where host is an IPv4/IPv6 literal or DNS name (a server's
/// connect alias may omit the port; Steam then uses 27015).
pub fn validate_address(address: &str) -> AppResult<&str> {
    let address = address.trim();
    let (host, port_ok) = match address.rsplit_once(':') {
        Some((host, port)) => (host, port.parse::<u16>().is_ok_and(|p| p > 0)),
        None => (address, true),
    };
    let host_ok = !host.is_empty()
        && host.len() <= 253
        && host
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '[' | ']' | ':'));
    if port_ok && host_ok {
        Ok(address)
    } else {
        Err(AppError::invalid("That server's address isn't valid."))
    }
}

/// What `steam://connect/` dials for a server: its alias when that is a host
/// Steam can dial (older servers used a DNS name), else its address. The API
/// now sends display names ("titan.tf HK | MvM") as the alias, which
/// [`validate_address`] refuses. Mirrored by `connectTarget` in
/// `src/lib/servers.ts`.
pub fn connect_target<'a>(alias: &'a str, address: &'a str) -> &'a str {
    match validate_address(alias) {
        Ok(alias) if !alias.is_empty() => alias,
        _ => address.trim(),
    }
}

impl Server {
    pub fn connect_target(&self) -> &str {
        connect_target(&self.alias, &self.address)
    }
}

pub fn connect_url(address: &str) -> AppResult<String> {
    Ok(format!("steam://connect/{}", validate_address(address)?))
}

/// What Steam is asked to do.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Ask {
    /// A `steam://` link.
    Link(String),
    /// `steam.exe -applaunch 440 <options>`: Valve's own way to start a game
    /// with options beside the ones the player saved there. In a player's
    /// log, options behind a `steam://rungameid/` link never reached TF2
    /// (#1593); what it really got is checked in `idle`.
    Start(String),
}

/// Starts TF2, with these options on top of the player's own in Steam.
pub fn start(options: &str) -> AppResult<Ask> {
    validate_launch_options(options)?;
    Ok(match options.trim() {
        "" => Ask::Link(format!("steam://rungameid/{TF2_APP_ID}")),
        options => Ask::Start(options.to_owned()),
    })
}

/// The options as single arguments: split at spaces, except inside quotes.
fn words(options: &str) -> Vec<String> {
    let mut words = Vec::new();
    let mut word: Option<String> = None;
    let mut quoted = false;
    for c in options.chars() {
        match c {
            '"' => {
                quoted = !quoted;
                word.get_or_insert_default();
            }
            c if c.is_whitespace() && !quoted => words.extend(word.take()),
            c => word.get_or_insert_default().push(c),
        }
    }
    words.extend(word);
    words
}

impl Ask {
    /// The arguments for `steam.exe`.
    pub fn steam_args(&self) -> Vec<String> {
        match self {
            Self::Link(link) => vec!["--".into(), link.clone()],
            Self::Start(options) => {
                ["-applaunch".into(), TF2_APP_ID.into()].into_iter().chain(words(options)).collect()
            }
        }
    }
}

impl std::fmt::Display for Ask {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Link(link) => f.write_str(link),
            Self::Start(options) => write!(f, "steam -applaunch {TF2_APP_ID} {options}"),
        }
    }
}

/// Hands TF2's options to Steam's own program.
#[cfg(windows)]
fn run_steam(ask: &Ask) -> AppResult<()> {
    let steam = steam::program().ok_or_else(|| AppError::invalid("Couldn't find Steam on this PC. Open Steam once, then try again."))?;
    std::process::Command::new(&steam)
        .args(ask.steam_args())
        .current_dir(steam.parent().unwrap_or(&steam))
        .spawn()
        .map(drop)
        .map_err(|e| AppError::open("Steam", e))
}

#[cfg(not(windows))]
fn run_steam(ask: &Ask) -> AppResult<()> {
    let commands = steam_commands(dirs::home_dir().as_deref());
    let mut child = spawn_first(&commands, &ask.steam_args()).map_err(|e| AppError::open("Steam", e))?;
    // Collected in the background, so no finished process is left behind.
    std::thread::spawn(move || child.wait());
    Ok(())
}

/// How Steam's own program is started, first choice first. A Flatpak puts no
/// `steam` on the PATH; its folder in `home` tells that Steam is one.
#[cfg(not(windows))]
fn steam_commands(home: Option<&std::path::Path>) -> Vec<&'static [&'static str]> {
    const FLATPAK: &str = "com.valvesoftware.Steam";
    let mut commands: Vec<&'static [&'static str]> = vec![&["steam"]];
    if home.is_some_and(|home| home.join(".var/app").join(FLATPAK).is_dir()) {
        commands.push(&["flatpak", "run", FLATPAK]);
    }
    commands
}

/// Starts the first of `commands` that is on this PC, with `args` behind it.
/// With none of them there, the error is the first one's.
#[cfg(not(windows))]
fn spawn_first(commands: &[&[&str]], args: &[String]) -> std::io::Result<std::process::Child> {
    let mut missing = None;
    for command in commands {
        let Some((program, first)) = command.split_first() else { continue };
        match std::process::Command::new(program).args(first).args(args).spawn() {
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                missing.get_or_insert(e);
            }
            started => return started,
        }
    }
    Err(missing.unwrap_or_else(|| std::io::ErrorKind::NotFound.into()))
}

/// Asks Steam. On a Mac the Steam that has TF2 is inside a Wine bottle, which
/// the system knows nothing about, so it is asked there.
pub(crate) async fn open(app: &AppHandle, state: &AppState, ask: Ask) -> AppResult<()> {
    if cfg!(target_os = "macos") {
        let manual = state.settings.read().await.tf2_path.clone();
        let log = crate::portable::log_dir(app)?.join("steam-in-wine.log");
        let args = ask.steam_args();
        let opened = tokio::task::spawn_blocking(move || -> AppResult<bool> {
            let scan = steam::scan();
            let bottle = tf2::resolve_in(&scan, manual.as_deref())
                .ok()
                .and_then(|install| tf2::bottle_of(&install, &scan));
            match bottle {
                Some(bottle) => bottles::ask_steam(&bottle, &args, &log).map(|()| true),
                None => Ok(false),
            }
        })
        .await??;
        if opened {
            return Ok(());
        }
    }
    log::info!("opening {ask}");
    match ask {
        Ask::Link(link) => app.opener().open_url(link, None::<&str>).map_err(|e| AppError::open("Steam", e)),
        ask @ Ask::Start(_) => tokio::task::spawn_blocking(move || run_steam(&ask)).await?,
    }
}

/// `GET /api/servers`: every listed server with its region's name. The last
/// known list while titan.tf can't be reached (#1380).
pub async fn fetch_servers(state: &AppState) -> AppResult<Vec<Server>> {
    // Logged when the count changes, not on every 30 s poll.
    static LAST_COUNT: AtomicUsize = AtomicUsize::new(usize::MAX);
    let kept = api::get_kept(state, SERVERS_PATH, api::MAX_JSON_BYTES, Keep::Public).await?;
    let response: ServersResponse = kept.value;
    let count = response.servers.len();
    if LAST_COUNT.swap(count, Ordering::Relaxed) != count {
        log::info!("servers: {count} from {}", state.settings.read().await.site_origin());
    }
    Ok(response.into_servers())
}

/// The live server list. Saved favourites that no longer match a server
/// (say a display name where an address belongs) are repaired from it, then
/// brought in line with the account.
#[tauri::command]
pub async fn list_servers(app: AppHandle, state: State<'_, AppState>) -> AppResult<Vec<Server>> {
    let servers = fetch_servers(&state).await?;
    favorites::heal_saved(&app, &state, &servers).await;
    favorite_sync::spawn(&app, false);
    Ok(servers)
}

#[tauri::command]
pub async fn connect_server(app: AppHandle, state: State<'_, AppState>, address: String) -> AppResult<()> {
    join::connect(&app, &state, &address, join::Place::Window).await
}

#[tauri::command]
pub async fn launch_tf2(app: AppHandle, state: State<'_, AppState>) -> AppResult<()> {
    join::launch(&app, &state, join::Place::Window).await
}

/// Adds or removes a favorite (matched by server id or address); returns the
/// new list. The tray and the UI follow at once; signed in, the account saves
/// it too, and a refusal (the list is full) takes it back.
#[tauri::command]
pub async fn toggle_favorite(
    app: AppHandle,
    state: State<'_, AppState>,
    address: String,
    name: String,
    server_id: Option<String>,
) -> AppResult<Vec<FavoriteServer>> {
    let favorite = FavoriteServer::new(&address, &name, server_id.as_deref().unwrap_or_default())?;
    let favorites = {
        let mut settings = state.settings.write().await;
        let server_id = favorite.server_id.clone();
        let added = favorites::toggle(&mut settings.favorites, favorite);
        favorite_sync::note_change(&mut settings, &server_id, added);
        settings.save(&state.settings_path).await?;
        settings.favorites.clone()
    };
    crate::tray::refresh(&app, &favorites);
    let _ = app.emit(favorites::EVENT_FAVORITES_CHANGED, &favorites);
    favorite_sync::sync_change(&app, &state).await?;
    Ok(state.settings.read().await.favorites.clone())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn addresses() {
        assert!(validate_address("74.91.123.229:27015").is_ok());
        assert!(validate_address("eu1.titan.tf:27015").is_ok());
        assert!(validate_address("[2001:db8::1]:27015").is_ok());
        // Connect aliases may omit the port.
        assert!(validate_address("us1.titan.tf").is_ok());
        assert!(validate_address("1.2.3.4").is_ok());
        for bad in ["", ":27015", "1.2.3.4:0", "1.2.3.4:99999", "1.2.3.4:x", "evil/../x:1", "a b:1", "x:27015;rm", "a/b"] {
            assert!(validate_address(bad).is_err(), "{bad}");
        }
        assert_eq!(connect_url("1.2.3.4:27015").expect("ok"), "steam://connect/1.2.3.4:27015");
    }

    #[test]
    fn connect_target_skips_display_name_aliases() {
        // Live API (Dec 2026): the alias is the display name.
        assert_eq!(connect_target("titan.tf HK | MvM", "20.205.106.123:27015"), "20.205.106.123:27015");
        assert_eq!(connect_target("titan.tf HK | x1000", "20.239.95.250:27015"), "20.239.95.250:27015");
        assert_eq!(connect_target("EU #1", "1.2.3.4:27015"), "1.2.3.4:27015");
        // A dialable alias still wins; empty falls back to the address.
        assert_eq!(connect_target("eu1.titan.tf:27015", "1.2.3.4:27015"), "eu1.titan.tf:27015");
        assert_eq!(connect_target(" us1.titan.tf ", "1.2.3.4:27015"), "us1.titan.tf");
        assert_eq!(connect_target("", " 1.2.3.4:27015 "), "1.2.3.4:27015");
        assert_eq!(connect_target("   ", "1.2.3.4:27015"), "1.2.3.4:27015");
        let json = r##"{"id":"f4a2","serverId":"s1","alias":"titan.tf HK | MvM","address":"20.205.106.123:27015","connectUrl":"steam://connect/20.205.106.123:27015","state":null}"##;
        let server: Server = serde_json::from_str(json).expect("parse");
        assert!(connect_url(server.connect_target()).is_ok());
        assert!(connect_url(&server.alias).is_err());
    }

    #[test]
    fn options_go_through_applaunch_and_a_bare_start_through_the_link() {
        assert_eq!(start(" ").expect("ok"), Ask::Link("steam://rungameid/440".into()));
        let ask = start(" -novid +exec titan ").expect("ok");
        assert_eq!(ask.steam_args(), ["-applaunch", "440", "-novid", "+exec", "titan"]);
        assert_eq!(ask.to_string(), "steam -applaunch 440 -novid +exec titan");
        assert!(start("a\u{7}").is_err());
    }

    #[test]
    fn a_quoted_option_stays_one_argument() {
        assert_eq!(words(r#"-novid  +name "two words" -x"#), ["-novid", "+name", "two words", "-x"]);
        assert_eq!(words(r#"+name "" -x"#), ["+name", "", "-x"]);
        assert!(words("  ").is_empty());
    }

    #[cfg(not(windows))]
    #[test]
    fn a_flatpak_steam_is_started_through_flatpak() {
        let home = tempfile::tempdir().expect("tempdir");
        assert_eq!(steam_commands(None), [["steam"].as_slice()]);
        assert_eq!(steam_commands(Some(home.path())), [["steam"].as_slice()]);
        std::fs::create_dir_all(home.path().join(".var/app/com.valvesoftware.Steam")).expect("mkdir");
        assert_eq!(
            steam_commands(Some(home.path())),
            [["steam"].as_slice(), ["flatpak", "run", "com.valvesoftware.Steam"].as_slice()]
        );
    }

    #[cfg(not(windows))]
    #[test]
    fn a_program_that_is_not_there_gives_way_to_the_next() {
        let args = start("-novid").expect("ok").steam_args();
        let gone: &[&str] = &["titan-test-no-such-program"];
        // Succeeds only when its own arguments come first, then Steam's.
        let there: &[&str] = &["sh", "-c", r#"[ "$*" = "-applaunch 440 -novid" ]"#, "sh"];
        let mut child = spawn_first(&[gone, there], &args).expect("starts");
        assert!(child.wait().expect("ends").success());
        let none = spawn_first(&[gone], &args).expect_err("nothing to start");
        assert_eq!(none.kind(), std::io::ErrorKind::NotFound);
    }

    #[test]
    fn parses_browser_payload() {
        let json = r##"{"servers":[{"id":"#1","serverId":"abc","alias":"EU #1","address":"1.2.3.4:27015","region":"Europe","countryId":"de","live":true,"featured":false,"tags":["mvm"],"connectUrl":"steam://connect/1.2.3.4:27015","players":[],"state":{"map":"mvm_coaltown","mapName":"Coal Town","hostname":"Titan","players":5,"slots":6,"bots":0,"locked":false,"status":"","extra":1}},{"id":"#2","serverId":"def","alias":"US","address":"5.6.7.8:27015","state":null}]}"##;
        let r: ServersResponse = serde_json::from_str(json).expect("parse");
        assert_eq!(r.servers.len(), 2);
        assert_eq!(r.servers[0].state.as_ref().map(|s| s.players), Some(5));
        assert!(r.servers[1].state.is_none());
        assert!(!r.servers[0].daily_raid);
    }

    #[test]
    fn kept_seats_and_loading_players_come_through() {
        let json = r##"{"servers":[{"id":"#1","serverId":"a","alias":"","address":"1.2.3.4:27015","state":{"players":8,"connecting":1,"slots":10,"reserved":1}},{"id":"#2","serverId":"b","alias":"","address":"5.6.7.8:27015","state":{"players":5,"slots":6}}]}"##;
        let r: ServersResponse = serde_json::from_str(json).expect("parse");
        let out = serde_json::to_value(&r.servers).expect("serializes");
        assert_eq!(out[0]["state"]["connecting"], 1);
        assert_eq!(out[0]["state"]["reserved"], 1);
        assert_eq!(out[1]["state"]["reserved"], 0);
    }

    #[test]
    fn daily_raid_flag_comes_through() {
        let json = r##"{"servers":[{"id":"#1","serverId":"a","alias":"","address":"1.2.3.4:27015","dailyRaid":true,"state":null}]}"##;
        let r: ServersResponse = serde_json::from_str(json).expect("parse");
        assert!(r.servers[0].daily_raid);
        let out = serde_json::to_value(&r.servers[0]).expect("serializes");
        assert_eq!(out["dailyRaid"], serde_json::json!(true));
    }

    #[test]
    fn region_names_and_host_come_from_the_payload() {
        let json = r##"{"servers":[{"id":"e5df","serverId":"a","alias":"","address":"20.239.95.250:27015","region":"SEA","countryId":"HK","host":"Azure","state":null},{"id":"x","serverId":"b","alias":"","address":"1.2.3.4:27015","region":"ZZ","state":null}],"sections":[{"key":"lfp","serverIds":["a"],"title":"Looking for Players"},{"key":"region-SEA","serverIds":["a"],"title":"Southeast Asia (Singapore)"}]}"##;
        let servers = serde_json::from_str::<ServersResponse>(json).expect("parse").into_servers();
        assert_eq!(servers[0].host, "Azure");
        assert_eq!(servers[0].region_name, "Southeast Asia (Singapore)");
        assert_eq!(servers[1].host, "");
        assert_eq!(servers[1].region_name, "");
    }
}
