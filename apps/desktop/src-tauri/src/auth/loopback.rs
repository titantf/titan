//! Sign-in for the portable launcher (#961): it registers no
//! `titan-desktop://` link, so the browser hands the one-time code to a
//! loopback address instead (RFC 8252 §7.3): `http://127.0.0.1:<port>/auth`,
//! on a port this sign-in opened and only while it waits.
//!
//! The request carries the same `state` and `code` (or `error`) as the deep
//! link, so it goes through the same checks (`handle_deep_links`): a request
//! whose `state` isn't this sign-in's changes nothing. The page the browser
//! gets back only says to go back to the launcher.

use std::time::Duration;

use tauri::{AppHandle, Manager};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};

use super::pending::waits_for;
use super::{handle_deep_links, parse_auth_deep_link, DeepLinkAuth, CALLBACK_URL};
use crate::error::AppResult;
use crate::state::AppState;

/// The path the server sends the browser to; anything else is a 404.
const PATH: &str = "/auth";
/// Longest request head read from the browser.
const MAX_HEAD: usize = 8 * 1024;
/// A connection that sends nothing (browsers open spare ones) is closed.
const READ_TIMEOUT: Duration = Duration::from_secs(10);
/// How often the listener checks that its sign-in still waits.
const POLL: Duration = Duration::from_secs(1);

/// A listener on a free loopback port, opened for one sign-in.
pub struct Listener {
    listener: TcpListener,
    pub port: u16,
}

pub async fn bind() -> AppResult<Listener> {
    let listener = TcpListener::bind(("127.0.0.1", 0)).await?;
    let port = listener.local_addr()?.port();
    Ok(Listener { listener, port })
}

/// The callback URL the server is given (the `state` query goes after it).
pub fn callback_url(port: u16) -> String {
    format!("http://127.0.0.1:{port}{PATH}")
}

/// `GET /auth?state=…&code=… HTTP/1.1` as the deep link it stands for.
pub fn link_of(head: &str) -> Option<url::Url> {
    let line = head.lines().next()?;
    let mut parts = line.split(' ');
    let (method, target, version) = (parts.next()?, parts.next()?, parts.next()?);
    if method != "GET" || !version.starts_with("HTTP/1.") || parts.next().is_some() {
        return None;
    }
    let (path, query) = target.split_once('?').unwrap_or((target, ""));
    if path != PATH || query.is_empty() {
        return None;
    }
    url::Url::parse(&format!("{CALLBACK_URL}?{query}")).ok()
}

/// Serves the sign-in started with `link_state` until it is used,
/// cancelled, replaced by another, or expires.
pub fn spawn(app: AppHandle, listener: Listener, link_state: String) {
    tauri::async_runtime::spawn(async move {
        while waits_for(&app.state::<AppState>().pending_sign_in, &link_state) {
            match tokio::time::timeout(POLL, listener.listener.accept()).await {
                Ok(Ok((stream, _))) => {
                    let app = app.clone();
                    tauri::async_runtime::spawn(async move { serve(&app, stream).await });
                }
                Ok(Err(e)) => log::debug!("sign-in listener: {e}"),
                Err(_) => {}
            }
        }
        log::debug!("sign-in listener on port {} closed", listener.port);
    });
}

async fn read_head(stream: &mut TcpStream) -> Option<String> {
    let mut head = Vec::new();
    let mut buf = [0u8; 1024];
    while !head.windows(4).any(|w| w == b"\r\n\r\n") {
        if head.len() >= MAX_HEAD {
            return None;
        }
        let n = stream.read(&mut buf).await.ok()?;
        if n == 0 {
            break;
        }
        head.extend_from_slice(&buf[..n]);
    }
    String::from_utf8(head).ok()
}

async fn serve(app: &AppHandle, mut stream: TcpStream) {
    let head = tokio::time::timeout(READ_TIMEOUT, read_head(&mut stream)).await.ok().flatten();
    let link = head.as_deref().and_then(link_of);
    let page = match link.as_ref().map(|l| parse_auth_deep_link(l.as_str())) {
        Some(DeepLinkAuth::Code { .. }) => Some(DONE_PAGE),
        Some(DeepLinkAuth::Error { .. }) => Some(FAILED_PAGE),
        _ => None,
    };
    let response = match page {
        Some(body) => response("200 OK", body),
        None => response("404 Not Found", NOT_FOUND_PAGE),
    };
    let _ = stream.write_all(response.as_bytes()).await;
    let _ = stream.shutdown().await;
    if let (Some(link), Some(_)) = (link, page) {
        handle_deep_links(app, vec![link]);
    }
}

fn response(status: &str, body: &str) -> String {
    format!(
        "HTTP/1.1 {status}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nCache-Control: no-store\r\nReferrer-Policy: no-referrer\r\nContent-Security-Policy: default-src 'none'; style-src 'unsafe-inline'\r\nX-Content-Type-Options: nosniff\r\nConnection: close\r\n\r\n{body}",
        body.len()
    )
}

/// A small page of its own (no script, nothing loaded from outside).
macro_rules! page {
    ($title:literal, $text:literal) => {
        concat!(
            "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\"><title>Titan Launcher</title>",
            "<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b0b0d;color:#e8e8ea;",
            "font:16px/1.5 system-ui,sans-serif}main{max-width:28rem;padding:2rem;text-align:center}",
            "h1{font-size:1.4rem;margin:0 0 .5rem}p{margin:0;color:#a5a5ad}</style></head><body><main><h1>",
            $title,
            "</h1><p>",
            $text,
            "</p></main></body></html>"
        )
    };
}

const DONE_PAGE: &str = page!(
    "Back to Titan Launcher",
    "The launcher is finishing your sign-in. You can close this tab."
);
const FAILED_PAGE: &str = page!(
    "Sign-in didn't finish",
    "Go back to Titan Launcher to try again. You can close this tab."
);

const NOT_FOUND_PAGE: &str = "<!doctype html><title>Not found</title>";

#[cfg(test)]
mod tests {
    use super::*;

    const STATE: &str = "0123456789abcdef0123456789abcdef";

    #[test]
    fn the_request_becomes_the_deep_link() {
        let code = "A".repeat(48);
        let head = format!("GET /auth?state={STATE}&code={code} HTTP/1.1\r\nHost: 127.0.0.1:5000\r\n\r\n");
        let link = link_of(&head).expect("link");
        assert_eq!(
            parse_auth_deep_link(link.as_str()),
            DeepLinkAuth::Code { state: STATE.into(), code }
        );
        let head = format!("GET /auth?state={STATE}&error=access_denied HTTP/1.1\r\n\r\n");
        assert_eq!(
            parse_auth_deep_link(link_of(&head).expect("link").as_str()),
            DeepLinkAuth::Error { state: STATE.into(), code: "access_denied".into() }
        );
    }

    #[test]
    fn other_requests_are_not_links() {
        for head in [
            "GET /favicon.ico HTTP/1.1\r\n\r\n",
            "GET /auth HTTP/1.1\r\n\r\n",
            "POST /auth?state=x HTTP/1.1\r\n\r\n",
            "GET /authx?state=x HTTP/1.1\r\n\r\n",
            "GET /auth?state=x HTTP/1.1 extra\r\n\r\n",
            "GET /auth?state=x SPDY/3\r\n\r\n",
            "",
        ] {
            assert_eq!(link_of(head), None, "{head:?}");
        }
    }

    #[test]
    fn the_callback_is_a_loopback_address() {
        assert_eq!(callback_url(49152), "http://127.0.0.1:49152/auth");
        assert!(DONE_PAGE.contains("<h1>Back to Titan Launcher</h1>"));
        assert!(FAILED_PAGE.contains("<h1>Sign-in didn't finish</h1>"));
    }

    #[tokio::test]
    async fn the_listener_answers_on_loopback_only() {
        let listener = bind().await.expect("bind");
        assert!(listener.port > 0);
        assert!(listener.listener.local_addr().expect("addr").ip().is_loopback());
    }

    #[test]
    fn pages_are_plain_html() {
        let r = response("200 OK", DONE_PAGE);
        assert!(r.starts_with("HTTP/1.1 200 OK\r\n"));
        assert!(r.contains(&format!("Content-Length: {}\r\n", DONE_PAGE.len())));
        assert!(r.ends_with("</html>"));
    }
}
