//! HUDs and mods in Downloads: installed into `tf/custom/titan-<key>` with
//! the same staging, swap, state file and events as Titan packs, but from one
//! archive that its author hosts.
//!
//! Pipeline: resolve the version → download the archive (SHA-256 checked) →
//! unpack it ([`unpack`]) → compare with the known file list → carry over the
//! player's changes ([`edits`]) → turn off a HUD that would clash → swap.
//! [`payload_bar`] has no archive: its files are made here instead.

mod catalog;
mod edits;
pub mod gamebanana;
pub mod payload_bar;
pub mod release;
#[cfg(test)]
mod tests;
mod unpack;

use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::time::Instant;

use sha2::{Digest, Sha256};
use tauri::{AppHandle, Runtime, State};
use tokio_util::sync::CancellationToken;

pub use self::catalog::find;
use self::catalog::{Contents, Group, Mod, MODS};
pub use self::unpack::join;
use super::download::size_of;
use super::manifest::{
    self, pack_dir_name, InstallMode, LocalFile, LocalPack, ManifestFile, PackSummary, PackTarget,
};
use super::staged::is_staged;
use super::{
    available_space, emit, fetch, job_key, local_info, now_secs, read_local, remove_dir_if_exists,
    swap_into_place, write_state, InstallReport, PackFile, PackPaths, PackView, Phase, ProgressEvent, DISK_MARGIN, TICK,
};
use crate::custom::swap::{Incoming, Swap};
use crate::custom::{huds, park};
use crate::error::{AppError, AppResult};
use crate::state::AppState;
use crate::steam::running::{check_closed, tf2_running, Running};
use crate::tf2::Tf2Install;

/// Space to reserve for unpacking when the files aren't known yet: a HUD zip
/// unpacks to about three times its size.
const UNPACKED_RATIO: u64 = 4;

/// One version of a mod and where to get it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Offer {
    pub version: String,
    pub published_at: String,
    pub url: String,
    pub size: u64,
    pub sha256: String,
    pub tree_hash: String,
}

fn tree_hash(files: &[LocalFile]) -> String {
    let mut hash = Sha256::new();
    for file in files {
        hash.update(format!("{} {}\n", file.sha256, file.path));
    }
    hex::encode(hash.finalize())
}

/// The version this launcher knows.
fn known(m: &Mod) -> Offer {
    Offer {
        version: m.version.to_owned(),
        published_at: m.published_at.to_owned(),
        url: m.url.to_owned(),
        size: m.size,
        sha256: m.sha256.to_owned(),
        tree_hash: m
            .files()
            .map_or_else(|| m.sha256.to_owned(), |files| tree_hash(&files)),
    }
}

/// The newest version. `None`: GitHub gave no answer about mysthud, or TF2's
/// own file can't be used.
async fn newest(state: &AppState, m: &Mod) -> Option<Offer> {
    match m.contents {
        Contents::Release { .. } => release::latest(state).await,
        Contents::Built => payload_bar::offer(state, m).await,
        _ => Some(known(m)),
    }
}

/// What an install of `m` should bring; `None` when there is nothing to do.
async fn wanted(state: &AppState, m: &Mod, local: Option<&LocalPack>, mode: InstallMode) -> AppResult<Option<Offer>> {
    let newest = newest(state, m).await;
    let Some(local) = local else {
        return Ok(Some(newest.unwrap_or_else(|| known(m))));
    };
    if mode == InstallMode::Install {
        return Ok(newest.filter(|offer| offer.tree_hash != local.tree_hash));
    }
    // A repair without GitHub can bring back the version we know, but must
    // not swap a newer one for it.
    newest
        .or_else(|| Some(known(m)).filter(|offer| offer.tree_hash == local.tree_hash))
        .map(Some)
        .ok_or_else(|| AppError::invalid("GitHub couldn't be reached. Try again later."))
}

/// Every mod as a row of the Downloads list. `locals`: installed ones, and
/// whether they are turned off.
pub async fn views(state: &AppState, locals: &[(LocalPack, bool)], running: &HashSet<String>) -> Vec<PackView> {
    let mut out = Vec::new();
    for m in MODS {
        let local = locals.iter().find(|(l, _)| l.key == m.key);
        let mut off = local.is_some_and(|(_, off)| *off);
        if matches!(m.contents, Contents::Built) && local.is_some() && !off {
            off = payload_bar::step_aside(state, tf2_running).await;
        }
        let offer = match (newest(state, m).await, local) {
            (Some(offer), _) => offer,
            (None, None) => known(m),
            // Nothing newer that we know of.
            (None, Some((local, _))) => Offer {
                version: local.version.clone(),
                tree_hash: local.tree_hash.clone(),
                ..known(m)
            },
        };
        let file_count = match m.contents {
            Contents::Release { files } if offer.tree_hash == m.sha256 => files,
            // Unknown until it is installed.
            Contents::Release { .. } => 0,
            Contents::Built => payload_bar::FILES,
            _ => m.files().map_or(0, |files| files.len() as u64),
        };
        let remote = PackSummary {
            key: m.key.to_owned(),
            name: m.name.to_owned(),
            description: m.description.to_owned(),
            version: offer.version,
            tree_hash: offer.tree_hash,
            total_size: offer.size,
            file_count,
            published_at: offer.published_at,
            target: PackTarget::Tf,
        };
        out.push(PackView {
            key: m.key.to_owned(),
            name: m.name.to_owned(),
            description: m.description.to_owned(),
            status: manifest::status(Some(&remote), local.map(|(l, _)| l), off),
            local: local.map(|(l, _)| local_info(l)),
            remote: Some(remote),
            busy: running.contains(&job_key(m.key)),
            target: PackTarget::Tf,
            folder: None,
        });
    }
    out
}

/// The files that installing `m` would bring.
pub async fn files(state: &AppState, m: &Mod) -> AppResult<Vec<PackFile>> {
    if matches!(m.contents, Contents::Built) {
        return payload_bar::list(state).await;
    }
    if let Some(files) = m.files() {
        return Ok(files.into_iter().map(PackFile::from).collect());
    }
    let offer = newest(state, m).await.unwrap_or_else(|| known(m));
    release::list(state, &offer).await
}

/* --------------------------- one HUD at a time --------------------------- */

/// The kind of HUD that files with these lowercase paths are.
fn group_of(paths: &[String]) -> Option<Group> {
    if huds::is_full_hud(paths) {
        return Some(Group::Hud);
    }
    paths
        .iter()
        .any(|p| p.starts_with("scripts/ma_pu/"))
        .then_some(Group::UpgradeHud)
}

/// Whether the enabled entry `name` (with these lowercase paths) is the same
/// kind of HUD as `group`, which goes in the folder `own`. Titan packs from
/// the server never are.
fn clashes(group: Option<Group>, own: &str, name: &str, paths: &[String]) -> bool {
    let name = name.to_ascii_lowercase();
    if group.is_none() || name == own {
        return false;
    }
    if huds::is_server_pack(&name, paths) {
        return false;
    }
    group_of(paths) == group
}

/// Enabled entries to turn off before a HUD goes in the folder `own`.
async fn clashing_with(tf2: &Tf2Install, group: Option<Group>, own: &str) -> AppResult<Vec<String>> {
    if group.is_none() {
        return Ok(Vec::new());
    }
    let (tf2, own) = (tf2.clone(), own.to_owned());
    Ok(tokio::task::spawn_blocking(move || {
        park::enabled_entries(&tf2)
            .into_iter()
            .filter(|entry| clashes(group, &own, &entry.name, &entry.paths))
            .map(|entry| entry.name)
            .collect()
    })
    .await?)
}

/// The enabled upgrade stations to turn off before a parked entry with these
/// lowercase paths is turned on; none when it isn't an upgrade station. One
/// with the same name counts too: an older copy can come back.
pub async fn other_stations(tf2: &Tf2Install, paths: &[String]) -> AppResult<Vec<String>> {
    let group = group_of(paths).filter(|group| *group == Group::UpgradeHud);
    clashing_with(tf2, group, "").await
}

async fn clashing(state: &AppState, m: &'static Mod) -> AppResult<Vec<String>> {
    let tf2 = state.tf2().await?;
    // It is on already, next to whatever the player turned on since.
    if PackPaths::new(&tf2, m.key).enabled.exists() {
        return Ok(Vec::new());
    }
    clashing_with(&tf2, m.group, &pack_dir_name(m.key)).await
}

/// HUDs to turn off before `key` is installed or turned on (the UI asks).
#[tauri::command]
pub async fn list_mod_conflicts(state: State<'_, AppState>, key: String) -> AppResult<Vec<String>> {
    match (find(&key), gamebanana::record::id_of(&key)) {
        (Some(m), _) => clashing(&state, m).await,
        (None, Some(id)) => gamebanana::turning_on(&state, id).await,
        (None, None) => Ok(Vec::new()),
    }
}

/* -------------------------------- install --------------------------------- */

/// The unpacked files must be exactly the ones the launcher knows.
fn check_contents(m: &Mod, unpacked: &[LocalFile]) -> AppResult<()> {
    let Some(known) = m.files() else {
        return Ok(());
    };
    let wrong = known
        .iter()
        .find(|f| !unpacked.contains(f))
        .or_else(|| unpacked.iter().find(|f| !known.contains(f)));
    match wrong {
        Some(file) => Err(AppError::Checksum {
            path: file.path.clone(),
        }),
        None => Ok(()),
    }
}

/// Install, update or repair a mod.
pub async fn install<R: Runtime>(
    app: &AppHandle<R>,
    state: &AppState,
    m: &'static Mod,
    mode: InstallMode,
    cancel: &CancellationToken,
) -> AppResult<InstallReport> {
    install_when(app, state, m, mode, cancel, tf2_running).await
}

async fn install_when<R: Runtime>(
    app: &AppHandle<R>,
    state: &AppState,
    m: &'static Mod,
    mode: InstallMode,
    cancel: &CancellationToken,
    running: Running,
) -> AppResult<InstallReport> {
    let key = m.key;
    let tf2 = state.tf2().await?;
    let paths = PackPaths::new(&tf2, key);
    paths.recover().await?;
    let target = paths.current().0.to_path_buf();
    let recorded = read_local(&target).await.filter(|l| l.key == key);
    let built = payload_bar::prepare(&tf2, m, paths.current().1).await?;
    let mut report = InstallReport {
        key: key.to_owned(),
        version: String::new(),
        downloaded_files: 0,
        downloaded_bytes: 0,
        reused_files: 0,
        removed_files: 0,
        up_to_date: false,
        moved: Vec::new(),
        turned_off: Vec::new(),
        saved_edits: 0,
    };
    let Some(offer) = wanted(state, m, recorded.as_ref(), mode).await? else {
        report.version = recorded.map_or_else(String::new, |l| l.version);
        report.up_to_date = true;
        return Ok(report);
    };
    report.version.clone_from(&offer.version);
    // TF2 may have its files open: a HUD, and any mod that is already in,
    // waits until the game is closed. One that is turned off can be updated
    // any time.
    let waits = !paths.current().1 && (m.group.is_some() || target.is_dir());
    if waits {
        check_closed(running)?;
    }

    emit(app, ProgressEvent::new(key, Phase::Planning));
    tokio::fs::create_dir_all(&paths.staging).await?;
    let unpacked_size = m.files().map_or_else(
        || offer.size.saturating_mul(UNPACKED_RATIO),
        |files| files.iter().map(|f| f.size).sum(),
    );
    let needed = offer
        .size
        .saturating_add(unpacked_size)
        .saturating_add(DISK_MARGIN)
        .saturating_sub(bytes_here(&paths.staging.join("archive"), offer.size).await);
    let available = available_space(&paths.staging)?;
    if available < needed {
        return Err(AppError::DiskSpace { needed, available });
    }

    let next = paths.staging.join("files");
    remove_dir_if_exists(&next).await?;
    let files = if let Some(built) = built {
        let to = next.clone();
        tokio::task::spawn_blocking(move || payload_bar::write(&to, &built)).await??
    } else {
        let archive = fetch_archive(app, state, &offer, &paths.staging, &mut report, cancel).await?;
        unpack_staged(app, m, archive, next.clone(), cancel).await?
    };
    check_contents(m, &files)?;
    if target.is_dir() {
        let (from, to, new) = (target.clone(), next.clone(), files.clone());
        let old = recorded.map_or_else(Vec::new, |l| l.files);
        let carried = tokio::task::spawn_blocking(move || edits::carry_over(&from, &old, &to, &new, mode)).await??;
        log::info!("content {key}: {carried:?}");
        report.saved_edits = carried.saved;
    }
    let local = LocalPack {
        key: key.to_owned(),
        name: m.name.to_owned(),
        version: offer.version,
        tree_hash: offer.tree_hash,
        installed_at: now_secs(),
        files,
    };
    write_state(&next, &local).await?;
    if cancel.is_cancelled() {
        return Err(AppError::Cancelled);
    }

    emit(app, ProgressEvent::new(key, Phase::Installing));
    // A HUD that is turned off is updated where it is, and stays off.
    if !paths.current().1 {
        report.turned_off = clashing(state, m).await?;
    }
    if waits {
        check_closed(running)?;
    }
    let swap = if report.turned_off.is_empty() {
        None
    } else {
        let incoming = Incoming::Download(pack_dir_name(key));
        Some(Swap::start(state, &tf2, running, &report.turned_off, incoming).await?)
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
    Ok(report)
}

/// Bytes of the download at `archive` that an earlier try left on the drive:
/// all `size` of them, or its start in the `.part` file next to it.
async fn bytes_here(archive: &Path, size: u64) -> u64 {
    if size_of(archive).await == size {
        return size;
    }
    let part = size_of(&archive.with_extension("part")).await;
    // A longer one starts over.
    if part <= size { part } else { 0 }
}

/// Downloads the archive, unless an earlier try already did.
async fn fetch_archive<R: Runtime>(
    app: &AppHandle<R>,
    state: &AppState,
    offer: &Offer,
    staging: &Path,
    report: &mut InstallReport,
    cancel: &CancellationToken,
) -> AppResult<PathBuf> {
    let archive = ManifestFile {
        path: "archive".to_owned(),
        size: offer.size,
        sha256: offer.sha256.clone(),
        url: offer.url.clone(),
    };
    let path = staging.join(&archive.path);
    if !is_staged(&path, &archive, cancel).await? {
        let pending = std::slice::from_ref(&archive);
        fetch::download_pending(app, state, &report.key, pending, staging, cancel).await?;
        report.downloaded_files = 1;
        report.downloaded_bytes = offer.size;
    }
    Ok(path)
}

async fn unpack_staged<R: Runtime>(
    app: &AppHandle<R>,
    m: &'static Mod,
    archive: PathBuf,
    dest: PathBuf,
    cancel: &CancellationToken,
) -> AppResult<Vec<LocalFile>> {
    emit(app, ProgressEvent::new(m.key, Phase::Staging));
    let (app, cancel) = (app.clone(), cancel.clone());
    crate::low_priority::spawn(move || unpack_blocking(&app, m, &archive, &dest, &cancel)).await?
}

fn unpack_blocking<R: Runtime>(
    app: &AppHandle<R>,
    m: &Mod,
    archive: &Path,
    dest: &Path,
    cancel: &CancellationToken,
) -> AppResult<Vec<LocalFile>> {
    std::fs::create_dir_all(dest)?;
    let last = std::cell::Cell::new(Instant::now());
    unpack::unpack(archive, m.format, dest, cancel, |files_done, files_total| {
        if last.get().elapsed() < TICK && files_done < files_total {
            return;
        }
        last.set(Instant::now());
        emit(
            app,
            ProgressEvent {
                files_done,
                files_total,
                ..ProgressEvent::new(m.key, Phase::Staging)
            },
        );
    })
}
