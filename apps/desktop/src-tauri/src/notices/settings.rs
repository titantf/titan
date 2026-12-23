//! The account's switches for notifications in the launcher (#1532):
//!
//! - `GET /api/core/settings/notifications`
//! - `PATCH /api/core/settings/notifications` with the changed fields
//!
//! They live on titan.tf and nowhere else: the server goes by them too (a
//! browser on the same PC stays quiet while the launcher shows them). A 404 or
//! an answer without these fields is a server that can't do this yet: the
//! settings page then has no switch for it.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use tauri::State;

use super::{toast, Notices, ENABLED};
use crate::account::require_session;
use crate::api;
use crate::error::{AppError, AppResult};
use crate::state::AppState;

const PATH: &str = "/core/settings/notifications";
const MAX_BODY_BYTES: u64 = 256 * 1024;

/// What the settings page shows.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NoticeSettings {
    /// This PC and titan.tf can both do it.
    pub available: bool,
    /// Windows was told not to show the launcher's notifications.
    pub blocked: bool,
    pub launcher: bool,
    pub quiet_in_game: bool,
    /// Repeat what somebody wrote, not only who.
    pub show_private_text: bool,
    /// One switch per category, the same for every place.
    pub categories: BTreeMap<String, bool>,
}

const UNAVAILABLE: NoticeSettings = NoticeSettings {
    available: false,
    blocked: false,
    launcher: false,
    quiet_in_game: false,
    show_private_text: false,
    categories: BTreeMap::new(),
};

/// The switches to change; the others stay as they are.
#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NoticePatch {
    #[serde(default)]
    pub launcher: Option<bool>,
    #[serde(default)]
    pub quiet_in_game: Option<bool>,
    #[serde(default)]
    pub show_private_text: Option<bool>,
    #[serde(default)]
    pub categories: BTreeMap<String, bool>,
}

impl NoticePatch {
    fn body(&self) -> AppResult<Value> {
        let fields = [
            ("launcher", self.launcher),
            ("launcherQuietInGame", self.quiet_in_game),
            ("showPrivateText", self.show_private_text),
        ];
        let mut body: Map<String, Value> =
            fields.into_iter().filter_map(|(name, on)| Some((name.to_owned(), Value::Bool(on?)))).collect();
        if !self.categories.is_empty() {
            body.insert("categories".to_owned(), json!(self.categories));
        }
        if body.is_empty() {
            return Err(AppError::invalid("no notification setting to change"));
        }
        Ok(Value::Object(body))
    }
}

/// The part of the server's answer the launcher uses.
#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Fields {
    #[serde(default)]
    launcher: Option<bool>,
    #[serde(default)]
    launcher_quiet_in_game: Option<bool>,
    #[serde(default)]
    show_private_text: bool,
    #[serde(default)]
    categories: BTreeMap<String, bool>,
}

fn settings_of(answer: AppResult<Fields>, blocked: bool) -> AppResult<NoticeSettings> {
    match answer {
        Ok(Fields {
            launcher: Some(launcher),
            launcher_quiet_in_game: Some(quiet_in_game),
            show_private_text,
            categories,
        }) => Ok(NoticeSettings {
            available: true,
            blocked,
            launcher,
            quiet_in_game,
            show_private_text,
            categories,
        }),
        Ok(_) | Err(AppError::Api { status: 404, .. }) => Ok(UNAVAILABLE),
        Err(e) => Err(e),
    }
}

async fn blocked() -> bool {
    super::blocking(toast::allowed).await == Some(false)
}

#[tauri::command]
pub async fn get_notice_settings(state: State<'_, AppState>) -> AppResult<NoticeSettings> {
    if !ENABLED {
        return Ok(UNAVAILABLE);
    }
    require_session(&state).await?;
    let answer = api::get_json_limited(&state, PATH, MAX_BODY_BYTES).await;
    settings_of(answer, blocked().await)
}

#[tauri::command]
pub async fn save_notice_settings(
    state: State<'_, AppState>,
    notices: State<'_, Notices>,
    patch: NoticePatch,
) -> AppResult<NoticeSettings> {
    if !ENABLED {
        return Ok(UNAVAILABLE);
    }
    require_session(&state).await?;
    let body = patch.body()?;
    let key = api::new_idempotency_key();
    let answer = api::send_json(&state, reqwest::Method::PATCH, PATH, Some(&body), &key).await;
    // What is up may no longer be wanted.
    notices.dirty.notify_one();
    settings_of(answer, blocked().await)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn answer(value: Value) -> AppResult<Fields> {
        Ok(serde_json::from_value(value)?)
    }

    #[test]
    fn reads_the_switches() {
        let body = json!({
            "push": true,
            "launcher": true,
            "launcherQuietInGame": false,
            "showPrivateText": true,
            "categories": { "store": true, "activity": false },
        });
        let expected = NoticeSettings {
            available: true,
            blocked: true,
            launcher: true,
            quiet_in_game: false,
            show_private_text: true,
            categories: BTreeMap::from([("activity".to_owned(), false), ("store".to_owned(), true)]),
        };
        assert_eq!(settings_of(answer(body), true).expect("settings"), expected);
        assert_eq!(
            serde_json::to_value(expected).expect("json"),
            json!({
                "available": true,
                "blocked": true,
                "launcher": true,
                "quietInGame": false,
                "showPrivateText": true,
                "categories": { "activity": false, "store": true },
            })
        );
    }

    #[test]
    fn an_older_server_has_no_switches() {
        assert_eq!(settings_of(answer(json!({ "push": true })), false).expect("settings"), UNAVAILABLE);
        let error = |status| {
            Err(AppError::Api {
                status,
                code: format!("HTTP_{status}"),
                message: String::new(),
            })
        };
        assert_eq!(settings_of(error(404), false).expect("settings"), UNAVAILABLE);
        assert!(settings_of(error(500), false).is_err());
    }

    #[test]
    fn sends_only_what_changed() {
        let patch: NoticePatch = serde_json::from_value(json!({ "quietInGame": false })).expect("patch");
        assert_eq!(patch.body().expect("body"), json!({ "launcherQuietInGame": false }));
        let patch: NoticePatch = serde_json::from_value(json!({ "launcher": true })).expect("patch");
        assert_eq!(patch.body().expect("body"), json!({ "launcher": true }));
        let patch: NoticePatch =
            serde_json::from_value(json!({ "showPrivateText": true, "categories": { "forum": false } })).expect("patch");
        assert_eq!(patch.body().expect("body"), json!({ "showPrivateText": true, "categories": { "forum": false } }));
        assert!(NoticePatch::default().body().is_err());
    }
}
