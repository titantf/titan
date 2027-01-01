//! Failed update steps as client errors (#854), with nothing private in them.

use tauri::{AppHandle, Runtime};

/// Steps whose failure is a client error (#854). A failed check is most
/// often just offline, so it only shows in the app and the log.
const REPORTED_STEPS: [&str; 3] = ["download", "signature", "install"];

/// True the first time `step` fails in this update attempt (reported steps only).
pub fn should_report(reported: &mut Vec<&'static str>, step: &'static str) -> bool {
    if !REPORTED_STEPS.contains(&step) || reported.contains(&step) {
        return false;
    }
    reported.push(step);
    true
}

/// The report for a failed step, in the UI crash reporter's shape
/// (`commands::client_error_body`): no user folder names, no URL queries.
fn failure_report(step: &str, message: &str) -> crate::commands::ClientErrorReport {
    crate::commands::ClientErrorReport {
        message: format!("update {step} failed: {}", scrub(message)),
        name: Some("UpdateError".into()),
        request_id: None,
        route: Some(format!("/updater/{step}")),
        stack: None,
    }
}

/// Sends one client error report in the background; it never blocks or fails
/// the updater.
pub fn report_failure<R: Runtime>(app: &AppHandle<R>, step: &str, message: &str) {
    crate::commands::send_client_error(app, &failure_report(step, message));
}

/// Error text that is safe to send: the user folder name in paths becomes
/// `~`, URL query strings (signed links, tokens) are dropped, and the text
/// is cut to 300 characters.
fn scrub(message: &str) -> String {
    const USER_DIRS: [&str; 3] = ["\\users\\", "/users/", "/home/"];
    let lower = message.to_ascii_lowercase();
    let mut out = String::with_capacity(message.len());
    let mut i = 0;
    while i < message.len() {
        let rest = &lower[i..];
        if let Some(dir) = USER_DIRS.iter().find(|dir| rest.starts_with(**dir)) {
            let start = i + dir.len();
            let end = message[start..]
                .find(['\\', '/', '"', '\'', '\n'])
                .map_or(message.len(), |n| start + n);
            out.push_str(&message[i..start]);
            out.push('~');
            i = end;
            continue;
        }
        let in_url = message[..i].rsplit(char::is_whitespace).next().is_some_and(|w| w.contains("://"));
        if rest.starts_with('?') && in_url {
            i = message[i..]
                .find(|c: char| c.is_whitespace() || matches!(c, '"' | '\'' | ')'))
                .map_or(message.len(), |n| i + n);
            continue;
        }
        let c = message[i..].chars().next().unwrap_or_default();
        out.push(c);
        i += c.len_utf8();
    }
    out.chars().take(300).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn each_reported_step_is_sent_once_per_attempt() {
        let mut reported = Vec::new();
        assert!(!should_report(&mut reported, "check"));
        assert!(should_report(&mut reported, "download"));
        assert!(!should_report(&mut reported, "download"));
        assert!(should_report(&mut reported, "signature"));
        assert!(should_report(&mut reported, "install"));
        reported.clear();
        assert!(should_report(&mut reported, "download"));
    }

    #[test]
    fn failure_report_hides_user_folders_and_url_queries() {
        let report = failure_report(
            "install",
            "failed to run C:\\Users\\Jane Doe\\AppData\\setup.exe from https://cdn.example/a.exe?token=abc (os error 5); /home/jane/x",
        );
        let body = crate::commands::client_error_body(&report, "0.2.23");
        let message = body["message"].as_str().unwrap();
        assert!(message.starts_with("update install failed: failed to run C:\\Users\\~\\AppData"), "{message}");
        assert!(!message.to_lowercase().contains("jane"), "{message}");
        assert!(!message.contains("token"), "{message}");
        assert!(message.contains("https://cdn.example/a.exe (os error 5); /home/~/x"), "{message}");
        assert_eq!(body["app"], "desktop");
        assert_eq!(body["version"], "0.2.23");
        assert_eq!(body["name"], "UpdateError");
        assert_eq!(body["route"], "/updater/install");
        assert_eq!(scrub(&"é".repeat(400)).chars().count(), 300);
    }
}
