//! Application error type. Every command returns `AppResult<T>`; errors reach
//! the UI serialized as `{ code, message, detail }`: a sentence for people
//! (`friendly`) and the technical text, which is also logged.

use serde::{Serialize, Serializer};

#[derive(Debug, thiserror::Error)]
pub enum AppError {
    /// titan.tf is known to be out of reach (`offline`); nothing was sent.
    #[error("titan.tf can't be reached")]
    Offline,
    #[error("I/O error: {0}")]
    Io(#[from] std::io::Error),
    #[error("network error: {0}")]
    Http(#[from] reqwest::Error),
    #[error("invalid JSON: {0}")]
    Json(#[from] serde_json::Error),
    #[error("{message}")]
    Api {
        status: u16,
        code: String,
        message: String,
    },
    #[error("Steam installation not found")]
    SteamNotFound,
    #[error("Team Fortress 2 installation not found — set the path in Settings")]
    Tf2NotFound,
    #[error("not a TF2 installation: {0}")]
    InvalidTf2Path(String),
    /// The folder in the settings no longer is one: moved, renamed or deleted.
    #[error("the TF2 folder in the settings can't be used: {0}")]
    Tf2Moved(String),
    #[error("unsafe path rejected: {0}")]
    UnsafePath(String),
    #[error("checksum mismatch for {path}")]
    Checksum { path: String },
    #[error("not enough disk space: {needed} bytes needed, {available} available")]
    DiskSpace { needed: u64, available: u64 },
    #[error("operation cancelled")]
    Cancelled,
    #[error("{0} is already in progress")]
    Busy(String),
    #[error("not found: {0}")]
    NotFound(String),
    /// A rename/delete failed because another program holds the files
    /// (TF2 keeps VPKs in `tf/custom` open, antivirus scans new files).
    #[error("{path} is in use by another program — close TF2 and try again ({source})")]
    InUse {
        path: String,
        #[source]
        source: std::io::Error,
    },
    /// A file that was just written is gone: an antivirus took it.
    #[error("{path} was removed by another program")]
    Removed { path: String },
    /// This account may not change the folder `path`.
    #[error("no permission to change {path} ({source})")]
    NoAccess {
        path: String,
        #[source]
        source: std::io::Error,
    },
    #[error("TF2 is running. Close it and try again.")]
    GameRunning,
    /// A file operation failed; `path` says where.
    #[error("{action} {path}: {source}")]
    Fs {
        action: &'static str,
        path: String,
        #[source]
        source: std::io::Error,
    },
    /// The system couldn't open something: a link, Steam, a folder.
    #[error("cannot open {what}: {reason}")]
    Open { what: &'static str, reason: String },
    #[error("already exists: {0}")]
    AlreadyExists(String),
    #[error("not signed in")]
    NotSignedIn,
    #[error("secure storage error: {0}")]
    Keyring(#[from] keyring::Error),
    #[error("zip error: {0}")]
    Zip(#[from] zip::result::ZipError),
    #[error("invalid input: {0}")]
    Invalid(String),
    /// Steam inside a Mac's Wine bottle could not be opened; says why.
    #[error("{0}")]
    Wrapper(String),
    #[error("updater: {0}")]
    Updater(String),
    #[error(transparent)]
    Tauri(#[from] tauri::Error),
    #[error("background task failed: {0}")]
    Join(#[from] tokio::task::JoinError),
}

impl AppError {
    /// Stable machine-readable code for the UI.
    pub fn code(&self) -> &str {
        match self {
            Self::Offline => "OFFLINE",
            Self::Io(_) => "IO",
            Self::Http(_) => "NETWORK",
            Self::Json(_) => "JSON",
            Self::Api { code, .. } => code,
            Self::SteamNotFound => "STEAM_NOT_FOUND",
            Self::Tf2NotFound | Self::Tf2Moved(_) => "TF2_NOT_FOUND",
            Self::InvalidTf2Path(_) => "INVALID_TF2_PATH",
            Self::UnsafePath(_) => "UNSAFE_PATH",
            Self::Checksum { .. } => "CHECKSUM",
            Self::DiskSpace { .. } => "DISK_SPACE",
            Self::Cancelled => "CANCELLED",
            Self::Busy(_) => "BUSY",
            Self::NotFound(_) => "NOT_FOUND",
            Self::InUse { .. } => "IN_USE",
            Self::Removed { .. } => "REMOVED",
            Self::NoAccess { .. } => "NO_ACCESS",
            Self::GameRunning => "GAME_RUNNING",
            Self::Fs { .. } => "IO",
            Self::Open { .. } => "OPEN",
            Self::AlreadyExists(_) => "ALREADY_EXISTS",
            Self::NotSignedIn => "NOT_SIGNED_IN",
            Self::Keyring(_) => "KEYRING",
            Self::Zip(_) => "ZIP",
            Self::Invalid(_) => "INVALID",
            Self::Wrapper(_) => "WRAPPER",
            Self::Updater(_) => "UPDATER",
            Self::Tauri(_) => "TAURI",
            Self::Join(_) => "TASK",
        }
    }

    pub fn invalid(message: impl Into<String>) -> Self {
        Self::Invalid(message.into())
    }

    /// The system couldn't open `what` ("your browser", "Steam", "the folder").
    pub fn open(what: &'static str, reason: impl std::fmt::Display) -> Self {
        Self::Open { what, reason: reason.to_string() }
    }

    /// The drive ran out of space halfway.
    pub fn is_drive_full(&self) -> bool {
        matches!(self, Self::Io(e) | Self::Fs { source: e, .. } if e.kind() == std::io::ErrorKind::StorageFull)
    }

    /// No answer from the server itself: no connection, or a gateway saying
    /// that nothing behind it works. A plain 500 is an answer.
    pub fn is_unreachable(&self) -> bool {
        match self {
            Self::Offline => true,
            Self::Http(e) => e.is_timeout() || e.is_connect() || e.is_request() || is_cut_off(e),
            Self::Api { status, code, .. } => {
                matches!(*status, 502..=504 | 520..=530) && !code.starts_with("GAMEBANANA_")
            }
            _ => false,
        }
    }

    /// Transient errors worth retrying (network hiccups, 5xx, 408/429, a file
    /// that an antivirus is looking at).
    pub fn is_retryable(&self) -> bool {
        match self {
            Self::Offline => true,
            Self::Http(e) => {
                e.is_timeout()
                    || e.is_connect()
                    || e.is_request()
                    || is_cut_off(e)
                    || e.status().is_some_and(|s| s.is_server_error() || s.as_u16() == 429)
            }
            Self::Api { status, .. } => *status >= 500 || *status == 408 || *status == 429,
            Self::Checksum { .. } | Self::InUse { .. } => true,
            Self::Io(e) => matches!(
                e.kind(),
                std::io::ErrorKind::ConnectionReset
                    | std::io::ErrorKind::ConnectionAborted
                    | std::io::ErrorKind::TimedOut
                    | std::io::ErrorKind::UnexpectedEof
                    | std::io::ErrorKind::Interrupted
            ),
            _ => false,
        }
    }
}

/// The connection dropped in the middle of an answer. reqwest calls that a
/// decode error, not a body error; JSON is never read by reqwest here, so an
/// answer that makes no sense is not among them.
pub fn is_cut_off(e: &reqwest::Error) -> bool {
    e.is_body() || e.is_decode()
}

#[derive(Serialize)]
struct WireError<'a> {
    code: &'a str,
    message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    detail: Option<String>,
}

impl Serialize for AppError {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let (message, detail) = (self.friendly(), self.to_string());
        if !matches!(self, Self::Offline | Self::Cancelled) {
            log::warn!("{}: {detail}", self.code());
        }
        WireError {
            code: self.code(),
            detail: (detail != message).then_some(detail),
            message,
        }
        .serialize(serializer)
    }
}

pub type AppResult<T> = Result<T, AppError>;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn serializes_as_code_and_message() {
        let json = serde_json::to_value(AppError::Cancelled).expect("serialize");
        assert_eq!(json["code"], "CANCELLED");
        assert_eq!(json["message"], "Cancelled.");
        assert_eq!(json["detail"], "operation cancelled");
        let running = serde_json::to_value(AppError::GameRunning).expect("serialize");
        assert!(running.get("detail").is_none(), "nothing to add");
        let api = AppError::Api {
            status: 401,
            code: "UNAUTHORIZED".into(),
            message: "Sign in required".into(),
        };
        assert_eq!(serde_json::to_value(api).expect("serialize")["code"], "UNAUTHORIZED");
    }

    #[test]
    fn only_a_missing_server_is_unreachable() {
        let api = |status: u16, code: &str| AppError::Api { status, code: code.into(), message: String::new() };
        assert!(AppError::Offline.is_unreachable());
        assert!(api(503, "HTTP_503").is_unreachable());
        assert!(api(522, "HTTP_522").is_unreachable());
        assert!(!api(500, "INTERNAL_ERROR").is_unreachable());
        assert!(!api(503, "GAMEBANANA_DOWN").is_unreachable());
        assert!(!api(404, "NOT_FOUND").is_unreachable());
    }

    /// The first answer comes whole; the second stops after a few bytes.
    #[tokio::test]
    async fn an_answer_cut_off_halfway_is_a_lost_connection() {
        use crate::{api::get_kept, offline::Keep, settings::Settings, state::AppState};
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.expect("bind");
        let site_url = format!("http://{}", listener.local_addr().expect("address"));
        tokio::spawn(async move {
            for (length, body) in [(8, r#"["core"]"#), (1000, r#"["co"#), (1000, r#"["co"#)] {
                let (mut socket, _) = listener.accept().await.expect("accept");
                let mut request = [0u8; 2048];
                let _ = socket.read(&mut request).await;
                let head = format!("HTTP/1.1 200 OK\r\ncontent-length: {length}\r\nconnection: close\r\n\r\n");
                let _ = socket.write_all(format!("{head}{body}").as_bytes()).await;
            }
        });
        let dir = tempfile::tempdir().expect("tempdir");
        let settings = Settings { site_url, ..Settings::default() };
        let state = AppState::new(settings, dir.path().join("settings.json")).expect("state");
        let read = |path: &'static str| get_kept::<Vec<String>>(&state, path, 4096, Keep::Public);
        assert!(read("/servers").await.expect("live").stale.is_none());
        let kept = read("/servers").await.expect("the saved copy");
        assert_eq!(kept.value, ["core"]);
        assert!(kept.stale.expect("why").is_unreachable());
        let Err(error) = read("/other").await else { panic!("nothing is saved for it") };
        assert!(matches!(&error, AppError::Http(_)), "{error}");
        assert!(error.is_unreachable() && error.is_retryable(), "{error}");
        assert_eq!(error.friendly(), "The connection was cut off. Try again.");
    }

    #[test]
    fn a_full_drive_is_known() {
        let full = || std::io::Error::from(std::io::ErrorKind::StorageFull);
        assert!(AppError::Io(full()).is_drive_full());
        assert!(AppError::Fs { action: "cannot write", path: "a".into(), source: full() }.is_drive_full());
        assert!(!AppError::Io(std::io::ErrorKind::NotFound.into()).is_drive_full());
        assert!(!AppError::DiskSpace { needed: 2, available: 1 }.is_drive_full(), "nothing was written");
    }

    #[test]
    fn retryable_classification() {
        assert!(AppError::Api { status: 503, code: "X".into(), message: String::new() }.is_retryable());
        assert!(!AppError::Api { status: 404, code: "X".into(), message: String::new() }.is_retryable());
        assert!(AppError::Checksum { path: "a".into() }.is_retryable());
        assert!(!AppError::Cancelled.is_retryable());
        let source = std::io::ErrorKind::PermissionDenied.into();
        assert!(AppError::InUse { path: "a".into(), source }.is_retryable(), "a scan ends");
        assert!(!AppError::Removed { path: "a".into() }.is_retryable(), "it would be taken again");
    }
}
