//! Shared application state (managed by Tauri).

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use tokio::sync::RwLock;
use tokio_util::sync::CancellationToken;

use crate::error::{AppError, AppResult};
use crate::favorite_sync::SyncSlot;
use crate::offline::Offline;
use crate::settings::Settings;
use crate::tf2::{self, Tf2Install};

/// Job key of backup + restore. It touches the whole custom folder, so it
/// excludes every content and custom-folder job (and vice versa).
pub const JOB_BACKUP: &str = "custom:backup";
/// Job key of switching HUDs: one switch at a time.
pub const JOB_SWAP: &str = "custom:huds";
/// Job key of installing a HUD from the builder.
pub const JOB_BUILT_HUD: &str = "custom:built-hud";
/// Job key of the upload speed test: one at a time.
pub const JOB_UPLOAD_TEST: &str = "upload-test";
const CONTENT_PREFIX: &str = "content:";
const CUSTOM_PREFIX: &str = "custom:";

/// A signed-in session, bound to the site origin that issued it. The cookie
/// is only ever sent to that origin.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub struct Session {
    pub origin: String,
    pub cookie: String,
}

/// The last sign-in started by `start_sign_in`.
#[derive(Debug, Clone)]
pub struct PendingSignIn {
    /// Random value echoed back in the deep link (binds it to this attempt).
    pub state: String,
    /// PKCE verifier; only its S256 hash leaves the app.
    pub verifier: String,
    /// Site origin the sign-in was started against.
    pub origin: String,
    /// The page opened in the browser.
    pub url: url::Url,
    /// When the browser was last opened for it.
    pub started: Instant,
    /// Used or cancelled: its link does nothing more. Kept to tell that link
    /// from one that comes too late.
    pub over: bool,
}

pub struct AppState {
    pub settings: RwLock<Settings>,
    pub settings_path: PathBuf,
    /// Backend API client (session cookie added per request in `api`).
    pub http: reqwest::Client,
    /// Content downloads: no cookies, refuses https → http redirects.
    pub download_http: reqwest::Client,
    /// Whether titan.tf can be reached, and what was saved for when it can't.
    pub offline: Offline,
    /// Cached session — the source of truth is the OS keyring; `None` =
    /// signed out or not loaded yet.
    pub session: RwLock<Option<Session>>,
    pub pending_sign_in: Mutex<Option<PendingSignIn>>,
    /// Why the last sign-in didn't work, until the page takes it.
    pub sign_in_error: Mutex<Option<String>>,
    /// Held while the favourites are synced with the account.
    pub favorites_sync: tokio::sync::Mutex<SyncSlot>,
    /// Held while the settings are synced with the account.
    pub settings_sync: tokio::sync::Mutex<SyncSlot>,
    /// True once the first settings sync of this run is done.
    pub settings_ready: tokio::sync::watch::Sender<bool>,
    /// mysthud's newest release, asked from GitHub at most once an hour.
    pub mod_release: crate::content::mods::release::Slot,
    jobs: Mutex<HashMap<String, CancellationToken>>,
}

/// True when two jobs must not run at the same time.
fn jobs_conflict(a: &str, b: &str) -> bool {
    let touches_fs = |k: &str| k.starts_with(CONTENT_PREFIX) || k.starts_with(CUSTOM_PREFIX);
    a == b || ((a == JOB_BACKUP || b == JOB_BACKUP) && touches_fs(a) && touches_fs(b))
}

/// Human-readable description of a job key for BUSY errors.
pub fn describe_job(key: &str) -> String {
    if key == JOB_BACKUP {
        "a backup or restore".to_owned()
    } else if key == JOB_SWAP {
        "switching HUDs".to_owned()
    } else if key == JOB_BUILT_HUD {
        "installing your HUD".to_owned()
    } else if key == JOB_UPLOAD_TEST {
        "the upload test".to_owned()
    } else if key == crate::custom::legacy::JOB_LEGACY {
        "the old Titan 2 DLC cleanup".to_owned()
    } else if let Some(pack) = key.strip_prefix(CONTENT_PREFIX) {
        if crate::content::mods::gamebanana::record::id_of(pack).is_some() {
            return "an operation on this GameBanana mod".to_owned();
        }
        if crate::content::mods::gamebanana::sounds::kind_of(pack).is_some() {
            return "a change to this sound".to_owned();
        }
        format!("an operation on the {pack} pack")
    } else if let Some(name) = key.strip_prefix("custom:entry:") {
        format!("a change to {name}")
    } else {
        key.to_owned()
    }
}

/// Redirects for content downloads: at most 5, never from https to http.
fn download_redirect_policy() -> reqwest::redirect::Policy {
    reqwest::redirect::Policy::custom(|attempt| {
        let downgrade = attempt.url().scheme() != "https" && attempt.previous().iter().any(|u| u.scheme() == "https");
        if attempt.previous().len() >= 5 {
            attempt.error("too many redirects")
        } else if downgrade {
            attempt.error("refusing to follow a redirect from https to http")
        } else {
            attempt.follow()
        }
    })
}

impl AppState {
    pub fn new(settings: Settings, settings_path: PathBuf) -> AppResult<Self> {
        let user_agent = concat!("TitanDesktop/", env!("CARGO_PKG_VERSION"));
        let http = reqwest::Client::builder()
            .user_agent(user_agent)
            .connect_timeout(Duration::from_secs(15))
            .read_timeout(Duration::from_secs(60))
            // Notices a connection that died with the network, so nothing
            // waits on it once the network is back.
            .http2_keep_alive_interval(Duration::from_secs(15))
            .http2_keep_alive_timeout(Duration::from_secs(10))
            // reqwest drops the Cookie header on cross-host redirects.
            .redirect(reqwest::redirect::Policy::limited(5))
            .build()?;
        let download_http = reqwest::Client::builder()
            .user_agent(user_agent)
            .connect_timeout(Duration::from_secs(15))
            .read_timeout(Duration::from_secs(60))
            .redirect(download_redirect_policy())
            // A connection per file. Over a shared HTTP/2 one, downloads on a
            // slow PC stalled for minutes with a core busy all along (#3472).
            .http1_only()
            // Files as they are: a range of a compressed one is no use for
            // going on with a download (#2480).
            .no_gzip()
            .build()?;
        Ok(Self {
            offline: Offline::new(&settings_path),
            settings: RwLock::new(settings),
            settings_path,
            http,
            download_http,
            session: RwLock::new(None),
            pending_sign_in: Mutex::new(None),
            sign_in_error: Mutex::new(None),
            favorites_sync: tokio::sync::Mutex::default(),
            settings_sync: tokio::sync::Mutex::default(),
            settings_ready: tokio::sync::watch::Sender::new(false),
            mod_release: tokio::sync::Mutex::default(),
            jobs: Mutex::new(HashMap::new()),
        })
    }

    pub async fn settings(&self) -> Settings {
        self.settings.read().await.clone()
    }

    /// Resolves the TF2 install (manual override or detection) off-thread.
    pub async fn tf2(&self) -> AppResult<Tf2Install> {
        let manual = self.settings.read().await.tf2_path.clone();
        tokio::task::spawn_blocking(move || tf2::resolve(manual.as_deref())).await?
    }

    /// Registers a cancellable job; fails if the same job, or one that
    /// conflicts with it (see [`JOB_BACKUP`]), is running.
    pub fn begin_job(&self, key: &str) -> AppResult<JobGuard<'_>> {
        let mut jobs = self.jobs.lock().map_err(|_| AppError::Busy(describe_job(key)))?;
        if let Some(running) = jobs.keys().find(|running| jobs_conflict(running, key)) {
            return Err(AppError::Busy(describe_job(running)));
        }
        let token = CancellationToken::new();
        jobs.insert(key.to_owned(), token.clone());
        Ok(JobGuard {
            state: self,
            key: key.to_owned(),
            token,
        })
    }

    pub fn cancel_job(&self, key: &str) -> bool {
        self.jobs
            .lock()
            .ok()
            .and_then(|jobs| jobs.get(key).cloned())
            .map(|token| token.cancel())
            .is_some()
    }

    /// Cancels every running job whose key starts with `prefix` (all content
    /// packs: `content:`). Returns how many were running.
    pub fn cancel_jobs_with_prefix(&self, prefix: &str) -> usize {
        let Ok(jobs) = self.jobs.lock() else {
            return 0;
        };
        jobs.iter()
            .filter(|(key, _)| key.starts_with(prefix))
            .map(|(_, token)| token.cancel())
            .count()
    }

    pub fn running_jobs(&self) -> Vec<String> {
        self.jobs
            .lock()
            .map(|jobs| jobs.keys().cloned().collect())
            .unwrap_or_default()
    }
}

/// Removes the job entry when dropped (success, error or panic).
pub struct JobGuard<'a> {
    state: &'a AppState,
    key: String,
    pub token: CancellationToken,
}

impl Drop for JobGuard<'_> {
    fn drop(&mut self) {
        if let Ok(mut jobs) = self.state.jobs.lock() {
            jobs.remove(&self.key);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn state() -> AppState {
        AppState::new(Settings::default(), PathBuf::from("settings.json")).expect("state")
    }

    #[test]
    fn jobs_exclude_duplicates_and_backup_conflicts() {
        let state = state();
        let core = state.begin_job("content:core").expect("core");
        assert!(matches!(state.begin_job("content:core"), Err(AppError::Busy(_))));
        let maps = state.begin_job("content:maps").expect("independent packs run together");
        let busy = state.begin_job(JOB_BACKUP).err().expect("restore waits for installs");
        assert!(busy.to_string().contains("pack"), "{busy}");
        drop((core, maps));
        let backup = state.begin_job(JOB_BACKUP).expect("backup");
        assert!(matches!(state.begin_job("content:core"), Err(AppError::Busy(_))));
        let entry = state.begin_job("custom:entry:hud").err().expect("entry ops wait for restore");
        assert_eq!(entry.to_string(), "a backup or restore is already in progress");
        drop(backup);
        assert!(state.begin_job("custom:entry:hud").is_ok());
    }

    #[test]
    fn cancel_unknown_job_is_a_noop() {
        let state = state();
        assert!(!state.cancel_job("content:core"));
        let guard = state.begin_job("content:core").expect("job");
        assert!(state.cancel_job("content:core"));
        assert!(guard.token.is_cancelled());
    }

    #[test]
    fn cancel_by_prefix_stops_every_pack_and_nothing_else() {
        let state = state();
        assert_eq!(state.cancel_jobs_with_prefix("content:"), 0);
        let core = state.begin_job("content:core").expect("core");
        let maps = state.begin_job("content:maps-cp").expect("maps");
        let entry = state.begin_job("custom:entry:hud").expect("entry");
        assert_eq!(state.cancel_jobs_with_prefix("content:"), 2);
        assert!(core.token.is_cancelled());
        assert!(maps.token.is_cancelled());
        assert!(!entry.token.is_cancelled());
    }
}
