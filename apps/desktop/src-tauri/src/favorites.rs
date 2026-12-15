//! Favourite servers saved in settings (also the tray's Quick connect),
//! matched to the live server list.

use tauri::{AppHandle, Emitter};

use crate::error::{AppError, AppResult};
use crate::favorite_sync::note_change;
use crate::launcher::{validate_address, Server};
use crate::settings::{FavoriteServer, Settings};
use crate::state::AppState;

/// Longest favourite name kept.
pub const MAX_NAME_CHARS: usize = 80;
/// Sent with the new list when saved favourites change outside a toggle.
pub const EVENT_FAVORITES_CHANGED: &str = "favorites://changed";

/// The API's server ids are short hex strings; anything else is refused so
/// it can't end up in a URL path.
pub fn validate_server_id(id: &str) -> AppResult<&str> {
    let id = id.trim();
    if id.len() <= 64 && id.chars().all(|c| c.is_ascii_alphanumeric()) {
        Ok(id)
    } else {
        Err(AppError::invalid("invalid server id"))
    }
}

impl FavoriteServer {
    /// A checked favourite: a dialable address, a short name, and the server
    /// id when it has the API's shape (else none: the address still works).
    pub fn new(address: &str, name: &str, server_id: &str) -> AppResult<Self> {
        Ok(Self {
            address: validate_address(address)?.to_owned(),
            name: name.trim().chars().take(MAX_NAME_CHARS).collect(),
            server_id: validate_server_id(server_id).unwrap_or_default().to_owned(),
        })
    }

    fn same_as(&self, other: &FavoriteServer) -> bool {
        (!self.server_id.is_empty() && self.server_id == other.server_id) || self.address == other.address
    }
}

/// The name the UI shows: live hostname, else alias, else address.
pub fn server_name(server: &Server) -> &str {
    let hostname = server.state.as_ref().map_or("", |s| s.hostname.as_str());
    [hostname, server.alias.as_str(), server.address.as_str()]
        .into_iter()
        .map(str::trim)
        .find(|s| !s.is_empty())
        .unwrap_or_default()
}

/// Adds `favorite`, or removes the saved one for the same server (same
/// server id or same address). Returns whether it is a favourite now.
pub fn toggle(list: &mut Vec<FavoriteServer>, favorite: FavoriteServer) -> bool {
    let before = list.len();
    list.retain(|f| !f.same_as(&favorite));
    let added = list.len() == before;
    if added {
        list.push(favorite);
    }
    added
}

/// The one server `pick` selects, or None when none or several do.
fn unique(servers: &[Server], pick: impl Fn(&Server) -> bool) -> Option<&Server> {
    let mut found = servers.iter().filter(|s| pick(s));
    let first = found.next()?;
    found.next().is_none().then_some(first)
}

/// Repairs saved favourites from the live list: one saved by id or name
/// whose address no longer dials that server (a display name, a changed
/// alias) gets the server's connect target, and ids are filled in. Ones that
/// match no server are kept as they are. Duplicates are dropped. Returns
/// whether anything changed.
pub fn heal(list: &mut Vec<FavoriteServer>, servers: &[Server]) -> bool {
    let mut changed = false;
    for fav in list.iter_mut() {
        let address = fav.address.trim();
        let by_id = (!fav.server_id.is_empty())
            .then(|| servers.iter().find(|s| s.server_id == fav.server_id))
            .flatten();
        let direct = || servers.iter().find(|s| address == s.address.trim() || address == s.connect_target());
        let by_name = || {
            unique(servers, |s| !address.is_empty() && s.alias.trim() == address).or_else(|| {
                let name = fav.name.trim();
                (!name.is_empty()).then(|| unique(servers, |s| server_name(s) == name)).flatten()
            })
        };
        let Some(server) = by_id.or_else(direct).or_else(by_name) else {
            continue;
        };
        if address != server.address.trim() && address != server.connect_target() {
            fav.address = server.connect_target().to_owned();
            changed = true;
        }
        if fav.server_id != server.server_id && validate_server_id(&server.server_id).is_ok() {
            fav.server_id.clone_from(&server.server_id);
            changed = true;
        }
    }
    let before = list.len();
    let mut kept: Vec<FavoriteServer> = Vec::with_capacity(before);
    for fav in list.drain(..) {
        if !kept.iter().any(|k| k.same_as(&fav)) {
            kept.push(fav);
        }
    }
    *list = kept;
    changed || list.len() != before
}

/// [`heal`] on the settings' favourites. One that just got its server id is
/// new to the account.
pub fn heal_settings(settings: &mut Settings, servers: &[Server]) -> bool {
    let known: Vec<String> = settings.favorites.iter().map(|f| f.server_id.clone()).collect();
    if !heal(&mut settings.favorites, servers) {
        return false;
    }
    let ids = settings.favorites.iter().map(|f| f.server_id.clone());
    for id in ids.filter(|id| !known.contains(id)).collect::<Vec<_>>() {
        note_change(settings, &id, true);
    }
    true
}

/// [`heal`] on the saved favourites; when it changed them, saves, refreshes
/// the tray and tells the UI.
pub async fn heal_saved(app: &AppHandle, state: &AppState, servers: &[Server]) {
    let favorites = {
        let mut settings = state.settings.write().await;
        if !heal_settings(&mut settings, servers) {
            return;
        }
        if let Err(e) = settings.save(&state.settings_path).await {
            log::warn!("cannot save repaired favourites: {e}");
        }
        settings.favorites.clone()
    };
    log::info!("favourites repaired from the server list");
    crate::tray::refresh(app, &favorites);
    let _ = app.emit(EVENT_FAVORITES_CHANGED, &favorites);
}

#[cfg(test)]
mod tests {
    use super::*;

    fn server(id: &str, alias: &str, address: &str, hostname: &str) -> Server {
        let state = if hostname.is_empty() {
            serde_json::Value::Null
        } else {
            serde_json::json!({ "hostname": hostname })
        };
        serde_json::from_value(serde_json::json!({
            "id": id, "serverId": id, "alias": alias, "address": address, "state": state,
        }))
        .expect("server")
    }

    fn fav(address: &str, name: &str, server_id: &str) -> FavoriteServer {
        FavoriteServer {
            address: address.into(),
            name: name.into(),
            server_id: server_id.into(),
        }
    }

    fn live() -> Vec<Server> {
        vec![
            server("f4a2", "titan.tf HK | MvM", "20.205.106.123:27015", "MvM x1000"),
            server("e5df", "titan.tf HK | x1000", "20.239.95.250:27015", "x1000"),
            server("aa11", "eu1.titan.tf:27015", "1.2.3.4:27015", "Titan EU"),
        ]
    }

    #[test]
    fn new_checks_address_name_and_id() {
        let f = FavoriteServer::new("20.205.106.123:27015", "  MvM  ", "f4a2").expect("ok");
        assert_eq!(f, fav("20.205.106.123:27015", "MvM", "f4a2"));
        assert!(FavoriteServer::new("titan.tf HK | MvM", "MvM", "").is_err());
        assert_eq!(FavoriteServer::new("1.2.3.4:27015", "x", "../evil").expect("ok").server_id, "");
        assert_eq!(FavoriteServer::new("1.2.3.4", &"n".repeat(200), "").expect("ok").name.len(), MAX_NAME_CHARS);
    }

    #[test]
    fn toggle_matches_by_id_or_address() {
        let mut list = vec![fav("eu1.titan.tf:27015", "EU", "")];
        toggle(&mut list, fav("eu1.titan.tf:27015", "EU", "aa11"));
        assert!(list.is_empty(), "same address removes");
        toggle(&mut list, fav("20.205.106.123:27015", "MvM", "f4a2"));
        assert_eq!(list.len(), 1);
        // The server moved: the id still finds the saved one.
        toggle(&mut list, fav("9.9.9.9:27015", "MvM", "f4a2"));
        assert!(list.is_empty());
    }

    #[test]
    fn heal_repairs_display_names_and_fills_ids() {
        let mut list = vec![
            // Saved by an older build under the display name.
            fav("titan.tf HK | MvM", "titan.tf HK | MvM", ""),
            // Saved by address, no id yet.
            fav("20.239.95.250:27015", "x1000", ""),
            // Saved under the alias host, which is still dialable.
            fav("eu1.titan.tf:27015", "Titan EU", ""),
            // Nothing matches: kept untouched.
            fav("gone.titan.tf:27015", "Gone", ""),
        ];
        assert!(heal(&mut list, &live()));
        assert_eq!(list[0], fav("20.205.106.123:27015", "titan.tf HK | MvM", "f4a2"));
        assert_eq!(list[1], fav("20.239.95.250:27015", "x1000", "e5df"));
        assert_eq!(list[2], fav("eu1.titan.tf:27015", "Titan EU", "aa11"));
        assert_eq!(list[3], fav("gone.titan.tf:27015", "Gone", ""));
        assert!(!heal(&mut list, &live()), "a second pass changes nothing");
    }

    #[test]
    fn heal_follows_the_id_and_the_name_when_the_alias_changed() {
        // eu1's alias was a host when saved; it is now a display name.
        let servers = vec![server("aa11", "titan.tf EU | Main", "1.2.3.4:27015", "Titan EU")];
        let mut list = vec![fav("eu1.titan.tf:27015", "Titan EU", "")];
        assert!(heal(&mut list, &servers));
        assert_eq!(list[0], fav("1.2.3.4:27015", "Titan EU", "aa11"));
        // The server moved to a new address: the id finds it.
        let moved = vec![server("aa11", "titan.tf EU | Main", "5.6.7.8:27015", "Titan EU")];
        assert!(heal(&mut list, &moved));
        assert_eq!(list[0].address, "5.6.7.8:27015");
    }

    #[test]
    fn heal_skips_ambiguous_names_and_drops_duplicates() {
        let servers = vec![
            server("a1", "titan.tf | Same", "1.1.1.1:27015", "Same"),
            server("b2", "titan.tf | Same 2", "2.2.2.2:27015", "Same"),
        ];
        let mut list = vec![fav("old.titan.tf:27015", "Same", "")];
        assert!(!heal(&mut list, &servers));
        assert_eq!(list[0].address, "old.titan.tf:27015");

        let mut list = vec![fav("titan.tf | Same", "x", ""), fav("1.1.1.1:27015", "y", "a1")];
        assert!(heal(&mut list, &servers));
        assert_eq!(list, vec![fav("1.1.1.1:27015", "x", "a1")]);
    }

    #[test]
    fn old_settings_files_load_without_ids() {
        let s: Settings = serde_json::from_str(r#"{"favorites":[{"address":"1.2.3.4:27015","name":"EU"}]}"#).expect("json");
        assert_eq!(s.favorites, vec![fav("1.2.3.4:27015", "EU", "")]);
        let json = serde_json::to_value(&s.favorites[0]).expect("json");
        assert_eq!(json["serverId"], "");
    }
}
