//! Settings, game detection and app-level commands.

use std::path::PathBuf;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, Runtime, State};
use tauri_plugin_opener::OpenerExt;

use crate::account_settings;
use crate::api;
use crate::error::{AppError, AppResult};
use crate::settings::{Settings, SettingsPatch};
use crate::state::AppState;
use crate::steam::bottles::Places;
use crate::steam::{self, Library};
use crate::tf2::{self, Tf2Install};

#[tauri::command]
pub async fn get_settings(state: State<'_, AppState>) -> AppResult<Settings> {
    Ok(state.settings().await)
}

#[tauri::command]
pub async fn update_settings(app: AppHandle, state: State<'_, AppState>, patch: SettingsPatch) -> AppResult<Settings> {
    if let Some(Some(path)) = &patch.tf2_path {
        let path = path.clone();
        tokio::task::spawn_blocking(move || tf2::validate(&path, "manual")).await??;
    }
    let mut settings = state.settings.write().await;
    let mut next = settings.clone();
    next.apply(patch)?;
    account_settings::note_changes(&settings, &mut next);
    next.save(&state.settings_path).await?;
    if account_settings::needs_sync(&settings, &next) {
        account_settings::spawn(&app, true);
    }
    if next.link_handler != settings.link_handler {
        crate::portable::sync_link(&app, next.link_handler);
    }
    if next.windows_notifications != settings.windows_notifications {
        crate::notices::wake(&app);
    }
    *settings = next.clone();
    Ok(next)
}

/// A TF2 the player can choose.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Candidate {
    pub path: PathBuf,
    /// The Wine bottle it is in, in words (macOS).
    pub bottle: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GameStatus {
    pub steam_roots: Vec<PathBuf>,
    pub libraries: Vec<Library>,
    pub candidates: Vec<Candidate>,
    pub install: Option<Tf2Install>,
    /// The Wine bottle the active install is in, in words (macOS).
    pub bottle: Option<String>,
    /// Where the folder picker opens: the bottles folder (macOS).
    pub pick_from: Option<PathBuf>,
    /// Why the configured/detected path is unusable.
    pub error: Option<String>,
    pub platform: &'static str,
}

/// Scans Steam libraries and resolves the active TF2 install.
#[tauri::command]
pub async fn detect_game(state: State<'_, AppState>) -> AppResult<GameStatus> {
    let manual = state.settings.read().await.tf2_path.clone();
    tokio::task::spawn_blocking(move || {
        let scan = steam::scan();
        let resolved = tf2::resolve_in(&scan, manual.as_deref());
        let places = if cfg!(target_os = "macos") { Places::system() } else { None };
        GameStatus {
            error: resolved.as_ref().err().map(AppError::friendly),
            bottle: resolved.as_ref().ok().and_then(|i| tf2::bottle_of(i, &scan)).map(|b| b.label()),
            pick_from: places.and_then(|p| p.bottles_dir()),
            install: resolved.ok(),
            steam_roots: scan.steam_roots,
            libraries: scan.libraries,
            candidates: scan
                .tf2_candidates
                .into_iter()
                .map(|f| Candidate { path: f.path, bottle: f.bottle.map(|b| b.label()) })
                .collect(),
            platform: std::env::consts::OS,
        }
    })
    .await
    .map_err(AppError::from)
}

/// Validates a folder without saving it.
#[tauri::command]
pub async fn validate_tf2_path(path: PathBuf) -> AppResult<Tf2Install> {
    tokio::task::spawn_blocking(move || tf2::validate(&path, "manual")).await?
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    pub version: String,
    pub platform: &'static str,
    pub arch: &'static str,
    pub log_dir: Option<PathBuf>,
    pub updater_configured: bool,
    /// Runs from its own folder with a `portable` file next to it (#961).
    pub portable: bool,
}

#[tauri::command]
pub fn app_info(app: AppHandle) -> AppInfo {
    AppInfo {
        version: app.package_info().version.to_string(),
        platform: std::env::consts::OS,
        arch: std::env::consts::ARCH,
        log_dir: crate::portable::log_dir(&app).ok(),
        updater_configured: crate::updater::pubkey().is_some(),
        portable: crate::portable::is_portable(),
    }
}

/// Quits the app (the tray's Quit, reachable from the window: on desktops
/// without a tray host the hidden window would otherwise be the only way out).
#[tauri::command]
pub fn quit_app(app: AppHandle) {
    app.exit(0);
}

#[tauri::command]
pub async fn open_logs_dir(app: AppHandle) -> AppResult<()> {
    let dir = crate::portable::log_dir(&app)?;
    tokio::fs::create_dir_all(&dir).await?;
    app.opener()
        .open_path(dir.to_string_lossy(), None::<&str>)
        .map_err(|e| AppError::open("the folder", e))
}

/// A crash caught by the UI's root error boundary (`report_client_error`).
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClientErrorReport {
    pub message: String,
    pub name: Option<String>,
    pub request_id: Option<String>,
    pub route: Option<String>,
    pub stack: Option<String>,
}

/// At most `max` characters (the API trims to the same bounds).
fn clip(value: &str, max: usize) -> String {
    value.chars().take(max).collect()
}

/// The `POST /api/core/client-errors` body for a report of this build.
pub fn client_error_body(report: &ClientErrorReport, version: &str) -> serde_json::Value {
    let message = if report.message.trim().is_empty() { "Error" } else { report.message.as_str() };
    let mut body = serde_json::json!({
        "app": "desktop",
        "message": clip(message, 500),
        "version": clip(version, 32),
    });
    let optional = [
        ("name", &report.name, 64),
        ("requestId", &report.request_id, 64),
        ("route", &report.route, 200),
        ("stack", &report.stack, 4000),
    ];
    for (key, value, max) in optional {
        if let Some(value) = value.as_deref().filter(|v| !v.trim().is_empty()) {
            let value = if key == "route" { value.split('?').next().unwrap_or_default() } else { value };
            body[key] = serde_json::Value::String(clip(value, max));
        }
    }
    body
}

/// Reports a UI crash to the API (best effort: failures are only logged).
#[tauri::command]
pub async fn report_client_error(app: AppHandle, state: State<'_, AppState>, report: ClientErrorReport) -> AppResult<()> {
    let body = client_error_body(&report, &app.package_info().version.to_string());
    if let Err(e) = api::post_json(&state, "/core/client-errors", &body).await {
        log::warn!("client error report failed: {e}");
    }
    Ok(())
}

/// Sends a report of the launcher's own in the background. Best effort: it
/// never blocks or fails what it is about, and a failed send is only logged.
pub fn send_client_error<R: Runtime>(app: &AppHandle<R>, report: &ClientErrorReport) {
    let body = client_error_body(report, &app.package_info().version.to_string());
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let Some(state) = app.try_state::<AppState>() else {
            return;
        };
        if let Err(e) = api::post_json(&state, "/core/client-errors", &body).await {
            log::warn!("client error report failed: {e}");
        }
    });
}

#[cfg(test)]
mod tests {
    use super::{client_error_body, ClientErrorReport};

    #[test]
    fn client_error_body_is_bounded_and_drops_the_query() {
        let report = ClientErrorReport {
            message: "x".repeat(600),
            name: Some("TypeError".into()),
            request_id: None,
            route: Some("/servers?tab=favorites".into()),
            stack: Some(String::new()),
        };
        let body = client_error_body(&report, "0.1.0");
        assert_eq!(body["app"], "desktop");
        assert_eq!(body["message"].as_str().map(str::len), Some(500));
        assert_eq!(body["route"], "/servers");
        assert_eq!(body["version"], "0.1.0");
        assert!(body.get("requestId").is_none());
        assert!(body.get("stack").is_none());
    }
}
