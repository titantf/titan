//! The list of content packs: what titan.tf offers and what is installed.

use std::collections::HashSet;

use serde::{Deserialize, Serialize};

use super::manifest::{self, is_valid_key, LocalPack, PackStatus, PackSummary, PackTarget, PACK_PREFIX};
use super::{available_space, collections, damage, job_key, mods, pictures, read_local};
use crate::api;
use crate::error::AppResult;
use crate::offline::Keep;
use crate::state::AppState;
use crate::tf2::Tf2Install;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalInfo {
    pub version: String,
    pub tree_hash: String,
    pub installed_at: u64,
    pub size: u64,
    pub file_count: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PackView {
    pub key: String,
    pub name: String,
    pub description: String,
    pub remote: Option<PackSummary>,
    pub local: Option<LocalInfo>,
    pub status: PackStatus,
    pub busy: bool,
    pub target: PackTarget,
    /// Pictures packs: the folder they are in, or would go to.
    pub folder: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ContentOverview {
    pub packs: Vec<PackView>,
    /// The packs of one game mode on one card (#1542).
    pub collections: Vec<collections::Collection>,
    pub tf2_found: bool,
    /// Set when the server did not give its list (the last known one is shown).
    pub offline_reason: Option<String>,
    pub free_space: Option<u64>,
}

/// Asks for Pictures packs too: launchers that predate them get TF2 packs only.
const LIST_PATH: &str = "/content/packs?targets=tf,pictures";

#[derive(Deserialize)]
pub(super) struct PacksResponse {
    pub(super) packs: Vec<PackSummary>,
    /// Servers that predate collections send none.
    #[serde(default)]
    pub(super) collections: Vec<collections::Collection>,
}

pub(super) async fn local_packs(tf2: &Tf2Install) -> Vec<(LocalPack, bool)> {
    let mut out = Vec::new();
    for (dir, disabled) in [(tf2.custom_dir.clone(), false), (tf2.disabled_dir(), true)] {
        let Ok(mut entries) = tokio::fs::read_dir(&dir).await else { continue };
        while let Ok(Some(entry)) = entries.next_entry().await {
            let name = entry.file_name().to_string_lossy().into_owned();
            let Some(key) = name.strip_prefix(PACK_PREFIX) else { continue };
            if !is_valid_key(key) {
                continue;
            }
            if let Some(local) = read_local(&entry.path()).await {
                if local.key == key {
                    out.push((local, disabled));
                }
            }
        }
    }
    out
}

pub(super) async fn list_content_packs_in(state: &AppState) -> AppResult<ContentOverview> {
    // mysthud's release is asked for at the same time; `mods::views` uses it.
    let (mut list, _) = tokio::join!(list_titan_packs_in(state), mods::release::latest(state));
    if let Ok(list) = &mut list {
        let mod_locals: Vec<_> = match state.tf2().await {
            Ok(tf2) => local_packs(&tf2).await.into_iter().filter(|(l, _)| mods::find(&l.key).is_some()).collect(),
            Err(_) => Vec::new(),
        };
        let running = state.running_jobs().into_iter().collect();
        list.packs.extend(mods::views(state, &mod_locals, &running).await);
    }
    list
}

/// [`list_content_packs_in`] without mods and HUDs, which waits for titan.tf
/// only: Play and Join need no word from GitHub (#2475).
pub(super) async fn list_titan_packs_in(state: &AppState) -> AppResult<ContentOverview> {
    let listed = api::get_kept::<PacksResponse>(state, LIST_PATH, api::MAX_JSON_BYTES, Keep::Public).await;
    // While titan.tf doesn't give the list: the last known one (#1380).
    let (remote, collections, missing) = match listed {
        Ok(kept) => (kept.value.packs, collections::valid(kept.value.collections), kept.stale),
        // It answered, only not with the list (too many requests, an error).
        Err(e) => match api::saved::<PacksResponse>(state, LIST_PATH).await {
            Some(saved) => (saved.packs, collections::valid(saved.collections), Some(e)),
            None => (Vec::new(), Vec::new(), Some(e)),
        },
    };
    let origin = state.settings.read().await.site_origin();
    match &missing {
        None => log::info!("content packs: {} from {origin}", remote.len()),
        Some(e) => log::warn!("cannot fetch content packs: {e}"),
    }
    let offline_reason = missing.map(|e| e.friendly());
    let tf2 = state.tf2().await.ok();
    let locals: Vec<_> = match &tf2 {
        Some(tf2) => local_packs(tf2).await.into_iter().filter(|(l, _)| mods::find(&l.key).is_none()).collect(),
        None => Vec::new(),
    };
    let running: HashSet<String> = state.running_jobs().into_iter().collect();
    let damaged = match &tf2 {
        Some(tf2) => damage::damaged(state, tf2, &remote, &locals, &running).await,
        None => HashSet::new(),
    };

    let mut packs: Vec<PackView> = Vec::new();
    for r in remote.iter().filter(|r| mods::find(&r.key).is_none()) {
        let busy = running.contains(&job_key(&r.key));
        if r.target == PackTarget::Pictures {
            packs.push(pictures::view(state, r, busy).await);
            continue;
        }
        let local = locals.iter().find(|(l, _)| l.key == r.key);
        packs.push(PackView {
            key: r.key.clone(),
            name: r.name.clone(),
            description: r.description.clone(),
            remote: Some(r.clone()),
            local: local.map(|(l, _)| local_info(l)),
            status: if damaged.contains(&r.key) {
                PackStatus::Outdated
            } else {
                manifest::status(Some(r), local.map(|(l, _)| l), local.is_some_and(|(_, d)| *d))
            },
            busy,
            target: PackTarget::Tf,
            folder: None,
        });
    }
    // Installed packs the server doesn't list. Only a live list says one was
    // removed, so an outage doesn't mark everything as gone.
    for (local, disabled) in locals.iter().filter(|(l, _)| !remote.iter().any(|r| r.key == l.key)) {
        packs.push(PackView {
            key: local.key.clone(),
            name: local.name.clone(),
            description: String::new(),
            remote: None,
            local: Some(local_info(local)),
            status: match (&offline_reason, disabled) {
                (None, _) => manifest::status(None, Some(local), *disabled),
                (Some(_), true) => PackStatus::Disabled,
                (Some(_), false) => PackStatus::Installed,
            },
            busy: running.contains(&job_key(&local.key)),
            target: PackTarget::Tf,
            folder: None,
        });
    }
    packs.extend(pictures::unlisted(state, &remote, offline_reason.is_some(), &running).await);
    let free_space = tf2.as_ref().and_then(|t| available_space(&t.tf_dir).ok());
    Ok(ContentOverview {
        packs,
        collections,
        tf2_found: tf2.is_some(),
        offline_reason,
        free_space,
    })
}

pub(super) fn local_info(local: &LocalPack) -> LocalInfo {
    LocalInfo {
        version: local.version.clone(),
        tree_hash: local.tree_hash.clone(),
        installed_at: local.installed_at,
        size: local.total_size(),
        file_count: local.files.len() as u64,
    }
}
