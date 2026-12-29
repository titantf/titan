//! Whether the server of a join went offline before the join gets to Steam.
//!
//! Between the click and Steam can be minutes: the server list on the page is
//! up to half a minute old, the tray's favourites and a line in the chat don't
//! know at all, and outdated packs are updated first. TF2 would start only to
//! say that nothing answers.
//!
//! Only titan.tf's own word stops a join: a list read now, that says the
//! server is down. A map change is no reason, titan.tf calls a server down
//! after three missed looks in a row. Neither is a full one: TF2 says so, and
//! a reserved seat may be free. Without an answer in time the join goes on.

use std::time::Duration;

use serde::Deserialize;

use crate::api;
use crate::launcher::Server;
use crate::offline::SERVERS_PATH;
use crate::state::AppState;

/// Answers a click on Join.
pub(super) const OFFLINE: &str =
    "That server isn't answering right now. It may be restarting: try again in a minute, or pick another one.";
/// PLAY starts TF2 all the same.
pub(super) const WITHOUT: &str = "That server isn't answering right now, so TF2 opens without joining it.";

/// Asked beside the DNS lookup, so it rarely costs the player anything.
const LIMIT: Duration = Duration::from_secs(2);

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct List {
    servers: Vec<Server>,
    /// False: titan.tf's own look at the servers stopped, so "down" means
    /// unknown.
    #[serde(default)]
    status_known: bool,
}

impl List {
    /// Whether `address` is a listed server that is down.
    fn says_down(&self, address: &str) -> bool {
        let mut here = self.servers.iter().filter(|server| is_at(server, address)).peekable();
        self.status_known && here.peek().is_some() && here.all(|server| !server.live)
    }
}

/// Whether `address` is one of the ways to write the server's address.
pub(super) fn is_at(server: &Server, address: &str) -> bool {
    let link = server.connect_url.strip_prefix("steam://connect/").unwrap_or_default();
    [server.address.trim(), server.connect_target(), link].iter().any(|at| at.eq_ignore_ascii_case(address))
}

/// Whether titan.tf says now that the server at `address` is down.
pub(super) async fn is_gone(state: &AppState, address: &str) -> bool {
    // Not `fetch_servers`: that answers with an old list when there is no new one.
    let list = tokio::time::timeout(LIMIT, api::get_json::<List>(state, SERVERS_PATH)).await;
    match list {
        Ok(Ok(list)) => list.says_down(address.trim()),
        Ok(Err(e)) => {
            log::info!("joining without a look at the server: {e}");
            false
        }
        Err(_) => {
            log::info!("joining without a look at the server: no answer in {} s", LIMIT.as_secs());
            false
        }
    }
}

#[cfg(test)]
mod tests {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    use super::*;
    use crate::settings::Settings;

    const DOWN: &str = r#"{"statusKnown":true,"servers":[{"id":"a","serverId":"a","alias":"titan.tf HK | MvM","address":"mvm.example.test:27015","connectUrl":"steam://connect/203.0.113.7:27015","live":false,"state":null}]}"#;

    fn list(json: &str) -> List {
        serde_json::from_str(json).expect("list")
    }

    #[test]
    fn a_server_that_is_down_is_known_by_every_address() {
        let down = list(DOWN);
        for address in ["mvm.example.test:27015", "MvM.example.test:27015", "203.0.113.7:27015"] {
            assert!(down.says_down(address), "{address}");
        }
    }

    #[test]
    fn only_a_sure_down_stops_a_join() {
        let asked = "203.0.113.7:27015";
        assert!(!list(DOWN).says_down("203.0.113.7:27016"), "a server titan.tf doesn't list");
        assert!(!list(&DOWN.replace("\"live\":false", "\"live\":true")).says_down(asked), "it is up");
        assert!(!list(&DOWN.replace("\"statusKnown\":true", "\"statusKnown\":false")).says_down(asked), "nobody looks");
        assert!(!list(&DOWN.replace("\"statusKnown\":true,", "")).says_down(asked), "an older titan.tf");
        // Full, or 0 players while the map changes: still up.
        for players in [0, 24] {
            let state = format!("\"live\":true,\"state\":{{\"players\":{players},\"slots\":24}}");
            let up = list(&DOWN.replace("\"live\":false,\"state\":null", &state));
            assert!(!up.says_down(asked), "{players} of 24");
        }
    }

    #[tokio::test]
    async fn without_a_live_answer_the_join_goes_on() {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.expect("bind");
        let site_url = format!("http://{}", listener.local_addr().expect("address"));
        // One answer; then nothing listens there any more.
        tokio::spawn(async move {
            let (mut socket, _) = listener.accept().await.expect("accept");
            let mut request = [0u8; 2048];
            let _ = socket.read(&mut request).await;
            let head = format!("HTTP/1.1 200 OK\r\ncontent-length: {}\r\nconnection: close\r\n\r\n", DOWN.len());
            let _ = socket.write_all(format!("{head}{DOWN}").as_bytes()).await;
        });
        let dir = tempfile::tempdir().expect("tempdir");
        let settings = Settings { site_url, ..Settings::default() };
        let state = AppState::new(settings, dir.path().join("settings.json")).expect("state");
        assert!(is_gone(&state, "203.0.113.7:27015").await, "titan.tf says it is down");
        assert!(!is_gone(&state, "203.0.113.7:27015").await, "titan.tf can't be reached");
    }
}
