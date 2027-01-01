//! The HUDs page: which HUDs this PC has, switching to another one in one
//! step, parking one, and saving one as a zip. TF2 uses one HUD at a time, so
//! the one in use is parked in `tf/custom_disabled` ([`swap`](super::swap)).
//! Nothing is deleted here, and no HUD in use moves or goes while TF2 runs.

use std::path::{Path, PathBuf};

use serde::Serialize;
use tauri::State;

use super::built_hud::design::{is_note, made_name};
use super::swap::{self, Incoming, Swap};
use super::{archive, dirs_for, entry_files, entry_job_key, rel_lower, scan_dir};
use crate::content::manifest::{pack_dir_name, PACK_PREFIX, STATE_FILE};
use crate::content::mods;
use crate::content::mods::gamebanana::record::Source;
use crate::error::{AppError, AppResult};
use crate::state::AppState;
use crate::steam::running::{self, Running};
use crate::tf2::Tf2Install;

/// A HUD that changes the whole screen, not one panel such as the upgrade
/// station. `paths` are lowercase.
pub fn is_full_hud(paths: &[String]) -> bool {
    paths
        .iter()
        .any(|p| p == "resource/clientscheme.res" || p == "scripts/hudlayout.res")
}

/// A content pack of the Titan servers, which is never a HUD of the player's.
pub fn is_server_pack(name: &str, paths: &[String]) -> bool {
    name.to_ascii_lowercase()
        .strip_prefix(PACK_PREFIX)
        .is_some_and(|key| mods::find(key).is_none())
        && paths.iter().any(|p| p == STATE_FILE)
}

/// The download a HUD came from.
fn pack_of(name: &str) -> Option<&'static str> {
    let lower = name.to_ascii_lowercase();
    mods::find(lower.strip_prefix(PACK_PREFIX)?).map(|m| m.key)
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Hud {
    /// Its name in `tf/custom` or `tf/custom_disabled`.
    pub name: String,
    pub enabled: bool,
    /// Its key in Downloads, when it was installed from there.
    pub pack: Option<&'static str>,
    pub size: u64,
    pub file_count: u64,
    /// Where a GameBanana one comes from.
    pub source: Option<Source>,
    /// What the player called it, when it was made in the builder.
    pub made: Option<String>,
}

/// In the order TF2 loads them, then the parked ones.
fn list(tf2: &Tf2Install) -> Vec<Hud> {
    [(tf2.custom_dir.clone(), true), (tf2.disabled_dir(), false)]
        .into_iter()
        .flat_map(|(dir, enabled)| scan_dir(&dir, enabled).into_iter().map(move |s| (dir.clone(), s)))
        .filter(|(_, s)| is_full_hud(&s.paths) && !is_server_pack(&s.entry.name, &s.paths))
        .map(|(dir, s)| Hud {
            pack: pack_of(&s.entry.name),
            made: made_name(&dir.join(&s.entry.name), &s.paths),
            name: s.entry.name,
            enabled: s.entry.enabled,
            size: s.entry.size,
            file_count: s.entry.file_count,
            source: s.entry.source,
        })
        .collect()
}

#[tauri::command]
pub async fn list_huds(state: State<'_, AppState>) -> AppResult<Vec<Hud>> {
    let tf2 = state.tf2().await?;
    recover(&state).await;
    listed(tf2).await
}

pub(super) async fn listed(tf2: Tf2Install) -> AppResult<Vec<Hud>> {
    Ok(tokio::task::spawn_blocking(move || list(&tf2)).await?)
}

/// Puts a switch right that was cut off halfway, if there was one.
pub async fn recover(state: &AppState) {
    if let Ok(tf2) = state.tf2().await {
        if let Err(e) = swap::recover(state, &tf2, running::tf2_running).await {
            log::warn!("huds: a switch that was cut off waits: {e}");
        }
    }
}

/// Refuses to move or delete a HUD while TF2 runs; other entries may.
/// `dir` holds it.
pub fn check_closed(dir: &Path, name: &str, running: Running) -> AppResult<()> {
    let is_hud = |s: super::Scanned| s.entry.name == name && is_full_hud(&s.paths) && !is_server_pack(name, &s.paths);
    if running() == Some(true) && scan_dir(dir, true).into_iter().any(is_hud) {
        return Err(AppError::GameRunning);
    }
    Ok(())
}

/// The TF2 a download is uninstalled from, once its HUD may go.
pub async fn to_uninstall(state: &AppState, key: &str) -> AppResult<Tf2Install> {
    let tf2 = state.tf2().await?;
    let (dir, name) = (tf2.custom_dir.clone(), pack_dir_name(key));
    tokio::task::spawn_blocking(move || check_closed(&dir, &name, running::tf2_running)).await??;
    Ok(tf2)
}

/// Whether Steam says TF2 is running; null when it doesn't say.
#[tauri::command]
pub async fn tf2_running() -> AppResult<Option<bool>> {
    Ok(tokio::task::spawn_blocking(running::tf2_running).await?)
}

/// Makes `name` the HUD in use and parks every other one that is on.
/// `enabled`: where it is now. Returns the ones that were parked.
#[tauri::command]
pub async fn use_hud(state: State<'_, AppState>, name: String, enabled: bool) -> AppResult<Vec<String>> {
    switch(&state, name, enabled, running::tf2_running).await
}

pub(super) async fn switch(state: &AppState, name: String, enabled: bool, running: Running) -> AppResult<Vec<String>> {
    let tf2 = state.tf2().await?;
    let huds = listed(tf2.clone()).await?;
    if !huds.iter().any(|h| h.enabled == enabled && h.name == name) {
        if enabled || entry_files(&tf2.disabled_dir(), &name).is_err() {
            return Err(AppError::NotFound(name));
        }
        // Only some files of a HUD: it goes beside the one in use (#4156).
        // TF2 shows one upgrade station, so another one makes room.
        let (dir, wanted) = (tf2.disabled_dir(), name.clone());
        let parked = tokio::task::spawn_blocking(move || {
            scan_dir(&dir, false).into_iter().find(|s| s.entry.name == wanted)
        })
        .await?;
        let paths = parked.map(|s| s.paths).unwrap_or_default();
        let others = mods::other_stations(&tf2, &paths).await?;
        if others.is_empty() {
            super::turn(state, name, true, running).await?;
        } else {
            let swap = Swap::start(state, &tf2, running, &others, Incoming::Parked(name.clone())).await?;
            swap.finish().await;
            log::info!("huds: {name} is on, parked: {others:?}");
        }
        return Ok(others);
    }
    let others: Vec<String> = huds
        .into_iter()
        .filter(|h| h.enabled && !(enabled && h.name == name))
        .map(|h| h.name)
        .collect();
    let incoming = if enabled {
        Incoming::Nothing
    } else {
        Incoming::Parked(name.clone())
    };
    let swap = Swap::start(state, &tf2, running, &others, incoming).await?;
    swap.finish().await;
    log::info!("huds: {name} is in use, parked: {others:?}");
    Ok(others)
}

/// A restored backup brought a HUD, and one it doesn't have stayed on (`kept`):
/// that one is parked, as TF2 uses one. Returns what was parked.
pub(super) async fn make_room(state: &AppState, kept: &[String], running: Running) -> AppResult<Vec<String>> {
    let tf2 = state.tf2().await?;
    let on = listed(tf2.clone()).await?.into_iter().filter(|hud| hud.enabled).map(|hud| hud.name);
    let (stayed, brought): (Vec<String>, Vec<String>) = on.partition(|name| kept.contains(name));
    if stayed.is_empty() || brought.is_empty() {
        return Ok(Vec::new());
    }
    Swap::start(state, &tf2, running, &stayed, Incoming::Nothing).await?.finish().await;
    log::info!("huds: the backup's {brought:?} is in use, parked: {stayed:?}");
    Ok(stayed)
}

/// Parks the HUD in use, so TF2 shows its own.
#[tauri::command]
pub async fn park_hud(state: State<'_, AppState>, name: String) -> AppResult<()> {
    park(&state, name, running::tf2_running).await
}

async fn park(state: &AppState, name: String, running: Running) -> AppResult<()> {
    let tf2 = state.tf2().await?;
    let huds = listed(tf2.clone()).await?;
    if !huds.iter().any(|h| h.enabled && h.name == name) {
        return Err(AppError::NotFound(name));
    }
    let swap = Swap::start(state, &tf2, running, std::slice::from_ref(&name), Incoming::Nothing).await?;
    swap.finish().await;
    log::info!("huds: {name} is parked");
    Ok(())
}

/// Saves one HUD as a zip that unpacks straight into `tf/custom`.
#[tauri::command]
pub async fn save_hud_file(
    state: State<'_, AppState>,
    name: String,
    enabled: bool,
    dest: PathBuf,
) -> AppResult<()> {
    archive::check_dest(&dest)?;
    let tf2 = state.tf2().await?;
    let _guard = state.begin_job(&entry_job_key(&name))?;
    let (dir, _) = dirs_for(&tf2, enabled);
    tokio::task::spawn_blocking(move || save(&dir, &name, &dest)).await?
}

pub(super) fn save(dir: &Path, name: &str, dest: &Path) -> AppResult<()> {
    // Without the launcher's own notes, and for Downloads its own name.
    let pack = pack_of(name);
    let top = pack.unwrap_or(name);
    let mut files = Vec::new();
    for path in entry_files(dir, name)? {
        if !path.is_dir() {
            let file = path.file_name().unwrap_or_default().to_string_lossy();
            files.push((path.clone(), file.into_owned()));
            continue;
        }
        for entry in walkdir::WalkDir::new(&path).follow_links(false) {
            let entry = entry.map_err(std::io::Error::from)?;
            if !entry.file_type().is_file() {
                continue;
            }
            let notes = rel_lower(&path, entry.path())
                .is_some_and(|p| is_note(&p) || (pack.is_some() && p == STATE_FILE));
            if let (false, Ok(rel)) = (notes, entry.path().strip_prefix(&path)) {
                let rel: Vec<_> = rel.components().map(|c| c.as_os_str().to_string_lossy()).collect();
                files.push((entry.path().to_path_buf(), format!("{top}/{}", rel.join("/"))));
            }
        }
    }
    archive::write(dest, &files, None, |_, _| ())
}

#[cfg(test)]
mod tests;
