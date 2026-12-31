//! Compares an installed pack or mod with what it should hold.

use std::collections::HashSet;
use std::path::PathBuf;

use serde::Serialize;
use tauri::{AppHandle, Runtime};
use tokio_util::sync::CancellationToken;

use super::manifest::{join_safe, LocalFile, PackTarget, STATE_FILE};
use super::{
    damage, download, emit, fetch_manifest, job_key, mods, pictures, read_local, until_cancelled, PackPaths, Phase,
    ProgressEvent,
};
use crate::error::{AppError, AppResult};
use crate::state::AppState;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VerifyReport {
    pub key: String,
    pub ok: bool,
    pub checked: u64,
    pub missing: Vec<String>,
    pub corrupted: Vec<String>,
    pub extra: Vec<String>,
}

/// The check as the pack's job. Like installs, it always ends with a done /
/// failed / cancelled event.
pub(super) async fn verify<R: Runtime>(app: &AppHandle<R>, state: &AppState, key: &str) -> AppResult<VerifyReport> {
    let guard = state.begin_job(&job_key(key))?;
    let result = run_verify(app, state, key, &guard.token).await;
    let mut last = ProgressEvent::new(key, Phase::Done);
    match &result {
        Ok(_) => {}
        Err(AppError::Cancelled) => last.phase = Phase::Cancelled,
        Err(e) => {
            log::warn!("content {key}: verify failed: {e}");
            last.phase = Phase::Failed;
            last.message = Some(e.friendly());
        }
    }
    emit(app, last);
    result
}

/// Checks the version that is installed: against titan.tf's list while that is
/// the same version, else against what the install recorded.
pub async fn run_verify<R: Runtime>(
    app: &AppHandle<R>,
    state: &AppState,
    key: &str,
    cancel: &CancellationToken,
) -> AppResult<VerifyReport> {
    emit(app, ProgressEvent::new(key, Phase::Fetching));
    let is_mod = mods::find(key).is_some();
    let manifest = if is_mod {
        None
    } else {
        match until_cancelled(cancel, fetch_manifest(state, key)).await {
            Ok(kept) if kept.stale.is_none() => Some(kept.value),
            // Without titan.tf: checked against what was installed (#1380).
            Ok(_) => None,
            Err(e) if e.is_unreachable() => None,
            Err(e) => return Err(e),
        }
    };
    let pictures = match &manifest {
        Some(manifest) => manifest.summary.target == PackTarget::Pictures,
        None => !is_mod && pictures::is_recorded(state, key).await,
    };
    let target = if pictures {
        pictures::installed_dir(state, key).await?
    } else {
        let paths = PackPaths::new(&state.tf2().await?, key);
        paths.recover().await?;
        paths.current().0.to_path_buf()
    };
    if !target.is_dir() {
        return Err(AppError::NotFound(format!("pack {key} is not installed")));
    }
    let recorded = read_local(&target).await;
    // What a newer version adds or changes is not damage.
    let behind = |new: &str| recorded.as_ref().is_some_and(|local| local.key == key && local.tree_hash != new);
    let files: Vec<LocalFile> = match manifest.filter(|manifest| !behind(&manifest.summary.tree_hash)) {
        Some(manifest) => manifest.files.into_iter().map(LocalFile::from).collect(),
        // A mod is checked against what its verified archive held, a pack
        // without titan.tf against what its install recorded.
        None => recorded.ok_or_else(|| AppError::NotFound(format!("pack {key} is not installed")))?.files,
    };
    let mut report = VerifyReport {
        key: key.to_owned(),
        ok: true,
        checked: 0,
        missing: Vec::new(),
        corrupted: Vec::new(),
        extra: Vec::new(),
    };
    let total = files.len() as u64;
    let bytes_total: u64 = files.iter().map(|f| f.size).fold(0, u64::saturating_add);
    let mut bytes_done = 0u64;
    for file in &files {
        if cancel.is_cancelled() {
            return Err(AppError::Cancelled);
        }
        let path = if is_mod {
            mods::join(&target, &file.path)?
        } else {
            join_safe(&target, &file.path)?
        };
        match download::hash_file(path, cancel).await {
            Ok((sha, size)) if sha == file.sha256 && size == file.size => {}
            Ok(_) if damage::rewritten(&file.path) => {}
            Ok(_) => report.corrupted.push(file.path.clone()),
            Err(AppError::Cancelled) => return Err(AppError::Cancelled),
            Err(_) => report.missing.push(file.path.clone()),
        }
        report.checked += 1;
        bytes_done = bytes_done.saturating_add(file.size);
        emit(
            app,
            ProgressEvent {
                bytes_done,
                bytes_total,
                files_done: report.checked,
                files_total: total,
                ..ProgressEvent::new(key, Phase::Verifying)
            },
        );
    }
    let wanted: HashSet<&str> = files.iter().map(|f| f.path.as_str()).collect();
    // A Pictures folder or a HUD may hold the player's own files: those
    // aren't extra.
    if !pictures && !is_mod {
        report.extra = scan_paths(target)
            .await?
            .into_iter()
            .filter(|p| !wanted.contains(p.as_str()))
            .collect();
    }
    report.ok = report.missing.is_empty() && report.corrupted.is_empty();
    Ok(report)
}

async fn scan_paths(dir: PathBuf) -> AppResult<Vec<String>> {
    tokio::task::spawn_blocking(move || {
        walkdir::WalkDir::new(&dir)
            .into_iter()
            .filter_map(Result::ok)
            .filter(|e| e.file_type().is_file())
            .filter_map(|e| {
                e.path().strip_prefix(&dir).ok().map(|rel| {
                    rel.components()
                        .map(|c| c.as_os_str().to_string_lossy())
                        .collect::<Vec<_>>()
                        .join("/")
                })
            })
            .filter(|p| p != STATE_FILE)
            .collect()
    })
    .await
    .map_err(AppError::from)
}
