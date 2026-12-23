//! Staging files that need no download: the ones an interrupted install left,
//! and the ones that are on disk already. All of them are hashed, with progress
//! and stopped on cancel (see [`super`]).

use std::path::{Path, PathBuf};
use std::time::Instant;

use futures_util::{stream, StreamExt};
use tauri::{AppHandle, Runtime};
use tokio_util::sync::CancellationToken;

use super::manifest::{self, join_safe};
use super::{download, emit, Phase, ProgressEvent, TICK};
use crate::error::{AppError, AppResult};

/// Parallel hashing of reused files while staging.
const STAGE_CONCURRENCY: usize = 4;

/// Runs `work` until it ends or `cancel` fires, whichever is first (network
/// calls that have no cancel of their own).
pub(super) async fn until_cancelled<T>(
    cancel: &CancellationToken,
    work: impl std::future::Future<Output = AppResult<T>>,
) -> AppResult<T> {
    tokio::select! {
        result = work => result,
        () = cancel.cancelled() => Err(AppError::Cancelled),
    }
}

/// True when `dst` already holds exactly `file` (size + sha256). Hashing
/// stops with `Cancelled` as soon as `cancel` fires.
pub(super) async fn is_staged(dst: &Path, file: &manifest::ManifestFile, cancel: &CancellationToken) -> AppResult<bool> {
    match tokio::fs::metadata(dst).await {
        Ok(meta) if meta.len() == file.size => match download::hash_file(dst.to_path_buf(), cancel).await {
            Ok((sha, _)) => Ok(sha == file.sha256),
            Err(AppError::Cancelled) => Err(AppError::Cancelled),
            Err(_) => Ok(false),
        },
        _ => Ok(false),
    }
}

/// The files of `files` that `staging` doesn't already hold from an
/// interrupted run. Re-hashing those can take a while (a cancelled 1.4 GB
/// pack), so this reports progress as Comparing and stops on cancel.
pub(super) async fn not_staged<R: Runtime>(
    app: &AppHandle<R>,
    key: &str,
    files: &[manifest::ManifestFile],
    staging: &Path,
    cancel: &CancellationToken,
) -> AppResult<Vec<manifest::ManifestFile>> {
    let files_total = files.len() as u64;
    let mut pending = Vec::new();
    let mut last = Instant::now();
    for (i, file) in files.iter().enumerate() {
        if cancel.is_cancelled() {
            return Err(AppError::Cancelled);
        }
        if !is_staged(&join_safe(staging, &file.path)?, file, cancel).await? {
            pending.push(file.clone());
        }
        let files_done = i as u64 + 1;
        if last.elapsed() >= TICK || files_done == files_total {
            emit(app, ProgressEvent { files_done, files_total, ..ProgressEvent::new(key, Phase::Planning) });
            last = Instant::now();
        }
    }
    Ok(pending)
}

/// Hard link (same volume, instant) with copy fallback.
async fn link_or_copy(src: PathBuf, dst: PathBuf) -> std::io::Result<()> {
    tokio::task::spawn_blocking(move || {
        if let Some(parent) = dst.parent() {
            std::fs::create_dir_all(parent)?;
        }
        match std::fs::remove_file(&dst) {
            Ok(()) => {}
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
            Err(e) => return Err(e),
        }
        if std::fs::hard_link(&src, &dst).is_err() {
            std::fs::copy(&src, &dst)?;
        }
        Ok(())
    })
    .await
    .map_err(std::io::Error::other)?
}

/// Hard-links (or copies) every file of `reuse` from where it is into staging
/// and verifies its sha256. Returns the files that must be downloaded instead.
pub(super) async fn stage_reused<R: Runtime>(
    app: &AppHandle<R>,
    key: &str,
    reuse: &[(manifest::ManifestFile, PathBuf)],
    staging: &Path,
    cancel: &CancellationToken,
) -> AppResult<Vec<manifest::ManifestFile>> {
    let files_total = reuse.len() as u64;
    let progress = |files_done: u64| {
        emit(
            app,
            ProgressEvent {
                files_done,
                files_total,
                ..ProgressEvent::new(key, Phase::Staging)
            },
        );
    };
    progress(0);
    // Owned values only: the stream is held across awaits in a `Send`
    // command future.
    let (staging, cancel) = (staging.to_path_buf(), cancel.clone());
    let mut results = stream::iter(reuse.to_vec())
        .map(move |(file, src)| {
            let (staging, cancel) = (staging.clone(), cancel.clone());
            async move {
                if cancel.is_cancelled() {
                    return Err(AppError::Cancelled);
                }
                let dst = join_safe(&staging, &file.path)?;
                if let Err(e) = link_or_copy(src, dst.clone()).await {
                    log::warn!("re-downloading {} ({e})", file.path);
                    return Ok(Some(file));
                }
                if is_staged(&dst, &file, &cancel).await? {
                    return Ok(None);
                }
                log::warn!("{} does not match its recorded hash; re-downloading", file.path);
                // Unlink only the staging name (the installed file is untouched).
                let _ = tokio::fs::remove_file(&dst).await;
                Ok(Some(file))
            }
        })
        .buffer_unordered(STAGE_CONCURRENCY);
    let mut refetch = Vec::new();
    let mut done = 0u64;
    let mut last = Instant::now();
    while let Some(result) = results.next().await {
        if let Some(file) = result? {
            refetch.push(file);
        }
        done += 1;
        if last.elapsed() >= TICK || done == files_total {
            progress(done);
            last = Instant::now();
        }
    }
    Ok(refetch)
}
