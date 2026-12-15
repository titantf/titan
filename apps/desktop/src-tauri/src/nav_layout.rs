//! The sidebar's order and hidden pages, kept on the player's titan.tf account
//! so they follow them to another PC (issue #569):
//!
//! - `GET /api/me/nav-layout` → `{ web: NavLayout | null, launcher: NavLayout | null }`
//! - `PUT /api/me/nav-layout/launcher` with a `NavLayout` body
//! - `DELETE /api/me/nav-layout/launcher` (back to the default)
//!
//! A 404 means the server doesn't have these routes yet: every command then
//! answers `deployed: false` and the launcher keeps the layout on this PC
//! only, without an error. The layout is checked here (shape and sizes) and
//! again in the UI (`src/lib/nav-layout.ts`), which also merges it with the
//! pages this build has.

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::State;

use crate::account::require_session;
use crate::api;
use crate::error::{AppError, AppResult};
use crate::state::AppState;

const PATH: &str = "/me/nav-layout";
const LAUNCHER_PATH: &str = "/me/nav-layout/launcher";
const MAX_SECTIONS: usize = 16;
const MAX_ITEMS: usize = 64;
const MAX_ID_CHARS: usize = 64;
/// A layout is a few hundred bytes; anything much bigger is not one.
const MAX_BODY_BYTES: u64 = 64 * 1024;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct NavLayoutSection {
    pub id: String,
    pub order: Vec<String>,
    pub hidden: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NavLayout {
    pub version: u8,
    pub sections: Vec<NavLayoutSection>,
    pub updated_at: String,
}

/// What every command answers: whether the account routes exist, and the
/// launcher layout saved on the account (`None`: none saved, or not deployed).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NavLayoutSync {
    pub deployed: bool,
    pub launcher: Option<NavLayout>,
}

const NOT_DEPLOYED: NavLayoutSync = NavLayoutSync {
    deployed: false,
    launcher: None,
};

fn valid_id(id: &str) -> bool {
    !id.is_empty() && id.chars().count() <= MAX_ID_CHARS
}

/// Version 1, at most 16 sections of at most 64 ids each, ids 1–64 characters.
pub fn check_layout(layout: &NavLayout) -> AppResult<()> {
    let bad = |why: &str| Err(AppError::invalid(format!("sidebar layout: {why}")));
    if layout.version != 1 {
        return bad("unknown version");
    }
    if layout.updated_at.is_empty() || layout.updated_at.len() > 40 {
        return bad("bad updatedAt");
    }
    if layout.sections.len() > MAX_SECTIONS {
        return bad("too many sections");
    }
    for section in &layout.sections {
        if !valid_id(&section.id) {
            return bad("bad section id");
        }
        if section.order.len() > MAX_ITEMS || section.hidden.len() > MAX_ITEMS {
            return bad("too many items");
        }
        if !section.order.iter().chain(&section.hidden).all(|id| valid_id(id)) {
            return bad("bad item id");
        }
    }
    Ok(())
}

/// The account's launcher layout from a `GET` body; anything that isn't a
/// valid layout counts as none saved.
fn launcher_of(body: &Value) -> Option<NavLayout> {
    let layout: NavLayout = serde_json::from_value(body.get("launcher")?.clone()).ok()?;
    check_layout(&layout).ok().map(|()| layout)
}

fn is_not_deployed(error: &AppError) -> bool {
    matches!(error, AppError::Api { status: 404, .. })
}

/// `GET /api/me/nav-layout`: the layout saved on the account.
#[tauri::command]
pub async fn get_nav_layout(state: State<'_, AppState>) -> AppResult<NavLayoutSync> {
    require_session(&state).await?;
    match api::get_json_limited::<Value>(&state, PATH, MAX_BODY_BYTES).await {
        Ok(body) => Ok(NavLayoutSync {
            deployed: true,
            launcher: launcher_of(&body),
        }),
        Err(e) if is_not_deployed(&e) => Ok(NOT_DEPLOYED),
        Err(e) => Err(e),
    }
}

/// `PUT /api/me/nav-layout/launcher`: saves the layout on the account.
#[tauri::command]
pub async fn save_nav_layout(state: State<'_, AppState>, layout: NavLayout) -> AppResult<NavLayoutSync> {
    require_session(&state).await?;
    check_layout(&layout)?;
    let body = serde_json::to_value(&layout)?;
    let key = api::new_idempotency_key();
    match api::send(&state, reqwest::Method::PUT, LAUNCHER_PATH, Some(&body), &key).await {
        Ok(()) => Ok(NavLayoutSync {
            deployed: true,
            launcher: Some(layout),
        }),
        Err(e) if is_not_deployed(&e) => Ok(NOT_DEPLOYED),
        Err(e) => Err(e),
    }
}

/// `DELETE /api/me/nav-layout/launcher`: back to the default on the account.
#[tauri::command]
pub async fn reset_nav_layout(state: State<'_, AppState>) -> AppResult<NavLayoutSync> {
    require_session(&state).await?;
    let key = api::new_idempotency_key();
    match api::send(&state, reqwest::Method::DELETE, LAUNCHER_PATH, None, &key).await {
        Ok(()) => Ok(NavLayoutSync {
            deployed: true,
            launcher: None,
        }),
        Err(e) if is_not_deployed(&e) => Ok(NOT_DEPLOYED),
        Err(e) => Err(e),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn layout(order: &[&str]) -> NavLayout {
        NavLayout {
            version: 1,
            sections: vec![NavLayoutSection {
                id: "main".into(),
                order: order.iter().map(|s| (*s).to_owned()).collect(),
                hidden: vec!["chat".into()],
            }],
            updated_at: "2026-12-15T10:00:00.000Z".into(),
        }
    }

    #[test]
    fn reads_the_launcher_layout_from_the_get_body() {
        let body = json!({
            "web": null,
            "launcher": {
                "version": 1,
                "sections": [{ "id": "main", "order": ["servers", "content"], "hidden": ["chat"] }],
                "updatedAt": "2026-12-15T10:00:00.000Z"
            }
        });
        assert_eq!(launcher_of(&body), Some(layout(&["servers", "content"])));
        assert_eq!(launcher_of(&json!({ "web": null, "launcher": null })), None);
        assert_eq!(launcher_of(&json!({ "launcher": { "version": 2 } })), None);
        assert_eq!(launcher_of(&json!({})), None);
    }

    #[test]
    fn sends_camel_case() {
        let value = serde_json::to_value(layout(&["home"])).unwrap();
        assert_eq!(value["updatedAt"], "2026-12-15T10:00:00.000Z");
        assert_eq!(value["sections"][0]["hidden"][0], "chat");
    }

    #[test]
    fn checks_shape_and_sizes() {
        assert!(check_layout(&layout(&["home", "servers"])).is_ok());
        let mut wrong = layout(&["home"]);
        wrong.version = 2;
        assert!(check_layout(&wrong).is_err());
        assert!(check_layout(&layout(&[""])).is_err());
        let long = "x".repeat(65);
        assert!(check_layout(&layout(&[long.as_str()])).is_err());
        let many: Vec<String> = (0..65).map(|i| format!("p{i}")).collect();
        let refs: Vec<&str> = many.iter().map(String::as_str).collect();
        assert!(check_layout(&layout(&refs)).is_err());
        let mut sections = layout(&["home"]);
        sections.sections = vec![sections.sections[0].clone(); 17];
        assert!(check_layout(&sections).is_err());
    }

    #[test]
    fn only_a_404_means_not_deployed() {
        let api = |status| AppError::Api {
            status,
            code: format!("HTTP_{status}"),
            message: String::new(),
        };
        assert!(is_not_deployed(&api(404)));
        assert!(!is_not_deployed(&api(500)));
        assert!(!is_not_deployed(&AppError::NotSignedIn));
    }
}
