//! The notifier's own live stream, `GET /api/live?launcher=1` (#1532).
//!
//! The page's stream (`live.rs`) goes with the window while the launcher is in
//! the tray, so this one runs in Rust for as long as somebody is signed in.
//! `launcher=1` tells titan.tf that this PC shows Windows notifications: its
//! browsers stay quiet while the stream is open. Only the `me` hint matters
//! here; what is new is asked for with a normal request.

use std::time::Duration;

use futures_util::StreamExt;
use reqwest::header::{HeaderName, CONTENT_TYPE, RETRY_AFTER};
use serde::Deserialize;

use crate::api;
use crate::live::{is_event_stream, Utf8Carry};
use crate::state::AppState;

const PATH: &str = "/live?launcher=1";
/// The server writes a comment every 15 seconds; a line this quiet is dead.
const SILENCE: Duration = Duration::from_secs(45);
/// Longest wait between tries.
const MAX_BACKOFF: Duration = Duration::from_secs(60);
/// A server without live updates is asked again after this long.
const NOT_THERE: Duration = Duration::from_secs(5 * 60);
/// An event is a few hundred bytes; more without an end is not one.
const MAX_EVENT_BYTES: usize = 256 * 1024;

/// What the stream says that matters for notifications.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Signal {
    /// Connected; not `resumed`: events may have been missed.
    Ready { resumed: bool },
    /// Something of the signed-in account changed.
    Account,
    /// Events were missed.
    Reset,
}

/// How a connection ended.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum End {
    /// It could not be made, or it was open and closed.
    Closed,
    /// The server said no.
    Refused { status: u16, retry_after: Option<u64> },
}

#[derive(Deserialize)]
struct Ready {
    #[serde(default)]
    resumed: bool,
}

#[derive(Deserialize)]
struct Hints {
    #[serde(default)]
    hints: Vec<Hint>,
}

#[derive(Deserialize)]
struct Hint {
    topic: String,
}

/// Reads Server-Sent Events as they come in, cut anywhere.
#[derive(Default)]
struct Parser {
    pending: String,
    event: String,
    data: String,
    id: Option<String>,
    /// Id of the last whole event, to resume after it.
    last_id: Option<String>,
}

impl Parser {
    fn push(&mut self, text: &str) -> Vec<Signal> {
        self.pending.push_str(text);
        let mut signals = Vec::new();
        while let Some(end) = self.pending.find('\n') {
            let line: String = self.pending.drain(..=end).collect();
            signals.extend(self.line(line.trim_end_matches(['\r', '\n'])));
        }
        if self.pending.len() + self.data.len() > MAX_EVENT_BYTES {
            self.pending.clear();
            self.data.clear();
        }
        signals
    }

    fn line(&mut self, line: &str) -> Option<Signal> {
        if line.is_empty() {
            return self.finish();
        }
        let (field, value) = line.split_once(':').unwrap_or((line, ""));
        let value = value.strip_prefix(' ').unwrap_or(value);
        match field {
            "event" => value.clone_into(&mut self.event),
            "id" => self.id = Some(value.to_owned()),
            "data" => {
                if !self.data.is_empty() {
                    self.data.push('\n');
                }
                self.data.push_str(value);
            }
            // A comment (the heartbeat) or a field nobody needs.
            _ => {}
        }
        None
    }

    fn finish(&mut self) -> Option<Signal> {
        let event = std::mem::take(&mut self.event);
        let data = std::mem::take(&mut self.data);
        if let Some(id) = self.id.take() {
            self.last_id = Some(id).filter(|id| !id.is_empty());
        }
        match event.as_str() {
            "ready" => Some(Signal::Ready {
                resumed: serde_json::from_str::<Ready>(&data).is_ok_and(|ready| ready.resumed),
            }),
            "hints" => {
                let hints = serde_json::from_str::<Hints>(&data).ok()?.hints;
                hints.iter().any(|hint| hint.topic == "me").then_some(Signal::Account)
            }
            "reset" => Some(Signal::Reset),
            _ => None,
        }
    }
}

/// Follows the stream until it ends, telling `on` what comes in. `last_id`
/// carries the place to resume at from one connection to the next.
pub async fn follow(state: &AppState, last_id: &mut Option<String>, mut on: impl FnMut(Signal)) -> End {
    let response = match api::open_event_stream(state, PATH, last_id.as_deref()).await {
        Ok(response) => response,
        Err(e) => {
            log::debug!("notifications: no live updates: {e}");
            return End::Closed;
        }
    };
    let status = response.status();
    let text_of = |name: HeaderName| response.headers().get(name).and_then(|value| value.to_str().ok());
    if !status.is_success() {
        return End::Refused {
            status: status.as_u16(),
            retry_after: text_of(RETRY_AFTER).and_then(|value| value.trim().parse().ok()),
        };
    }
    if !is_event_stream(text_of(CONTENT_TYPE)) {
        // Another page answers there: as good as not there.
        return End::Refused {
            status: 404,
            retry_after: None,
        };
    }
    let mut parser = Parser {
        last_id: last_id.clone(),
        ..Parser::default()
    };
    let mut carry = Utf8Carry::default();
    let mut body = response.bytes_stream();
    loop {
        match tokio::time::timeout(SILENCE, body.next()).await {
            Ok(Some(Ok(bytes))) => {
                let signals = parser.push(&carry.push(&bytes));
                last_id.clone_from(&parser.last_id);
                signals.into_iter().for_each(&mut on);
            }
            Ok(Some(Err(e))) => {
                log::debug!("notifications: live updates dropped: {e}");
                state.offline.note::<()>(&Err(e.into()));
                return End::Closed;
            }
            Ok(None) | Err(_) => return End::Closed,
        }
    }
}

/// How long to wait before the next try. `failures`: tries since the last
/// connection that worked; `spread` (0 to 1) keeps launchers from coming back
/// all at once.
pub fn retry_delay(end: &End, failures: u32, spread: f64) -> Duration {
    let backoff = Duration::from_secs(1 << failures.min(6)).min(MAX_BACKOFF);
    let backoff = backoff.mul_f64(0.8 + 0.4 * spread.clamp(0.0, 1.0));
    match end {
        End::Refused {
            status: 404 | 405 | 501, ..
        } => NOT_THERE,
        End::Refused {
            retry_after: Some(seconds), ..
        } => backoff.max(Duration::from_secs(*seconds).min(NOT_THERE)),
        _ => backoff,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::live::tests::{serve, state_for};

    const EVENTS: &str = concat!(
        ": hello\n\n",
        "event: ready\nid: 7\ndata: {\"resumed\":false}\n\n",
        "event: hints\nid: 8\ndata: {\"hints\":[{\"topic\":\"market\"}]}\n\n",
        "event: hints\r\nid: 9\r\ndata: {\"hints\":[{\"topic\":\"servers\"},{\"topic\":\"me\"}]}\r\n\r\n",
        "event: reset\ndata: {}\n\n",
        "event: ready\ndata: {\"resumed\":true}\n\n",
        "event: hints\nid: 10\ndata: {\"hints\":[{\"topic\":\"me\"}]}\n",
    );

    #[test]
    fn reads_events_cut_anywhere() {
        let expected = [
            Signal::Ready { resumed: false },
            Signal::Account,
            Signal::Reset,
            Signal::Ready { resumed: true },
        ];
        for cut in 0..=EVENTS.len() {
            let mut parser = Parser::default();
            let mut signals = parser.push(&EVENTS[..cut]);
            signals.extend(parser.push(&EVENTS[cut..]));
            assert_eq!(signals, expected, "cut at {cut}");
            // The last event is not whole yet: it is asked for again.
            assert_eq!(parser.last_id.as_deref(), Some("9"));
        }
    }

    #[test]
    fn odd_events_are_no_signal() {
        let mut parser = Parser::default();
        assert!(parser.push("event: hints\ndata: not json\n\nevent: other\ndata: {}\n\ndata: {}\n\n").is_empty());
        assert_eq!(parser.push("event: ready\ndata: ?\n\n"), [Signal::Ready { resumed: false }]);
        parser.push(&"x".repeat(MAX_EVENT_BYTES + 1));
        assert!(parser.pending.is_empty());
    }

    #[test]
    fn waits_longer_after_each_failure() {
        let wait = |failures| retry_delay(&End::Closed, failures, 0.5).as_secs_f64().round() as u64;
        assert_eq!([wait(0), wait(1), wait(3), wait(6), wait(40)], [1, 2, 8, 60, 60]);
        assert!(retry_delay(&End::Closed, 2, 0.0) < retry_delay(&End::Closed, 2, 1.0));
    }

    #[test]
    fn listens_to_what_the_server_asks_for() {
        let refused = |status, retry_after| End::Refused { status, retry_after };
        assert_eq!(retry_delay(&refused(404, None), 0, 0.5), NOT_THERE);
        assert_eq!(retry_delay(&refused(429, Some(30)), 0, 0.5), Duration::from_secs(30));
        assert_eq!(retry_delay(&refused(503, Some(1_000_000)), 0, 0.5), NOT_THERE);
        assert_eq!(retry_delay(&refused(503, None), 0, 0.5), Duration::from_secs(1));
    }

    #[tokio::test]
    async fn says_the_launcher_is_running_and_resumes() {
        let (origin, seen) = serve(
            "HTTP/1.1 200 OK\r\ncontent-type: text/event-stream\r\nconnection: close\r\n\r\n",
            vec![b"event: ready\ndata: {\"resumed\":tr", b"ue}\n\nid: 42\nevent: hints\ndata: {\"hints\":[{\"topic\":\"me\"}]}\n\n"],
        )
        .await;
        let mut last_id = Some("41".to_owned());
        let mut signals = Vec::new();
        let end = follow(&state_for(&origin), &mut last_id, |signal| signals.push(signal)).await;
        assert_eq!(end, End::Closed);
        assert_eq!(signals, [Signal::Ready { resumed: true }, Signal::Account]);
        assert_eq!(last_id.as_deref(), Some("42"));
        let request = seen.lock().expect("lock").clone();
        assert!(request.starts_with("get /api/live?launcher=1 "), "{request}");
        assert!(request.contains("last-event-id: 41"), "{request}");
    }

    #[tokio::test]
    async fn a_refusal_keeps_its_retry_after() {
        let (origin, _) = serve(
            "HTTP/1.1 429 Too Many Requests\r\nretry-after: 30\r\ncontent-length: 0\r\nconnection: close\r\n\r\n",
            Vec::new(),
        )
        .await;
        let end = follow(&state_for(&origin), &mut None, |_| {}).await;
        let expected = End::Refused {
            status: 429,
            retry_after: Some(30),
        };
        assert_eq!(end, expected);
    }
}
