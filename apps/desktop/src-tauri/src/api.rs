//! Titan backend client. All API traffic goes through Rust so the session
//! cookie never has to live in the webview. The cookie is only attached to
//! requests for the origin that issued it.

use std::time::Duration;

use futures_util::StreamExt;
use reqwest::header::{HeaderValue, ACCEPT, ACCEPT_ENCODING, CACHE_CONTROL, COOKIE};
use reqwest::{RequestBuilder, Response, StatusCode};
use serde::de::DeserializeOwned;
use serde::Deserialize;

use crate::error::{AppError, AppResult};
use crate::offline::Keep;
use crate::state::{AppState, Session};

#[derive(Deserialize)]
struct ErrorBody {
    error: ErrorInner,
}

#[derive(Deserialize)]
struct ErrorInner {
    code: String,
    message: String,
}

/// Better Auth (`/api/auth/*`) answers errors with a top-level
/// `{ code, message }` instead of the API's envelope.
#[derive(Deserialize)]
struct FlatErrorBody {
    code: String,
    #[serde(default)]
    message: String,
}

/// `(code, message)` of an error body: the API's `{ error: { code, message } }`
/// envelope, Better Auth's flat `{ code, message }`, else `HTTP_<status>`.
fn error_parts(status: StatusCode, text: &str) -> (String, String) {
    if let Ok(body) = serde_json::from_str::<ErrorBody>(text) {
        return (body.error.code, body.error.message);
    }
    if let Ok(body) = serde_json::from_str::<FlatErrorBody>(text) {
        if !body.code.is_empty() {
            return (body.code, body.message);
        }
    }
    (
        format!("HTTP_{}", status.as_u16()),
        status
            .canonical_reason()
            .unwrap_or("Request failed")
            .to_owned(),
    )
}

/// Maps non-2xx responses to `AppError::Api` using the server's error body
/// (see `error_parts`).
pub async fn check(response: Response) -> AppResult<Response> {
    let status = response.status();
    if status.is_success() || status == StatusCode::NOT_MODIFIED {
        return Ok(response);
    }
    let text = response.text().await.unwrap_or_default();
    let (code, message) = error_parts(status, &text);
    Err(AppError::Api {
        status: status.as_u16(),
        code,
        message,
    })
}

/// Correlation header the API records as the request's `requestId` and
/// echoes back (also inside error bodies).
pub const REQUEST_ID_HEADER: &str = "x-request-id";

/// A fresh id per request attempt: `desktop-` + 16 random hex chars (matches
/// the API's accepted shape `[A-Za-z0-9._:-]{8,64}`).
pub fn new_request_id() -> String {
    let mut bytes = [0u8; 8];
    if getrandom::fill(&mut bytes).is_err() {
        // Correlation only: a clock-derived id is good enough without an RNG.
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or_default();
        bytes = (nanos as u64).to_le_bytes();
    }
    format!("desktop-{}", hex::encode(bytes))
}

/// Adds a fresh request id, and the session cookie when the session belongs
/// to `origin`.
pub async fn authed(state: &AppState, origin: &str, request: RequestBuilder) -> RequestBuilder {
    let request = request.header(REQUEST_ID_HEADER, new_request_id());
    match state.session.read().await.as_ref() {
        Some(session) if session.origin == origin => match HeaderValue::from_str(&session.cookie) {
            Ok(mut value) => {
                value.set_sensitive(true);
                request.header(COOKIE, value)
            }
            Err(_) => request,
        },
        _ => request,
    }
}

/// (`${site}/api${path}`, site origin) from the current settings.
async fn target(state: &AppState, path: &str) -> (String, String) {
    let settings = state.settings.read().await;
    (settings.api_url(path), settings.site_origin())
}

/// `GET ${site}/api${path}` → JSON.
pub async fn get_json<T: DeserializeOwned>(state: &AppState, path: &str) -> AppResult<T> {
    get_json_limited(state, path, MAX_JSON_BYTES).await
}

/// A read from titan.tf, ended at once while there is no connection
/// (`offline`) instead of keeping the page waiting.
pub async fn while_reachable<T>(state: &AppState, read: impl std::future::Future<Output = AppResult<T>>) -> AppResult<T> {
    let answer = tokio::select! {
        biased;
        () = state.offline.unreachable() => Err(AppError::Offline),
        answer = read => answer,
    };
    state.offline.note(&answer);
    answer
}

/// How long a read may take from start to end (#2473). The client's own limits
/// count silence, so a server that answers slowly kept a page waiting for
/// minutes. File lists of packs are megabytes, and get longer.
const fn read_limit(max_bytes: u64) -> Duration {
    Duration::from_secs(if max_bytes > MAX_JSON_BYTES { 120 } else { 15 })
}

/// The body of `GET url`, at most `max_bytes`.
async fn get_body(state: &AppState, origin: &str, url: String, max_bytes: u64) -> AppResult<Vec<u8>> {
    let request = authed(state, origin, state.http.get(url)).await.timeout(read_limit(max_bytes));
    while_reachable(state, async {
        let response = check(request.send().await?).await?;
        read_limited(response, max_bytes).await
    })
    .await
}

/// An answer that may be the copy saved the last time it could be read.
pub struct Kept<T> {
    pub value: T,
    /// Why the live answer is missing; none when `value` is the live one.
    pub stale: Option<AppError>,
}

/// The public answer [`get_kept`] saved last, without asking titan.tf.
pub async fn saved<T: DeserializeOwned>(state: &AppState, path: &str) -> Option<T> {
    let (_, origin) = target(state, path).await;
    let body = tokio::fs::read(state.offline.file(&origin, path, None)?).await.ok()?;
    serde_json::from_slice(&body).ok()
}

/// Like [`get_json_limited`], and saves the answer (#1380): while titan.tf
/// can't be reached the last one is answered again.
pub async fn get_kept<T: DeserializeOwned>(state: &AppState, path: &str, max_bytes: u64, keep: Keep) -> AppResult<Kept<T>> {
    let (url, origin) = target(state, path).await;
    let file = match keep {
        Keep::Public => state.offline.file(&origin, path, None),
        Keep::Account => {
            let session = state.session.read().await;
            session
                .as_ref()
                .filter(|session| session.origin == origin)
                .and_then(|session| state.offline.file(&origin, path, Some(&session.cookie)))
        }
    };
    match get_body(state, &origin, url, max_bytes).await {
        Ok(body) => {
            let value = serde_json::from_slice(&body)?;
            if let Some(file) = file {
                state.offline.save(&file, &body).await;
            }
            Ok(Kept { value, stale: None })
        }
        Err(e) if e.is_unreachable() => {
            let Some(file) = file else { return Err(e) };
            let saved = tokio::fs::read(&file).await.ok();
            match saved.and_then(|body| serde_json::from_slice(&body).ok()) {
                Some(value) => Ok(Kept { value, stale: Some(e) }),
                None => Err(e),
            }
        }
        Err(e) => Err(e),
    }
}

/// `GET ${site}/api${path}` as a Server-Sent Events stream, resuming after
/// `last_event_id`. The response comes back unchecked, so the caller can read
/// the status and `Retry-After` itself.
pub async fn open_event_stream(state: &AppState, path: &str, last_event_id: Option<&str>) -> AppResult<Response> {
    let (url, origin) = target(state, path).await;
    let mut request = state
        .http
        .get(url)
        .header(ACCEPT, "text/event-stream")
        // Compressed, a hint could wait in a buffer on the way.
        .header(ACCEPT_ENCODING, "identity")
        .header(CACHE_CONTROL, "no-cache");
    if let Some(id) = last_event_id.and_then(|id| HeaderValue::from_str(id).ok()) {
        request = request.header("last-event-id", id);
    }
    let request = authed(state, &origin, request).await;
    while_reachable(state, async { Ok::<_, AppError>(request.send().await?) }).await
}

/// Like [`get_json`], but refuses bodies larger than `max_bytes`.
pub async fn get_json_limited<T: DeserializeOwned>(state: &AppState, path: &str, max_bytes: u64) -> AppResult<T> {
    let (url, origin) = target(state, path).await;
    Ok(serde_json::from_slice(&get_body(state, &origin, url, max_bytes).await?)?)
}

/// Sends a write and checks its status. Always tried, also while offline: a
/// button press gets a real answer.
pub(crate) async fn write(state: &AppState, request: RequestBuilder) -> AppResult<Response> {
    let answer = match request.send().await {
        Ok(response) => check(response).await,
        Err(e) => Err(e.into()),
    };
    state.offline.note(&answer);
    answer
}

pub async fn read_json_limited<T: DeserializeOwned>(response: Response, max_bytes: u64) -> AppResult<T> {
    Ok(serde_json::from_slice(&read_limited(response, max_bytes).await?)?)
}

/// Like [`read_json_limited`], for an answer handed on as it is.
pub async fn read_text_limited(response: Response, max_bytes: u64) -> AppResult<String> {
    let body = read_limited(response, max_bytes).await?;
    Ok(String::from_utf8_lossy(&body).into_owned())
}

pub(crate) async fn read_limited(response: Response, max_bytes: u64) -> AppResult<Vec<u8>> {
    let too_large = || AppError::invalid(format!("response is larger than {max_bytes} bytes"));
    if response.content_length().is_some_and(|n| n > max_bytes) {
        return Err(too_large());
    }
    let mut body = Vec::new();
    let mut stream = response.bytes_stream();
    while let Some(chunk) = stream.next().await {
        let chunk = chunk?;
        if (body.len() + chunk.len()) as u64 > max_bytes {
            return Err(too_large());
        }
        body.extend_from_slice(&chunk);
    }
    Ok(body)
}

/// `POST ${site}/api${path}` with a JSON body, sending the desktop origin so
/// the server's CSRF / Better Auth origin checks accept it.
pub async fn post_json(state: &AppState, path: &str, body: &serde_json::Value) -> AppResult<()> {
    let (url, origin) = target(state, path).await;
    let request = authed(state, &origin, state.http.post(url))
        .await
        .timeout(WRITE_TIMEOUT)
        .header("origin", crate::auth::DEEP_LINK_ORIGIN)
        .json(body);
    write(state, request).await?;
    Ok(())
}

/// An empty `POST ${origin}/api${path}` for a session the launcher itself has
/// forgotten by now: signing out waits for no answer (#2474).
pub async fn post_as(client: &reqwest::Client, session: &Session, path: &str) -> AppResult<()> {
    let mut cookie = HeaderValue::from_str(&session.cookie).map_err(|e| AppError::invalid(e.to_string()))?;
    cookie.set_sensitive(true);
    let request = client
        .post(format!("{}/api{path}", session.origin))
        .timeout(WRITE_TIMEOUT)
        .header(REQUEST_ID_HEADER, new_request_id())
        .header("origin", crate::auth::DEEP_LINK_ORIGIN)
        .header(COOKIE, cookie)
        .json(&serde_json::json!({}));
    check(request.send().await?).await?;
    Ok(())
}

/// Whole-request deadline for every write (#804). The client's connect and
/// read timeouts alone let a server that answers slowly, a byte at a time,
/// keep a write (and the button waiting on it) open for good. Longer than the
/// API takes to give up on a write. A write that ran out may still have been
/// applied, so every retry is safe twice: it reuses the attempt's idempotency
/// key (chat lines) or sets a value rather than adding to one (favourites,
/// settings, layout).
pub const WRITE_TIMEOUT: Duration = Duration::from_secs(30);

/// Header the API's `idempotent()` routes read: a retry with the same key is
/// answered from the first attempt instead of running twice.
pub const IDEMPOTENCY_HEADER: &str = "idempotency-key";

/// Largest JSON body read from the account and chat endpoints.
pub const MAX_JSON_BYTES: u64 = 4 * 1024 * 1024;

/// A random RFC 4122 version 4 UUID (the API's idempotency key format).
pub fn new_idempotency_key() -> String {
    let mut bytes = [0u8; 16];
    if getrandom::fill(&mut bytes).is_err() {
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or_default();
        bytes = nanos.to_le_bytes();
    }
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    let hex = hex::encode(bytes);
    format!(
        "{}-{}-{}-{}-{}",
        &hex[0..8],
        &hex[8..12],
        &hex[12..16],
        &hex[16..20],
        &hex[20..32]
    )
}

/// True for a key in the shape [`new_idempotency_key`] makes (lowercase or
/// uppercase hex UUID), so a key from the UI can be forwarded as is.
pub fn is_idempotency_key(key: &str) -> bool {
    key.len() == 36
        && key.char_indices().all(|(i, c)| match i {
            8 | 13 | 18 | 23 => c == '-',
            _ => c.is_ascii_hexdigit(),
        })
}

/// A mutating call (`POST`, `PATCH`, `DELETE`) with the desktop origin and an
/// idempotency key; the JSON answer is read (at most [`MAX_JSON_BYTES`]).
pub async fn send_json<T: DeserializeOwned>(
    state: &AppState,
    method: reqwest::Method,
    path: &str,
    body: Option<&serde_json::Value>,
    idempotency_key: &str,
) -> AppResult<T> {
    let (url, origin) = target(state, path).await;
    let mut request = authed(state, &origin, state.http.request(method, url))
        .await
        .timeout(WRITE_TIMEOUT)
        .header("origin", crate::auth::DEEP_LINK_ORIGIN)
        .header(IDEMPOTENCY_HEADER, idempotency_key);
    if let Some(body) = body {
        request = request.json(body);
    }
    let response = write(state, request).await?;
    read_json_limited(response, MAX_JSON_BYTES).await
}

/// Like [`send_json`] for routes whose answer isn't needed (`204 No Content`
/// or an echo of what was sent): only the status is checked.
pub async fn send(
    state: &AppState,
    method: reqwest::Method,
    path: &str,
    body: Option<&serde_json::Value>,
    idempotency_key: &str,
) -> AppResult<()> {
    let (url, origin) = target(state, path).await;
    let mut request = authed(state, &origin, state.http.request(method, url))
        .await
        .timeout(WRITE_TIMEOUT)
        .header("origin", crate::auth::DEEP_LINK_ORIGIN)
        .header(IDEMPOTENCY_HEADER, idempotency_key);
    if let Some(body) = body {
        request = request.json(body);
    }
    write(state, request).await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{
        error_parts, get_kept, is_idempotency_key, new_idempotency_key, new_request_id, read_limit, MAX_JSON_BYTES,
    };
    use crate::offline::Keep;
    use crate::settings::Settings;
    use crate::state::AppState;

    #[test]
    fn idempotency_keys_are_v4_uuids() {
        let a = new_idempotency_key();
        assert_ne!(a, new_idempotency_key());
        assert!(is_idempotency_key(&a));
        assert_eq!(&a[14..15], "4");
        assert!(matches!(&a[19..20], "8" | "9" | "a" | "b"));
        assert!(is_idempotency_key("0B2F4C7E-1D3A-4E5F-9A8B-7C6D5E4F3A2B"));
        assert!(!is_idempotency_key("not-a-key"));
        assert!(!is_idempotency_key("0b2f4c7e-1d3a-4e5f-9a8b-7c6d5e4f3a2\n"));
        assert!(!is_idempotency_key("0b2f4c7e11d3a-4e5f-9a8b-7c6d5e4f3a2b"));
    }
    use reqwest::StatusCode;

    /// One HTTP answer on a local port; then nothing listens there any more.
    async fn answers_once(body: &'static str) -> String {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.expect("bind");
        let site = format!("http://{}", listener.local_addr().expect("address"));
        tokio::spawn(async move {
            let (mut socket, _) = listener.accept().await.expect("accept");
            let mut request = [0u8; 2048];
            let _ = socket.read(&mut request).await;
            let head = format!("HTTP/1.1 200 OK\r\ncontent-length: {}\r\nconnection: close\r\n\r\n", body.len());
            let _ = socket.write_all(format!("{head}{body}").as_bytes()).await;
        });
        site
    }

    #[tokio::test]
    async fn the_last_answer_is_kept_for_when_titan_is_gone() {
        let dir = tempfile::tempdir().expect("tempdir");
        let settings = Settings { site_url: answers_once(r#"["core"]"#).await, ..Settings::default() };
        let state = AppState::new(settings, dir.path().join("settings.json")).expect("state");
        let read = |path: &'static str| get_kept::<Vec<String>>(&state, path, MAX_JSON_BYTES, Keep::Public);
        let live = read("/servers").await.expect("live");
        assert_eq!((live.value.as_slice(), live.stale.is_none()), (["core".to_owned()].as_slice(), true));
        let kept = read("/servers").await.expect("kept");
        assert_eq!(kept.value, live.value);
        assert!(kept.stale.expect("why").is_unreachable());
        assert!(read("/other").await.is_err_and(|e| e.is_unreachable()), "nothing saved for it");
    }

    #[test]
    fn a_slow_read_ends_while_somebody_still_waits() {
        // The page asks twice before it says so.
        assert!(read_limit(MAX_JSON_BYTES).as_secs() * 2 <= 30);
        assert!(read_limit(crate::content::manifest::MAX_MANIFEST_BYTES) > read_limit(MAX_JSON_BYTES));
    }

    /// A server that answers a byte at a time never goes quiet, so only a limit
    /// on the whole answer ends it.
    #[tokio::test]
    async fn a_trickling_answer_counts_as_unreachable() {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.expect("bind");
        let url = format!("http://{}/", listener.local_addr().expect("address"));
        tokio::spawn(async move {
            let (mut socket, _) = listener.accept().await.expect("accept");
            // An answer that comes before the request is refused by the client.
            let mut request = [0u8; 2048];
            let _ = socket.read(&mut request).await;
            let _ = socket.write_all(b"HTTP/1.1 200 OK\r\ncontent-length: 1000\r\n\r\n").await;
            while socket.write_all(b" ").await.is_ok() {
                tokio::time::sleep(std::time::Duration::from_millis(20)).await;
            }
        });
        let request = reqwest::Client::new().get(url).timeout(std::time::Duration::from_millis(300));
        let answer = super::read_limited(request.send().await.expect("head"), MAX_JSON_BYTES).await;
        assert!(answer.is_err_and(|e| e.is_unreachable()));
    }

    #[test]
    fn reads_api_and_better_auth_error_bodies() {
        let api = r#"{"error":{"code":"RATE_LIMITED","message":"Slow down","requestId":"r1"}}"#;
        assert_eq!(
            error_parts(StatusCode::TOO_MANY_REQUESTS, api),
            ("RATE_LIMITED".into(), "Slow down".into())
        );
        let better_auth = r#"{"message":"Invalid code","code":"INVALID_CODE"}"#;
        assert_eq!(
            error_parts(StatusCode::BAD_REQUEST, better_auth),
            ("INVALID_CODE".into(), "Invalid code".into())
        );
        assert_eq!(
            error_parts(StatusCode::NOT_FOUND, ""),
            ("HTTP_404".into(), "Not Found".into())
        );
    }

    #[test]
    fn request_ids_are_fresh_and_accepted_by_the_api() {
        let a = new_request_id();
        let b = new_request_id();
        assert_ne!(a, b);
        assert!(a.starts_with("desktop-"));
        assert_eq!(a.len(), 24);
        assert!(a.chars().all(|c| c.is_ascii_alphanumeric() || c == '-'));
    }
}
