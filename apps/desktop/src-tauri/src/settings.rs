//! Persistent user settings (`<app config dir>/settings.json`).

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tokio::io::AsyncWriteExt;

use crate::account_settings::{validate_appearance, SettingKey};
use crate::error::{AppError, AppResult};
use crate::favorite_sync::FavoriteChange;

pub const DEFAULT_SITE_URL: &str = "https://titan.tf";
pub const MAX_LAUNCH_OPTIONS: usize = 512;
pub const MAX_CONCURRENCY: u8 = 16;
/// Closing to the tray is opt-in on Linux: many desktops (stock GNOME) show
/// no tray icon, and Tauri emits no tray click there, so a hidden window
/// would leave no visible way back or out (Settings also has a Quit button).
pub const DEFAULT_CLOSE_TO_TRAY: bool = !cfg!(target_os = "linux");

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FavoriteServer {
    /// What `steam://connect/` dials (see `launcher::connect_target`).
    pub address: String,
    pub name: String,
    /// The API's `serverId`; empty in files written before it was saved.
    #[serde(default)]
    pub server_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    /// Manual TF2 install override (game root, e.g. `.../common/Team Fortress 2`).
    pub tf2_path: Option<PathBuf>,
    pub launch_options: String,
    /// Parallel content downloads (1..=16).
    pub concurrency: u8,
    pub auto_update_content: bool,
    pub close_to_tray: bool,
    /// Portable launcher (#961): opens `titan-desktop://` links. Off by
    /// default, so it leaves nothing in the registry; an installed launcher
    /// always opens them.
    pub link_handler: bool,
    /// Portable launcher (#1532): shows Windows notifications. Off by default
    /// for the same reason: Windows needs a key in the registry for them. An
    /// installed launcher goes by the account's own switch alone.
    pub windows_notifications: bool,
    /// Website / API origin. The API lives at `${site_url}/api`.
    pub site_url: String,
    pub favorites: Vec<FavoriteServer>,
    /// The account (`user.id`) whose favourites these are; none: only this PC's.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub favorites_account: Option<String>,
    /// Favourites changed here that the account has not saved yet.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub favorites_pending: Vec<FavoriteChange>,
    /// The theme, as the account names it; none until one is picked.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub appearance: Option<String>,
    /// The account (`user.id`) whose settings these are (`account_settings`).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub settings_account: Option<String>,
    /// Settings changed here that the account has not saved yet.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub settings_pending: Vec<SettingKey>,
    /// Settings with a value of their own on this PC, never synced.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub this_pc_only: Vec<SettingKey>,
    /// Content packs the player uninstalled (see `content::moved`).
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub uninstalled_packs: Vec<String>,
    /// Installed Pictures packs and their folders (see `content::pictures`).
    #[serde(skip_serializing_if = "BTreeMap::is_empty")]
    pub picture_packs: BTreeMap<String, PathBuf>,
    /// The `serverId` Idle mode last started on, or "auto" (`idle.rs`); this PC only.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub idle_server: Option<String>,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            tf2_path: None,
            launch_options: String::new(),
            concurrency: 4,
            auto_update_content: true,
            close_to_tray: DEFAULT_CLOSE_TO_TRAY,
            link_handler: false,
            windows_notifications: false,
            site_url: default_site_url(),
            favorites: Vec::new(),
            favorites_account: None,
            favorites_pending: Vec::new(),
            appearance: None,
            settings_account: None,
            settings_pending: Vec::new(),
            this_pc_only: Vec::new(),
            uninstalled_packs: Vec::new(),
            picture_packs: BTreeMap::new(),
            idle_server: None,
        }
    }
}

/// Site origin baked in at build time (`TITAN_SITE_URL`). CI exports unset
/// repository variables as empty strings, so empty or invalid values fall
/// back to [`DEFAULT_SITE_URL`].
pub fn default_site_url() -> String {
    site_url_or_default(option_env!("TITAN_SITE_URL"))
}

/// Addresses the site had before; they answer every page with a redirect to
/// titan.tf, which the launcher's pages would treat as another site (#677).
const MOVED_SITES: [&str; 1] = ["https://hype.titan.tf"];

/// Where a moved site lives now, when `origin` is one of its old addresses.
pub fn moved_site(origin: &str) -> Option<&'static str> {
    MOVED_SITES.contains(&origin).then_some(DEFAULT_SITE_URL)
}

fn site_url_or_default(raw: Option<&str>) -> String {
    raw.filter(|v| !v.trim().is_empty())
        .and_then(|v| validate_site_url(v).ok())
        .unwrap_or_else(|| DEFAULT_SITE_URL.to_owned())
}

/// Partial update sent by the UI (`update_settings`). `tf2Path: null` clears
/// the override; an absent field leaves it unchanged. The site URL is not
/// part of it: the session cookie is bound to that origin, so it can only be
/// changed in `settings.json` (or at build time), never over IPC.
#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingsPatch {
    #[serde(default, with = "double_option")]
    pub tf2_path: Option<Option<PathBuf>>,
    pub launch_options: Option<String>,
    pub concurrency: Option<u8>,
    pub auto_update_content: Option<bool>,
    pub close_to_tray: Option<bool>,
    pub link_handler: Option<bool>,
    pub windows_notifications: Option<bool>,
    pub appearance: Option<String>,
    /// The theme the UI kept itself before it was a setting: used only while
    /// there is none yet.
    pub local_appearance: Option<String>,
    pub this_pc_only: Option<Vec<SettingKey>>,
}

mod double_option {
    use serde::{Deserialize, Deserializer};

    pub fn deserialize<'de, T, D>(deserializer: D) -> Result<Option<Option<T>>, D::Error>
    where
        T: Deserialize<'de>,
        D: Deserializer<'de>,
    {
        Option::<T>::deserialize(deserializer).map(Some)
    }
}

fn has_open_quote(options: &str) -> bool {
    options.matches('"').count() % 2 == 1
}

/// Options saved before an open quote was refused, with it closed: what the
/// launcher adds behind them is not part of the quote.
pub fn close_quote(mut options: String) -> String {
    if has_open_quote(&options) {
        options.push('"');
    }
    options
}

/// Launch options are passed to Steam inside a URL; keep them printable.
pub fn validate_launch_options(options: &str) -> AppResult<()> {
    if options.len() > MAX_LAUNCH_OPTIONS {
        return Err(AppError::invalid("Those launch options are too long."));
    }
    if options.chars().any(|c| c.is_control()) {
        return Err(AppError::invalid("Those launch options have a character TF2 can't read."));
    }
    if has_open_quote(options) {
        return Err(AppError::invalid("Those launch options have a quote (\") that isn't closed."));
    }
    Ok(())
}

pub fn validate_site_url(raw: &str) -> AppResult<String> {
    let url = url::Url::parse(raw.trim()).map_err(|e| AppError::invalid(format!("site URL: {e}")))?;
    let local = matches!(url.host_str(), Some("localhost" | "127.0.0.1"));
    if url.scheme() != "https" && !(url.scheme() == "http" && local) {
        return Err(AppError::invalid("site URL must use https"));
    }
    Ok(url.origin().ascii_serialization())
}

/// Reads a file, for up to five seconds again while another program holds it:
/// a start on the defaults would write over it with the next change.
async fn read_patiently(path: &Path) -> std::io::Result<Vec<u8>> {
    let mut left = 25;
    loop {
        match tokio::fs::read(path).await {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound && left > 0 => {
                left -= 1;
                tokio::time::sleep(Duration::from_millis(200)).await;
            }
            read => return read,
        }
    }
}

impl Settings {
    pub fn apply(&mut self, patch: SettingsPatch) -> AppResult<()> {
        if let Some(path) = patch.tf2_path {
            self.tf2_path = path;
        }
        if let Some(options) = patch.launch_options {
            validate_launch_options(&options)?;
            self.launch_options = options.trim().to_owned();
        }
        if let Some(concurrency) = patch.concurrency {
            self.concurrency = concurrency.clamp(1, MAX_CONCURRENCY);
        }
        if let Some(v) = patch.auto_update_content {
            self.auto_update_content = v;
        }
        if let Some(v) = patch.close_to_tray {
            self.close_to_tray = v;
        }
        if let Some(v) = patch.link_handler {
            self.link_handler = v;
        }
        if let Some(v) = patch.windows_notifications {
            self.windows_notifications = v;
        }
        if let Some(theme) = patch.appearance.or(patch.local_appearance.filter(|_| self.appearance.is_none())) {
            validate_appearance(&theme)?;
            self.appearance = Some(theme);
        }
        if let Some(keys) = patch.this_pc_only {
            self.this_pc_only.clear();
            for key in keys {
                if key.can_stay_here() && !self.this_pc_only.contains(&key) {
                    self.this_pc_only.push(key);
                }
            }
        }
        Ok(())
    }

    pub fn api_url(&self, path: &str) -> String {
        format!("{}/api{}", self.site_origin(), path)
    }

    /// Normalised origin of `site_url` (what sessions are bound to).
    pub fn site_origin(&self) -> String {
        validate_site_url(&self.site_url).unwrap_or_else(|_| default_site_url())
    }

    /// Reads settings; a missing or corrupt file yields defaults (logged). A
    /// corrupt one is kept as `settings.json.bad`: the next save would replace
    /// it (#3896).
    pub async fn load(path: &Path) -> Self {
        match read_patiently(path).await {
            Ok(bytes) => match serde_json::from_slice::<Settings>(&bytes) {
                Ok(mut settings) => {
                    settings.concurrency = settings.concurrency.clamp(1, MAX_CONCURRENCY);
                    settings.site_url = validate_site_url(&settings.site_url).unwrap_or_else(|_| default_site_url());
                    if let Some(now) = moved_site(&settings.site_url) {
                        log::info!("site moved from {} to {now}", settings.site_url);
                        settings.site_url = now.to_owned();
                        if let Err(e) = settings.save(path).await {
                            log::warn!("cannot save the new site address: {e}");
                        }
                    }
                    settings
                }
                Err(e) => {
                    log::warn!("settings file is corrupt ({e}); using defaults");
                    if let Err(e) = tokio::fs::rename(path, path.with_extension("json.bad")).await {
                        log::warn!("cannot keep the corrupt settings file: {e}");
                    }
                    Self::default()
                }
            },
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Self::default(),
            Err(e) => {
                log::warn!("cannot read settings ({e}); using defaults");
                Self::default()
            }
        }
    }

    /// Atomic write: temp file + rename. The content is on the drive before the
    /// rename: a PC that goes out then must not come back with an empty file.
    pub async fn save(&self, path: &Path) -> AppResult<()> {
        if let Some(dir) = path.parent() {
            tokio::fs::create_dir_all(dir).await?;
        }
        let tmp = path.with_extension("json.tmp");
        let mut file = tokio::fs::File::create(&tmp).await?;
        file.write_all(&serde_json::to_vec_pretty(self)?).await?;
        // Only this reports a write that failed, such as on a full drive.
        file.flush().await?;
        file.sync_all().await?;
        // Closed here, not later in the background: Windows renames no open file.
        drop(file.into_std().await);
        tokio::fs::rename(&tmp, path).await?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn patch_semantics() {
        let mut s = Settings {
            tf2_path: Some("/games/tf2".into()),
            ..Settings::default()
        };
        let patch: SettingsPatch = serde_json::from_str(r#"{"concurrency": 99}"#).expect("json");
        s.apply(patch).expect("apply");
        assert_eq!(s.concurrency, MAX_CONCURRENCY);
        assert!(s.tf2_path.is_some(), "absent field keeps the override");

        let patch: SettingsPatch = serde_json::from_str(r#"{"tf2Path": null}"#).expect("json");
        s.apply(patch).expect("apply");
        assert!(s.tf2_path.is_none(), "null clears the override");
    }

    #[test]
    fn close_to_tray_is_opt_in_on_linux() {
        let s: Settings = serde_json::from_str("{}").expect("json");
        assert_eq!(s.close_to_tray, !cfg!(target_os = "linux"));
        assert_eq!(Settings::default().close_to_tray, DEFAULT_CLOSE_TO_TRAY);
        // An explicit choice in settings.json is kept on every platform.
        let s: Settings = serde_json::from_str(r#"{"closeToTray": true}"#).expect("json");
        assert!(s.close_to_tray);
    }

    #[test]
    fn the_link_handler_is_off_until_turned_on() {
        let mut s: Settings = serde_json::from_str("{}").expect("json");
        assert!(!s.link_handler);
        let patch: SettingsPatch = serde_json::from_str(r#"{"linkHandler": true}"#).expect("json");
        s.apply(patch).expect("apply");
        assert!(s.link_handler);
        let patch: SettingsPatch = serde_json::from_str(r#"{"concurrency": 2}"#).expect("json");
        s.apply(patch).expect("apply");
        assert!(s.link_handler, "absent field keeps it");
    }

    #[test]
    fn windows_notifications_of_a_portable_launcher_are_off_until_turned_on() {
        let mut s: Settings = serde_json::from_str("{}").expect("json");
        assert!(!s.windows_notifications);
        let patch: SettingsPatch = serde_json::from_str(r#"{"windowsNotifications": true}"#).expect("json");
        s.apply(patch).expect("apply");
        assert!(s.windows_notifications);
        let patch: SettingsPatch = serde_json::from_str(r#"{"linkHandler": true}"#).expect("json");
        s.apply(patch).expect("apply");
        assert!(s.windows_notifications, "absent field keeps it");
    }

    #[test]
    fn closes_a_quote_saved_open() {
        for whole in ["", "-novid", "+name \"a b\" -high"] {
            assert_eq!(close_quote(whole.into()), whole);
        }
        assert_eq!(close_quote("-novid +name \"a b".into()), "-novid +name \"a b\"");
    }

    #[test]
    fn validates_launch_options_and_site() {
        assert!(validate_launch_options("-novid -high +exec autoexec").is_ok());
        assert!(validate_launch_options("a\nb").is_err());
        assert!(validate_launch_options("+name \"My name\" -novid").is_ok());
        let open = validate_launch_options("-novid +name \"My name").expect_err("open quote");
        assert!(open.friendly().contains("isn't closed"));
        assert!(validate_launch_options(&"x".repeat(600)).is_err());
        assert_eq!(validate_site_url("https://titan.tf/foo").expect("ok"), "https://titan.tf");
        assert!(validate_site_url("http://titan.tf").is_err());
        assert!(validate_site_url("http://localhost:3001").is_ok());
    }

    #[test]
    fn empty_build_time_site_url_falls_back() {
        assert_eq!(DEFAULT_SITE_URL, "https://titan.tf");
        assert_eq!(site_url_or_default(Some("")), DEFAULT_SITE_URL);
        assert_eq!(site_url_or_default(Some("  ")), DEFAULT_SITE_URL);
        assert_eq!(site_url_or_default(Some("ftp://x")), DEFAULT_SITE_URL);
        assert_eq!(site_url_or_default(None), DEFAULT_SITE_URL);
        assert_eq!(site_url_or_default(Some("https://beta.titan.tf/")), "https://beta.titan.tf");
        let defaults = Settings::default();
        assert!(validate_site_url(&defaults.site_url).is_ok());
        assert!(defaults.api_url("/content/packs").starts_with("http"));
    }

    #[test]
    fn site_url_is_not_patchable() {
        let mut s = Settings::default();
        let patch: SettingsPatch = serde_json::from_str(r#"{"siteUrl": "https://evil.example"}"#).expect("json");
        s.apply(patch).expect("apply");
        assert_eq!(s.site_url, Settings::default().site_url);
    }

    #[tokio::test]
    async fn invalid_site_url_on_disk_falls_back() {
        let dir = tempfile::tempdir().expect("tempdir");
        let path = dir.path().join("settings.json");
        tokio::fs::write(&path, br#"{"siteUrl": ""}"#).await.expect("write");
        assert_eq!(Settings::load(&path).await.site_url, default_site_url());
        tokio::fs::write(&path, br#"{"siteUrl": "http://localhost:3001/"}"#).await.expect("write");
        assert_eq!(Settings::load(&path).await.site_url, "http://localhost:3001");
    }

    #[tokio::test]
    async fn the_old_site_address_moves_to_titan_tf_and_is_saved() {
        let dir = tempfile::tempdir().expect("tempdir");
        let path = dir.path().join("settings.json");
        tokio::fs::write(&path, br#"{"siteUrl": "https://hype.titan.tf", "launchOptions": "-novid"}"#)
            .await
            .expect("write");
        let s = Settings::load(&path).await;
        assert_eq!(s.site_url, "https://titan.tf");
        assert_eq!(s.launch_options, "-novid", "the rest stays");
        let saved: serde_json::Value = serde_json::from_slice(&tokio::fs::read(&path).await.expect("read")).expect("json");
        assert_eq!(saved["siteUrl"], "https://titan.tf");
        assert_eq!(moved_site("https://titan.tf"), None);
        assert_eq!(moved_site("https://beta.titan.tf"), None);
    }

    #[tokio::test]
    async fn roundtrip_and_corrupt_file() {
        let dir = tempfile::tempdir().expect("tempdir");
        let path = dir.path().join("settings.json");
        assert_eq!(Settings::load(&path).await, Settings::default());
        let s = Settings {
            launch_options: "-novid".into(),
            ..Settings::default()
        };
        s.save(&path).await.expect("save");
        assert_eq!(Settings::load(&path).await, s);
        tokio::fs::write(&path, b"{nope").await.expect("write");
        assert_eq!(Settings::load(&path).await, Settings::default());
        let kept = dir.path().join("settings.json.bad");
        assert_eq!(tokio::fs::read(&kept).await.expect("kept"), b"{nope");
        assert!(!path.exists());
    }

    #[cfg(windows)]
    #[tokio::test]
    async fn a_file_another_program_holds_is_waited_for() {
        use std::os::windows::fs::OpenOptionsExt;

        let dir = tempfile::tempdir().expect("tempdir");
        let path = dir.path().join("settings.json");
        let s = Settings {
            launch_options: "-novid".into(),
            ..Settings::default()
        };
        s.save(&path).await.expect("save");
        let held = std::fs::OpenOptions::new().read(true).share_mode(0).open(&path).expect("open");
        let (loaded, ()) = tokio::join!(Settings::load(&path), async {
            tokio::time::sleep(Duration::from_millis(1500)).await;
            drop(held);
        });
        assert_eq!(loaded, s);
    }
}
