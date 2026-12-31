//! What people read when something fails (#1380): one short, plain sentence
//! for every [`AppError`]. The technical text (`Display`) goes to the log and
//! behind "Show details".

use std::io::ErrorKind;

use crate::error::{is_cut_off, AppError};

const AGAIN: &str = "Something went wrong. Try again.";
const DOWN: &str = "titan.tf has a problem right now. Try again in a few minutes.";
const DAMAGED: &str = "A downloaded file arrived damaged. Try again.";
pub const DRIVE_FULL: &str = "The drive is full. Free up some space and try again.";
/// Longest message shown as it is.
const MAX_MESSAGE: usize = 400;

impl AppError {
    /// The message for the UI.
    pub fn friendly(&self) -> String {
        match self {
            Self::Offline => "Can't reach titan.tf right now. Check your internet and try again.".into(),
            Self::Http(e) => http(e).into(),
            Self::Json(_) => "The launcher got data it couldn't read. Try again.".into(),
            Self::Api { status, code, message } => api(*status, code, message),
            Self::SteamNotFound => "Steam wasn't found on this computer. Install Steam, then try again.".into(),
            Self::Tf2NotFound => "Team Fortress 2 wasn't found. Choose its folder, then try again.".into(),
            Self::InvalidTf2Path(_) => "That isn't a Team Fortress 2 folder. Choose the folder named Team Fortress 2.".into(),
            Self::Tf2Moved(_) => "Your Team Fortress 2 folder isn't there any more. Choose it again.".into(),
            Self::UnsafePath(_) => "One of the files has a name that isn't safe to use.".into(),
            Self::Checksum { .. } => DAMAGED.into(),
            Self::DiskSpace { needed, available } => format!(
                "Not enough space on the drive. This needs {} and {} is free.",
                size(*needed),
                size(*available)
            ),
            Self::Cancelled => "Cancelled.".into(),
            Self::Busy(job) => format!("Still busy with {job}. Wait for it to finish, then try again."),
            Self::NotFound(text) => or_plain(text, "That isn't there any more."),
            // Only the launcher knows these files, so TF2 isn't the one.
            Self::InUse { path, .. } if path.ends_with(".part") => {
                "Another program, such as your antivirus, has a downloaded file open. Wait a moment, then try again. \
                 What is downloaded is kept."
                    .into()
            }
            Self::Removed { path } => format!(
                "Another program, such as your antivirus, removed {}. Allow Titan Launcher there, then try again.",
                file_name(path)
            ),
            Self::InUse { path, .. } => format!("{} is in use. Close TF2 and try again.", file_name(path)),
            Self::NoAccess { path, .. } => format!(
                "The launcher isn't allowed to change the folder {}. Give your account full access to it, then try again.",
                file_name(path)
            ),
            Self::GameRunning => "TF2 is running. Close it and try again.".into(),
            Self::Io(e) => match file_problem(e) {
                Some(why) => why.into(),
                None => AGAIN.into(),
            },
            Self::Fs { path, source, .. } => match file_problem(source) {
                Some(why) => why.into(),
                None => format!("Couldn't change {}. Try again.", file_name(path)),
            },
            Self::AlreadyExists(text) => or_plain(text, "There is already one with that name."),
            Self::NotSignedIn => "Sign in first.".into(),
            Self::Keyring(_) => "This computer couldn't save your sign-in. Restart the launcher and sign in again.".into(),
            Self::Zip(_) => "That zip file is damaged. Try another one.".into(),
            Self::Open { what, .. } => format!("Couldn't open {what}. Try again."),
            Self::Invalid(text) | Self::Wrapper(text) | Self::Updater(text) => or_plain(text, AGAIN),
            Self::Tauri(_) | Self::Join(_) => AGAIN.into(),
        }
    }
}

/// `text` when it already is a sentence for people, else `plain`.
fn or_plain(text: &str, plain: &str) -> String {
    let text = text.trim();
    let sentence = text.ends_with(['.', '!', '?']) && !text.contains("http") && text.chars().count() <= MAX_MESSAGE;
    let shown = if sentence { text } else { plain };
    shown.to_owned()
}

fn http(e: &reqwest::Error) -> &'static str {
    if e.is_timeout() {
        "That took too long. Check your internet and try again."
    } else if e.is_connect() {
        "Couldn't connect. Check your internet and try again."
    } else if e.is_request() || is_cut_off(e) {
        "The connection was cut off. Try again."
    } else {
        AGAIN
    }
}

/// An error answer. A refusal the API explained itself keeps its words, and so
/// do the messages made here for GitHub and GameBanana.
fn api(status: u16, code: &str, message: &str) -> String {
    let message = message.trim();
    let ours = code.starts_with("MOD_") || code.starts_with("GAMEBANANA_");
    if status >= 500 && !ours {
        return DOWN.into();
    }
    if code == "VALIDATION_ERROR" {
        return "That didn't go through. Check what you entered and try again.".into();
    }
    let explained = !code.starts_with("HTTP_") && message.contains(' ') && !message.contains(['<', '{']);
    if explained && message.chars().count() <= MAX_MESSAGE {
        return message.to_owned();
    }
    match status {
        401 => "Sign in again to do that.",
        403 => "You can't do that with this account.",
        404 | 410 => "That isn't there any more.",
        408 => "That took too long. Try again.",
        429 => "That was a lot at once. Wait a minute, then try again.",
        _ => AGAIN,
    }
    .into()
}

/// Why a file couldn't be read or written, when the reason helps.
fn file_problem(e: &std::io::Error) -> Option<&'static str> {
    match e.kind() {
        ErrorKind::StorageFull => Some(DRIVE_FULL),
        ErrorKind::PermissionDenied => Some("The launcher isn't allowed to change that file. Close TF2 and try again."),
        ErrorKind::ReadOnlyFilesystem => Some("That drive can only be read, not changed."),
        ErrorKind::NotFound => Some("A file or folder the launcher needs isn't there any more."),
        ErrorKind::ConnectionReset | ErrorKind::ConnectionAborted | ErrorKind::TimedOut => {
            Some("The connection was cut off. Try again.")
        }
        _ => None,
    }
}

fn file_name(path: &str) -> &str {
    path.rsplit(['/', '\\']).find(|part| !part.is_empty()).unwrap_or(path)
}

/// "1.4 GB" or "320 MB".
pub fn size(bytes: u64) -> String {
    let mb = bytes as f64 / (1024.0 * 1024.0);
    if mb >= 1024.0 {
        format!("{:.1} GB", mb / 1024.0)
    } else {
        format!("{} MB", mb.ceil() as u64)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn api_error(status: u16, code: &str, message: &str) -> String {
        AppError::Api { status, code: code.into(), message: message.into() }.friendly()
    }

    #[test]
    fn answers_never_show_codes_or_pages() {
        for status in [500, 502, 503, 522] {
            assert_eq!(api_error(status, &format!("HTTP_{status}"), "Bad Gateway"), DOWN);
        }
        assert_eq!(api_error(500, "INTERNAL_ERROR", "Internal server error"), DOWN);
        assert_eq!(api_error(404, "HTTP_404", "Not Found"), "That isn't there any more.");
        assert_eq!(api_error(418, "HTTP_418", "I'm a teapot"), AGAIN);
        assert_eq!(api_error(400, "BAD", "<html> <body>"), AGAIN);
    }

    #[test]
    fn explained_refusals_keep_their_words() {
        assert_eq!(api_error(409, "FAVORITES_FULL", "Your list is full."), "Your list is full.");
        assert_eq!(api_error(503, "GAMEBANANA_DOWN", "GameBanana is down."), "GameBanana is down.");
    }

    #[test]
    fn own_sentences_pass_and_raw_text_does_not() {
        assert_eq!(AppError::invalid("Pick what to install.").friendly(), "Pick what to install.");
        assert_eq!(AppError::invalid("os error 5").friendly(), AGAIN);
        assert_eq!(AppError::Updater("see https://x.tf/a.".into()).friendly(), AGAIN);
        assert_eq!(AppError::NotFound("pack core".into()).friendly(), "That isn't there any more.");
    }

    #[test]
    fn files_and_sizes_read_well() {
        let source = std::io::Error::from(ErrorKind::PermissionDenied);
        let in_use = AppError::InUse { path: "C:\\tf\\custom\\hud.vpk".into(), source };
        assert_eq!(in_use.friendly(), "hud.vpk is in use. Close TF2 and try again.");
        let source = std::io::Error::from(ErrorKind::PermissionDenied);
        let scanned = AppError::InUse { path: "C:\\tf\\titan_staging\\a.bsp.part".into(), source }.friendly();
        assert!(scanned.contains("your antivirus") && !scanned.contains("Close TF2"), "{scanned}");
        let removed = AppError::Removed { path: "maps/a.bsp".into() }.friendly();
        assert!(removed.contains("removed a.bsp."), "{removed}");
        let source = std::io::Error::from(ErrorKind::PermissionDenied);
        let closed = AppError::NoAccess { path: "D:\\Games\\tf\\custom".into(), source };
        assert_eq!(
            closed.friendly(),
            "The launcher isn't allowed to change the folder custom. Give your account full access to it, then try again."
        );
        let full = AppError::DiskSpace { needed: 3 * 1024 * 1024 * 1024 / 2, available: 10 * 1024 * 1024 };
        assert_eq!(full.friendly(), "Not enough space on the drive. This needs 1.5 GB and 10 MB is free.");
    }
}
