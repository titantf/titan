//! The site's own API calls for pages the launcher draws with the website's
//! components (the Feed, #677; the player card, #1834), the sidebar's counters (#1559), the
//! updates on Home (#1962), the "New" marks a player has seen (#2999), the Overcharge Storm with its reminder (#1973), the chat
//! prefix in Settings (#814), the maps' pictures in Chat (#2036), the private chats (#2034; what they say is never logged)
//! and parties with who wants to play what (#2202). The webview can't reach the network (CSP) and
//! never sees the session cookie, so each call comes here, and only to the
//! parts of the API those pages use. The answer goes back whole, error
//! statuses included: the website's client reads it like its own `fetch`.

use std::time::Duration;

use reqwest::header::{ACCEPT, CACHE_CONTROL, CONTENT_TYPE, DATE, RETRY_AFTER};
use reqwest::{Method, Response};
use serde::Serialize;
use tauri::State;

use crate::api;
use crate::error::{AppError, AppResult};
use crate::state::AppState;

/// What the pages may ask for: a path, or everything under one ending in `/`.
const ALLOWED: &[&str] = &[
    "/api/social/",
    "/api/core/viewer",
    SEEN_BADGES,
    "/api/core/search/users",
    "/api/commerce/recipients",
    SETTINGS,
    EMOTES,
    MAP_COVERS,
    "/api/core/format/preview",
    "/api/core/client-errors",
    "/api/core/settings/notifications",
    "/api/events/storms",
    "/api/me/news",
    "/api/progression/seasons/players/",
    "/api/servers/challenge",
    "/api/servers/challenge/",
    "/api/servers/interested",
    "/api/servers/interested/",
    "/api/servers/party",
    "/api/servers/party/",
    "/api/servers/queue",
    "/api/servers/queue/",
    "/api/support/reports",
    "/api/hud/defaults",
    "/api/updates",
    "/video-embeds/youtube/",
    UPLOAD_STATUS,
    UPLOADS,
];

/// The emotes to pick from; also the start of an emote's own address.
const EMOTES: &str = "/api/chat/emotes";
/// Every map's picture, by its name.
const MAP_COVERS: &str = "/api/maps/covers";
/// Whether titan.tf takes pictures. Sending one is `site_upload`'s work.
const UPLOAD_STATUS: &str = "/api/media/uploads/status";
/// Under it, a picture that was sent: the launcher only takes it back.
const UPLOADS: &str = "/api/media/uploads/";
/// Under these stands the player or the group whose chat it is.
const MESSAGES: &str = "/api/social/messages/";
const GROUP_CHATS: &str = "/api/social/group-chats/";

/// The player's settings: the launcher reads and changes them, nothing else.
const SETTINGS: &str = "/api/core/player-settings";
/// The "New" marks the player has seen (#2999): the launcher adds to them, and
/// reads them with the viewer.
const SEEN_BADGES: &str = "/api/core/seen-badges";

const MAX_PATH: usize = 2048;
/// Far above the longest post; the API has its own limits.
const MAX_BODY: usize = 256 * 1024;
/// Longer than the API takes to give up on a write.
const TIMEOUT: Duration = Duration::from_secs(30);

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SiteAnswer {
    status: u16,
    body: String,
    cache_control: Option<String>,
    content_type: Option<String>,
    /// titan.tf's time, which the page goes by when this PC's clock is wrong.
    date: Option<String>,
    request_id: Option<String>,
    retry_after: Option<String>,
}

/// A SteamID64.
fn is_steam_id(id: &str) -> bool {
    id.len() == 17 && id.bytes().all(|b| b.is_ascii_digit())
}

fn is_lower_hex(id: &str, len: usize) -> bool {
    id.len() == len && id.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
}

/// `/api/chat/emotes/<id>/favourite`: the one thing done with a single emote.
fn is_favourite(route: &str) -> bool {
    route
        .strip_prefix(EMOTES)
        .and_then(|rest| rest.strip_prefix('/'))
        .and_then(|rest| rest.strip_suffix("/favourite"))
        .is_some_and(|id| is_lower_hex(id, 24))
}

/// The ids in the address of a private chat and of a picture (#2034): one that
/// can't be right is not sent. titan.tf decides who is in which chat.
fn ids_fit(route: &str) -> bool {
    if let Some(rest) = route.strip_prefix(MESSAGES) {
        return is_steam_id(rest.split('/').next().unwrap_or(rest));
    }
    if let Some(rest) = route.strip_prefix(GROUP_CHATS) {
        let chat = rest.split('/').next().unwrap_or(rest);
        return chat == "guild" || is_lower_hex(chat, 24);
    }
    match route.strip_prefix(UPLOADS) {
        Some(id) => route == UPLOAD_STATUS || is_lower_hex(id, 32),
        None => true,
    }
}

/// `path` when it is one of [`ALLOWED`] and can't climb out of it.
fn checked_path(path: &str) -> AppResult<&str> {
    let refuse = || AppError::invalid("the launcher doesn't call this address");
    let (route, _) = path.split_once('?').unwrap_or((path, ""));
    let lower = route.to_ascii_lowercase();
    let odd = path.len() > MAX_PATH
        || path.contains(['\\', '#'])
        || path.chars().any(|c| c.is_control() || c.is_whitespace())
        || route.contains("//")
        || route.split('/').any(|part| part == "." || part == "..")
        || ["%2e", "%2f", "%5c"].iter().any(|code| lower.contains(code));
    let known = ALLOWED.iter().any(|allowed| {
        if allowed.ends_with('/') {
            route.len() > allowed.len() && route.starts_with(allowed)
        } else {
            route == *allowed
        }
    }) || is_favourite(route);
    if odd || !known || !ids_fit(route) {
        return Err(refuse());
    }
    Ok(path)
}

fn checked_method(method: &str) -> AppResult<Method> {
    match method {
        "GET" => Ok(Method::GET),
        "POST" => Ok(Method::POST),
        "PUT" => Ok(Method::PUT),
        "PATCH" => Ok(Method::PATCH),
        "DELETE" => Ok(Method::DELETE),
        _ => Err(AppError::invalid("unsupported method")),
    }
}

/// The settings only take a read or a change, the emotes, the maps' pictures and
/// the state of the uploads a read, the seen marks an addition, a sent picture a removal; the
/// other pages use every method.
fn checked_pair(method: &Method, path: &str) -> AppResult<()> {
    let route = path.split('?').next().unwrap_or(path);
    let fits = match route {
        SETTINGS => method == Method::GET || method == Method::PATCH,
        SEEN_BADGES => method == Method::PUT,
        EMOTES | MAP_COVERS | UPLOAD_STATUS => method == Method::GET,
        _ => !route.starts_with(UPLOADS) || method == Method::DELETE,
    };
    if fits {
        Ok(())
    } else {
        Err(AppError::invalid("the launcher doesn't call this address"))
    }
}

/// titan.tf's answer for the page, error statuses included.
pub(crate) async fn answer_of(response: Response) -> AppResult<SiteAnswer> {
    let header = |name: &str| {
        response
            .headers()
            .get(name)
            .and_then(|value| value.to_str().ok())
            .map(str::to_owned)
    };
    let status = response.status().as_u16();
    let cache_control = header(CACHE_CONTROL.as_str());
    let content_type = header(CONTENT_TYPE.as_str());
    let date = header(DATE.as_str());
    let request_id = header(api::REQUEST_ID_HEADER);
    let retry_after = header(RETRY_AFTER.as_str());
    let body = api::read_text_limited(response, api::MAX_JSON_BYTES).await?;
    Ok(SiteAnswer {
        status,
        body,
        cache_control,
        content_type,
        date,
        request_id,
        retry_after,
    })
}

/// One call as the launcher's signed-in account. `body` is JSON text.
#[tauri::command]
pub async fn site_api(
    state: State<'_, AppState>,
    method: String,
    path: String,
    body: Option<String>,
    idempotency_key: Option<String>,
) -> AppResult<SiteAnswer> {
    let method = checked_method(&method)?;
    let path = checked_path(&path)?;
    checked_pair(&method, path)?;
    if body.as_ref().is_some_and(|text| text.len() > MAX_BODY) {
        return Err(AppError::invalid("That is too much to send at once."));
    }
    if idempotency_key.as_deref().is_some_and(|key| !api::is_idempotency_key(key)) {
        return Err(AppError::invalid("Something went wrong. Try again."));
    }

    let origin = state.settings.read().await.site_origin();
    let mut request = state
        .http
        .request(method.clone(), format!("{origin}{path}"))
        .timeout(TIMEOUT)
        .header(ACCEPT, "application/json");
    if method != Method::GET {
        request = request.header("origin", crate::auth::DEEP_LINK_ORIGIN);
    }
    if let Some(key) = idempotency_key {
        request = request.header(api::IDEMPOTENCY_HEADER, key);
    }
    if let Some(text) = body {
        request = request.header(CONTENT_TYPE, "application/json").body(text);
    }
    let request = api::authed(&state, &origin, request).await;
    let sent = async { Ok::<_, AppError>(request.send().await?) };
    let response = if method == Method::GET {
        api::while_reachable(&state, sent).await?
    } else {
        let sent = sent.await;
        state.offline.note(&sent);
        sent?
    };
    answer_of(response).await
}

#[cfg(test)]
mod tests {
    use super::{checked_method, checked_pair, checked_path, MAX_PATH, SEEN_BADGES, SETTINGS};
    use reqwest::Method;

    #[test]
    fn the_feeds_calls_pass() {
        for path in [
            "/api/social/feed?limit=25&scope=all",
            "/api/social/posts/65f0a1b2c3d4e5f6a7b8c9d0/comments",
            "/api/core/viewer",
            "/api/core/seen-badges",
            "/api/core/player-settings",
            "/api/core/format/preview",
            "/api/core/settings/notifications",
            "/api/events/storms",
            "/api/me/news",
            "/api/progression/seasons/players/76561198000000000",
            "/api/support/reports",
            "/api/hud/defaults",
            "/api/updates?place=launcher",
            "/video-embeds/youtube/dQw4w9WgXcQ",
            "/api/core/search/users?limit=8&q=medic",
            "/api/commerce/recipients?q=",
            "/api/social/messages",
            "/api/social/messages/76561198000000002?before=41",
            "/api/social/messages/76561198000000002/read",
            "/api/social/group-chats",
            "/api/social/group-chats/guild/messages",
            "/api/social/group-chats/65f0a1b2c3d4e5f6a7b8c9d0/members/76561198000000002/silenced",
            "/api/social/group-chats/65f0a1b2c3d4e5f6a7b8c9d0/invite/decline",
            "/api/chat/emotes",
            "/api/chat/emotes/65f0a1b2c3d4e5f6a7b8c9d0/favourite",
            "/api/maps/covers",
            "/api/media/uploads/status",
            "/api/media/uploads/0123456789abcdef0123456789abcdef",
            "/api/servers/challenge/targets",
            "/api/servers/interested?target=server%3A65f0a1b2c3d4e5f6a7b8c9d0",
            "/api/servers/interested/list",
            "/api/servers/party",
            "/api/servers/party/chat/read",
            "/api/servers/queue/check",
        ] {
            assert_eq!(checked_path(path).unwrap(), path);
        }
    }

    #[test]
    fn everything_else_is_refused() {
        for path in [
            "",
            "/",
            "/api/social/",
            "/api/social",
            "/api/admin/users",
            "/api/servers",
            "/api/servers/admin/servers",
            "/api/servers/party/",
            "/api/servers/partyx",
            "/api/auth/sign-out",
            "/api/core/viewer/else",
            "/api/core/viewers",
            "/api/core/seen-badges/x",
            "/api/core/player-settings/else",
            "/api/core/settings",
            "/api/core/settings/notifications/x",
            "/api/events",
            "/api/events/storms/x",
            "/api/me/news/seen",
            "/api/me/nav-layout",
            "/api/hud/compile",
            "/api/hud/defaults/x",
            "/api/updates/admin",
            "/api/progression/seasons",
            "/api/core/search",
            "/api/social/messages/",
            "/api/social/messages/1",
            "/api/social/messages/7656119800000000a",
            "/api/social/messages/765611980000000021/read",
            "/api/social/group-chats/",
            "/api/social/group-chats/guilds",
            "/api/social/group-chats/65F0A1B2C3D4E5F6A7B8C9D0",
            "/api/social/group-chats/65f0a1b2c3d4e5f6a7b8c9d/leave",
            "/api/chat/emotes/65f0a1b2c3d4e5f6a7b8c9d0",
            "/api/chat/emotes/65f0a1b2c3d4e5f6a7b8c9d0/approve",
            "/api/chat/emotes/x/favourite",
            "/api/chat/messages",
            "/api/media/uploads",
            "/api/media/uploads/",
            "/api/media/uploads/x",
            "/api/social/../admin/users",
            "/api/social/./feed",
            "/api/social/%2e%2E/admin/users",
            "/api/social/..%2Fadmin",
            "/api/social/..\\admin",
            "/api/social//feed",
            "/api/social/feed#x",
            "/api/social/feed x",
            "/api/social/feed\r\nx: y",
            "//example.com/api/social/feed",
            "https://example.com/api/social/feed",
            "@example.com/api/social/feed",
        ] {
            assert!(checked_path(path).is_err(), "{path:?}");
        }
        assert!(checked_path(&format!("/api/social/{}", "a".repeat(MAX_PATH))).is_err());
    }

    #[test]
    fn the_settings_are_only_read_and_changed() {
        let asked = format!("{SETTINGS}?x=1");
        for path in [SETTINGS, asked.as_str()] {
            for method in [Method::GET, Method::PATCH] {
                assert!(checked_pair(&method, path).is_ok(), "{method} {path}");
            }
            for method in [Method::POST, Method::PUT, Method::DELETE] {
                assert!(checked_pair(&method, path).is_err(), "{method} {path}");
            }
        }
        assert!(checked_pair(&Method::DELETE, "/api/social/posts/1").is_ok());
    }

    #[test]
    fn seen_marks_are_only_added() {
        assert!(checked_pair(&Method::PUT, SEEN_BADGES).is_ok());
        for method in [Method::GET, Method::POST, Method::PATCH, Method::DELETE] {
            assert!(checked_pair(&method, SEEN_BADGES).is_err(), "{method}");
        }
    }

    #[test]
    fn emotes_are_read_and_a_picture_only_taken_back() {
        let sent = "/api/media/uploads/0123456789abcdef0123456789abcdef";
        for path in ["/api/chat/emotes", "/api/maps/covers", "/api/media/uploads/status"] {
            assert!(checked_pair(&Method::GET, path).is_ok(), "{path}");
            assert!(checked_pair(&Method::POST, path).is_err(), "{path}");
            assert!(checked_pair(&Method::DELETE, path).is_err(), "{path}");
        }
        assert!(checked_pair(&Method::DELETE, sent).is_ok());
        assert!(checked_pair(&Method::GET, sent).is_err());
        let favourite = "/api/chat/emotes/65f0a1b2c3d4e5f6a7b8c9d0/favourite";
        assert!(checked_pair(&Method::POST, favourite).is_ok());
    }

    #[test]
    fn only_the_apis_methods() {
        for method in ["GET", "POST", "PUT", "PATCH", "DELETE"] {
            assert_eq!(checked_method(method).unwrap().as_str(), method);
        }
        for method in ["get", "HEAD", "CONNECT", "TRACE", ""] {
            assert!(checked_method(method).is_err());
        }
    }
}
