//! Installs a file of a GameBanana mod into `tf/custom/gamebanana-<id>`, with
//! the staging, swap and events of Titan packs.
//!
//! Pipeline: the file is listed and clean → download (size and MD5 checked) →
//! unpack next to it ([`archive`]) → find the mod ([`layout`]) → ask what is
//! not clear ([`choices`]) → carry over the player's changes → turn off a HUD
//! that would clash → swap. Nothing in `tf/custom` changes before the swap.

use std::cell::Cell;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::{AppHandle, Runtime};
use tokio_util::sync::CancellationToken;

use super::archive::{self, Unpacked};
use super::choices::{self, Choice, Choices, Decision, PartView};
use super::parse::{ModFile, ModPage};
use super::record::{self, key_of, Record, RECORD_FILE};
use super::{api, download, is_own_folder, layout, refused};
use crate::content::auto_update::names_beside;
use crate::content::disk::free_if_full;
use crate::content::manifest::{InstallMode, LocalFile};
use crate::content::mods::catalog::Group;
use crate::content::mods::{bytes_here, clashing_with, edits, group_of};
use crate::content::speed::Meter;
use crate::content::{
    available_space, emit, job_key, now_secs, remove_dir_if_exists, swap_into_place, InstallReport, PackPaths, Phase,
    ProgressEvent, DISK_MARGIN, TICK,
};
use crate::custom::park;
use crate::custom::swap::{Incoming, Swap};
use crate::error::{AppError, AppResult};
use crate::state::AppState;
use crate::steam::running::{check_closed, tf2_running, Running};
use crate::tf2::Tf2Install;

const MAX_ARCHIVE: u64 = 2 * 1024 * 1024 * 1024;
/// Space to reserve: the archive, and about three times that unpacked.
const SPACE_RATIO: u64 = 4;
/// A download the player never finished choosing from is dropped after this.
const STALE: Duration = Duration::from_secs(24 * 60 * 60);

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Outcome {
    Installed(InstallReport),
    /// Nothing was installed yet: the player decides first.
    Choose(Choices),
}

/// What the player asked for.
#[derive(Debug, Clone, Default)]
pub struct Request {
    pub file_id: u64,
    pub choice: Option<Choice>,
    /// Ask again, also when it is clear what to install.
    pub ask: bool,
}

pub fn paths(tf2: &Tf2Install, key: &str) -> PackPaths {
    let staging = tf2.packs_staging_dir();
    PackPaths {
        enabled: tf2.custom_dir.join(key),
        disabled: tf2.disabled_dir().join(key),
        staging: staging.join(key),
        old: staging.join(format!("{key}.old")),
    }
}

/// The file, when GameBanana lists it and its checks passed.
fn listed(page: &ModPage, id: u64) -> AppResult<&ModFile> {
    let file = page
        .files
        .iter()
        .find(|file| file.id == id)
        .ok_or_else(|| AppError::NotFound(format!("this file of {}", page.name)))?;
    if !file.clean {
        return Err(refused(
            "MOD_NOT_CLEAN",
            "GameBanana's own check of this file is not finished or found something, so it is not installed.",
        ));
    }
    if file.size > MAX_ARCHIVE {
        return Err(refused("MOD_TOO_LARGE", "This file is too large to install here."));
    }
    Ok(file)
}

/// Empties the mod's staging folder except for the archive of `file`.
fn keep_archive(staging: &Path, file: u64) -> AppResult<()> {
    std::fs::create_dir_all(staging)?;
    let keep = format!("{file}.");
    for entry in std::fs::read_dir(staging)? {
        let entry = entry?;
        if entry.file_type()?.is_dir() {
            std::fs::remove_dir_all(entry.path())?;
        } else if !entry.file_name().to_string_lossy().starts_with(&keep) {
            std::fs::remove_file(entry.path())?;
        }
    }
    Ok(())
}

/// Drops downloads of mods and sounds that were never installed.
pub async fn sweep(state: &AppState) {
    let Ok(tf2) = state.tf2().await else { return };
    let running = state.running_jobs();
    let swept = tokio::task::spawn_blocking(move || -> std::io::Result<()> {
        for entry in std::fs::read_dir(tf2.packs_staging_dir())?.filter_map(Result::ok) {
            let name = entry.file_name().to_string_lossy().into_owned();
            let modified = entry.metadata()?.modified()?;
            let stale = modified.elapsed().is_ok_and(|age| age > STALE);
            if stale && is_own_folder(&name) && !running.contains(&job_key(&name.to_ascii_lowercase())) {
                std::fs::remove_dir_all(entry.path())?;
            }
        }
        Ok(())
    })
    .await;
    if let Ok(Err(e)) = swept {
        log::debug!("gamebanana: nothing swept: {e}");
    }
}

/// Puts back mods and sounds whose update stopped between its two renames:
/// they are missing from `tf/custom` or, when they are turned off, from
/// `tf/custom_disabled`, and nothing shows them there. Drops the
/// set-aside copy of one that is in place, or it would come back after the
/// player removed it.
pub async fn put_back(state: &AppState) {
    let Ok(tf2) = state.tf2().await else { return };
    let staging = tf2.packs_staging_dir();
    let dirs = [tf2.custom_dir.clone(), tf2.disabled_dir()];
    let look = move || -> Vec<String> {
        let aside = std::fs::read_dir(staging).into_iter().flatten().filter_map(Result::ok);
        let mut names: Vec<String> = aside
            .filter_map(|entry| Some(entry.file_name().to_str()?.strip_suffix(".old")?.to_owned()))
            .chain(dirs.iter().flat_map(|dir| names_beside(dir)))
            .filter(|name| is_own_folder(name))
            .collect();
        names.sort();
        names.dedup();
        names
    };
    for key in tokio::task::spawn_blocking(look).await.unwrap_or_default() {
        // Busy: an update is swapping it right now. Jobs have the name in lowercase.
        let Ok(_guard) = state.begin_job(&job_key(&key.to_ascii_lowercase())) else { continue };
        let paths = paths(&tf2, &key);
        let mut done = paths.recover().await;
        if done.is_ok() && paths.current().0.is_dir() {
            done = remove_dir_if_exists(&paths.old).await;
        }
        if let Err(e) = done {
            log::warn!("content {key}: its last version is still set aside: {e}");
        }
    }
}

/// What the work off the main threads needs.
struct Job {
    archive: PathBuf,
    name: String,
    staging: PathBuf,
    tf2: Tf2Install,
    key: String,
    request: Request,
    record: Option<Record>,
    /// The kind of HUD this mod already is in `tf/custom`.
    on: Option<Group>,
    cancel: CancellationToken,
}

enum Prepared {
    Ready { choice: Choice, files: Vec<LocalFile> },
    Ask(Vec<PartView>),
}

fn nothing_usable(unpacked: &Unpacked) -> AppError {
    refused(
        "MOD_UNUSABLE",
        if unpacked.nested {
            "This file holds other archives, which Titan doesn't open. Download it from its page instead."
        } else if unpacked.programs {
            "This file holds a program or a server plugin, not a mod that Titan can install."
        } else {
            "There is nothing in this file that TF2 can use."
        },
    )
}

impl Job {
    /// Unpacks the archive and, when nothing has to be asked, puts the mod's
    /// files together in `files/`.
    fn prepare(&self, progress: &dyn Fn(u64, u64)) -> AppResult<Prepared> {
        let raw = self.staging.join("raw");
        let unpacked = archive::unpack(&self.archive, &self.name, &raw, &self.cancel, progress)?;
        let parts = layout::parts(&unpacked.items, &self.name);
        if parts.is_empty() {
            return Err(nothing_usable(&unpacked));
        }
        let others = park::enabled_entries(&self.tf2);
        let views = choices::views(&parts, &unpacked.items, &others, &self.key, self.on);
        let Request { choice, ask, .. } = &self.request;
        let Decision::Take(choice) = choices::decide(&parts, &views, choice.as_ref(), self.record.as_ref(), *ask)?
        else {
            std::fs::remove_dir_all(&raw)?;
            return Ok(Prepared::Ask(views));
        };
        let next = self.staging.join("files");
        std::fs::create_dir_all(&next)?;
        let mut files = Vec::new();
        for placed in choices::taken(&parts, &choice)? {
            let item = &unpacked.items[placed.item];
            let to = layout::join(&next, &placed.path)?;
            if let Some(parent) = to.parent() {
                std::fs::create_dir_all(parent)?;
            }
            std::fs::rename(&item.raw, &to)?;
            files.push(LocalFile {
                path: placed.path.clone(),
                size: item.size,
                sha256: item.sha256.clone(),
            });
        }
        std::fs::remove_dir_all(&raw)?;
        files.sort_by(|a, b| a.path.cmp(&b.path));
        Ok(Prepared::Ready { choice, files })
    }
}

async fn prepare<R: Runtime>(app: &AppHandle<R>, job: Job) -> AppResult<Prepared> {
    emit(app, ProgressEvent::new(&job.key, Phase::Staging));
    let app = app.clone();
    // Unpacking: below normal priority, like hashing (#1101).
    crate::low_priority::spawn(move || {
        let last = Cell::new(Instant::now());
        job.prepare(&|files_done, files_total| {
            if last.get().elapsed() < TICK && files_done < files_total {
                return;
            }
            last.set(Instant::now());
            emit(
                &app,
                ProgressEvent {
                    files_done,
                    files_total,
                    ..ProgressEvent::new(&job.key, Phase::Staging)
                },
            );
        })
    })
    .await?
}

fn group_in(files: &[LocalFile]) -> Option<Group> {
    let paths: Vec<String> = files.iter().map(|f| f.path.to_lowercase()).collect();
    group_of(&paths)
}

/// HUDs to turn off before the parked mod `id` is turned on.
pub async fn turning_on(state: &AppState, id: u64) -> AppResult<Vec<String>> {
    let tf2 = state.tf2().await?;
    let key = key_of(id);
    let record = record::read(&tf2.disabled_dir().join(&key));
    clashing_with(&tf2, record.and_then(|r| group_in(&r.files)), &key).await
}

/// A refused archive is not kept: another try would end the same.
pub fn is_refused(e: &AppError) -> bool {
    e.code().starts_with("MOD_") || matches!(e, AppError::UnsafePath(_))
}

pub async fn fetch<R: Runtime>(
    app: &AppHandle<R>,
    state: &AppState,
    key: &str,
    file: &ModFile,
    archive: &Path,
    cancel: &CancellationToken,
) -> AppResult<()> {
    let meter = Mutex::new(Meter::new(tf2_running));
    // The speed of the last seconds, as for the packs.
    let progress = |bytes_done: u64, _: u64| {
        let bytes_per_sec = meter.lock().map_or(0, |mut meter| meter.sample(Instant::now(), bytes_done));
        emit(
            app,
            ProgressEvent {
                bytes_done,
                bytes_total: file.size,
                bytes_per_sec,
                files_total: 1,
                ..ProgressEvent::new(key, Phase::Downloading)
            },
        );
    };
    let url = api::download_url(file.id);
    download::fetch(&state.download_http, &url, file, archive, &progress, cancel).await
}

/// [`install_file`], and what is left when it fills the drive.
pub async fn install<R: Runtime>(
    app: &AppHandle<R>,
    state: &AppState,
    page: &ModPage,
    request: Request,
    running: Running,
    cancel: &CancellationToken,
) -> AppResult<Outcome> {
    let staging = paths(&state.tf2().await?, &key_of(page.id)).staging;
    let result = install_file(app, state, page, request, running, cancel).await;
    free_if_full(&staging, result).await
}

async fn install_file<R: Runtime>(
    app: &AppHandle<R>,
    state: &AppState,
    page: &ModPage,
    request: Request,
    running: Running,
    cancel: &CancellationToken,
) -> AppResult<Outcome> {
    check_closed(running)?;
    let file = listed(page, request.file_id)?;
    let key = key_of(page.id);
    let tf2 = state.tf2().await?;
    let paths = paths(&tf2, &key);
    paths.recover().await?;
    emit(app, ProgressEvent::new(&key, Phase::Planning));
    let (staging, id) = (paths.staging.clone(), file.id);
    tokio::task::spawn_blocking(move || keep_archive(&staging, id)).await??;
    let archive = paths.staging.join(format!("{id}.archive"));
    // After a question the download is there already (#5418).
    let needed = file
        .size
        .saturating_mul(SPACE_RATIO)
        .saturating_add(DISK_MARGIN)
        .saturating_sub(bytes_here(&archive, file.size).await);
    let available = available_space(&paths.staging)?;
    if available < needed {
        return Err(AppError::DiskSpace { needed, available });
    }
    let downloads = !download::is_file(&archive, file).await;
    if downloads {
        fetch(app, state, &key, file, &archive, cancel).await?;
    }

    let (target, off) = paths.current();
    let target = target.to_path_buf();
    let record = record::read(&target);
    let on = record
        .as_ref()
        .filter(|_| !off)
        .and_then(|r| group_in(&r.files));
    let job = Job {
        archive,
        name: file.name.clone(),
        staging: paths.staging.clone(),
        tf2: tf2.clone(),
        key: key.clone(),
        request,
        record: record.clone(),
        on,
        cancel: cancel.clone(),
    };
    let prepared = match prepare(app, job).await {
        Err(e) if is_refused(&e) => {
            remove_dir_if_exists(&paths.staging).await?;
            return Err(e);
        }
        prepared => prepared?,
    };
    let (choice, files) = match prepared {
        Prepared::Ready { choice, files } => (choice, files),
        Prepared::Ask(parts) => return Ok(Outcome::Choose(question(page, id, parts, record.as_ref()))),
    };

    let next = paths.staging.join("files");
    let mut saved_edits = 0;
    if target.is_dir() {
        let (from, to, new) = (target.clone(), next.clone(), files.clone());
        let old = record.map_or_else(Vec::new, |r| r.files);
        let mode = InstallMode::Install;
        let carried = tokio::task::spawn_blocking(move || edits::carry_over(&from, &old, &to, &new, mode)).await??;
        log::info!("content {key}: {carried:?}");
        saved_edits = carried.saved;
    }
    let group = group_in(&files);
    let record = Record {
        id: page.id,
        name: page.name.clone(),
        author: page.author.clone(),
        picture: page.pictures.first().cloned(),
        licence: page.licence_name.clone(),
        version: page.version.clone(),
        file_id: id,
        file_name: file.name.clone(),
        md5: file.md5.clone(),
        parts: choice.parts,
        configs: choice.configs,
        newest: page
            .files
            .iter()
            .filter(|f| f.clean)
            .map(|f| f.added)
            .max()
            .unwrap_or_default(),
        installed_at: now_secs(),
        files,
    };
    tokio::fs::write(next.join(RECORD_FILE), serde_json::to_vec_pretty(&record)?).await?;
    if cancel.is_cancelled() {
        return Err(AppError::Cancelled);
    }

    // The download took a while: the player may have started TF2 since.
    check_closed(running)?;
    emit(app, ProgressEvent::new(&key, Phase::Installing));
    // A mod that is turned off is updated where it is, and stays off.
    let turned_off = if off || group == on {
        Vec::new()
    } else {
        clashing_with(&tf2, group, &key).await?
    };
    let swap = if turned_off.is_empty() {
        None
    } else {
        Some(Swap::start(state, &tf2, running, &turned_off, Incoming::Download(key.clone())).await?)
    };
    let moved = swap_into_place(&next, &target, &paths.aside(&target)).await;
    match (swap, &moved) {
        (Some(swap), Ok(_)) => swap.finish().await,
        (Some(swap), Err(_)) => swap.undo().await,
        (None, _) => {}
    }
    moved?;
    if let Err(e) = remove_dir_if_exists(&paths.staging).await {
        log::warn!("could not remove {}: {e}", paths.staging.display());
    }
    Ok(Outcome::Installed(InstallReport {
        key,
        version: page.version.clone(),
        downloaded_files: u64::from(downloads),
        downloaded_bytes: if downloads { file.size } else { 0 },
        reused_files: 0,
        removed_files: 0,
        up_to_date: false,
        moved: Vec::new(),
        turned_off,
        saved_edits,
    }))
}

fn question(page: &ModPage, file_id: u64, parts: Vec<PartView>, record: Option<&Record>) -> Choices {
    let picked = match (parts.as_slice(), record) {
        ([only], _) => vec![only.id.clone()],
        (_, Some(record)) => record
            .parts
            .iter()
            .filter(|id| parts.iter().any(|part| part.id == **id))
            .cloned()
            .collect(),
        _ => Vec::new(),
    };
    Choices {
        key: key_of(page.id),
        id: page.id,
        file_id,
        picked,
        configs: record.is_some_and(|r| r.configs),
        parts,
    }
}
