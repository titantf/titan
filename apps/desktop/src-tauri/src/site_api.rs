//! The site's own API calls for pages the launcher draws with the website's
//! components (the Feed, #677) and the sidebar's counters (#1559). The webview can't reach the network (CSP) and
//! never sees the session cookie, so each call comes here, and only to the
//! parts of the API those pages use. The answer goes back whole, error
//! statuses included: the website's client reads it like its own `fetch`.

use std::time::Duration;

use reqwest::header::{ACCEPT, CONTENT_TYPE, RETRY_AFTER};
use reqwest::Method;
use serde::Serialize;
use tauri::State;

use crate::api;
use crate::error::{AppError, AppResult};
use crate::state::AppState;

/// What the pages may ask for: a path, or everything under one ending in `/`.
const ALLOWED: &[&str] = &[
    "/api/social/",
    "/api/core/viewer",
    "/api/core/format/preview",
    "/api/core/client-errors",
    "/api/me/news",
    "/api/support/reports",
    "/video-embeds/youtube/",
];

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
    content_type: Option<String>,
    request_id: Option<String>,
    retry_after: Option<String>,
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
    });
    if odd || !known {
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

    let header = |name: &str| {
        response
            .headers()
            .get(name)
            .and_then(|value| value.to_str().ok())
            .map(str::to_owned)
    };
    let status = response.status().as_u16();
    let content_type = header(CONTENT_TYPE.as_str());
    let request_id = header(api::REQUEST_ID_HEADER);
    let retry_after = header(RETRY_AFTER.as_str());
    let body = api::read_text_limited(response, api::MAX_JSON_BYTES).await?;
    Ok(SiteAnswer {
        status,
        body,
        content_type,
        request_id,
        retry_after,
    })
}

#[cfg(test)]
mod tests {
    use super::{checked_method, checked_path, MAX_PATH};

    #[test]
    fn the_feeds_calls_pass() {
        for path in [
            "/api/social/feed?limit=25&scope=all",
            "/api/social/posts/65f0a1b2c3d4e5f6a7b8c9d0/comments",
            "/api/core/viewer",
            "/api/core/format/preview",
            "/api/me/news",
            "/api/support/reports",
            "/video-embeds/youtube/dQw4w9WgXcQ",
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
            "/api/auth/sign-out",
            "/api/core/viewer/else",
            "/api/core/viewers",
            "/api/me/news/seen",
            "/api/me/nav-layout",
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
    fn only_the_apis_methods() {
        for method in ["GET", "POST", "PUT", "PATCH", "DELETE"] {
            assert_eq!(checked_method(method).unwrap().as_str(), method);
        }
        for method in ["get", "HEAD", "CONNECT", "TRACE", ""] {
            assert!(checked_method(method).is_err());
        }
    }
}
