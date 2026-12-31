//! Gets a sound from GameBanana into its folder in `tf/custom`.
//!
//! Pipeline: the sound's clean files → download (size and MD5 checked) →
//! unpack → every WAV file in them made into one that TF2 plays ([`wav`]) →
//! ask when there are several → swap. The sounds to pick from stay in the
//! staging folder with the question, so a pick downloads nothing again.
//! Nothing in `tf/custom` changes before the swap.

use std::collections::HashSet;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Runtime};
use tokio_util::sync::CancellationToken;

use super::list::SoundPage;
use super::placed::{self, Placed, RECORD_FILE};
use super::wav::{self, Problem};
use super::Kind;
use crate::content::disk::free_if_full;
use crate::content::mods::bytes_here;
use crate::content::mods::gamebanana::archive::{self, Item};
use crate::content::mods::gamebanana::parse::ModFile;
use crate::content::mods::gamebanana::{download, install as mods, refused};
use crate::content::{
    available_space, emit, now_secs, remove_dir_if_exists, swap_into_place, PackPaths, Phase,
    ProgressEvent, DISK_MARGIN,
};
use crate::error::{AppError, AppResult};
use crate::fsutil;
use crate::state::AppState;
use crate::steam::running::{check_closed, Running};
use crate::tf2::Tf2Install;

/// The largest one seen on GameBanana is a pack of 131 MB.
const MAX_ARCHIVE: u64 = 200 * 1024 * 1024;
/// Newer files come first; older ones are usually the same sound again.
const MAX_FILES: usize = 4;
/// Space to reserve: the archive, and about three times that unpacked.
const SPACE_RATIO: u64 = 4;
/// More than anybody can choose from.
const MAX_OPTIONS: usize = 300;
const OFFER: &str = "offer.json";
const OPTIONS: &str = "options";

#[derive(Clone, Debug, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Outcome {
    Installed(Placed),
    /// Nothing was installed yet: the player picks one first.
    Choose(Question),
}

/// A sound in the download.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Sample {
    pub id: String,
    pub name: String,
    /// Where in the download it was, empty when there is nothing to say.
    pub folder: String,
    pub seconds: f64,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Question {
    pub id: u64,
    pub options: Vec<Sample>,
    /// Sounds left out because TF2 can't play them.
    pub unusable: usize,
}

/// A question and what a pick needs, kept in the staging folder.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Offer {
    id: u64,
    name: String,
    author: String,
    licence: String,
    options: Vec<Sample>,
    unusable: usize,
}

pub fn paths(tf2: &Tf2Install, kind: Kind) -> PackPaths {
    mods::paths(tf2, kind.folder())
}

/// A sound to pick from. `pick` comes from the page, so it is only ever a
/// name made by [`sample_id`].
pub fn option_path(staging: &Path, pick: &str) -> AppResult<PathBuf> {
    let known = pick.len() == 16 && pick.bytes().all(|b| b.is_ascii_hexdigit());
    if !known {
        return Err(AppError::invalid("This sound is not one of the choices."));
    }
    Ok(staging.join(OPTIONS).join(format!("{pick}.wav")))
}

fn sample_id(sound: &[u8]) -> String {
    hex::encode(&Sha256::digest(sound)[..8])
}

/// The question that is still open for sound `id`, and the answer to it.
pub async fn offered(
    state: &AppState,
    kind: Kind,
    id: u64,
    pick: &str,
) -> AppResult<Option<(Offer, Sample)>> {
    let staging = paths(&state.tf2().await?, kind).staging;
    let file = option_path(&staging, pick)?;
    let Ok(text) = tokio::fs::read(staging.join(OFFER)).await else {
        return Ok(None);
    };
    let Ok(offer) = serde_json::from_slice::<Offer>(&text) else {
        return Ok(None);
    };
    let picked = offer
        .options
        .iter()
        .find(|option| option.id == pick)
        .cloned();
    let there = offer.id == id && tokio::fs::try_exists(&file).await?;
    Ok(picked.filter(|_| there).map(|picked| (offer, picked)))
}

/// The files to look for sounds in.
fn listed(page: &SoundPage) -> AppResult<Vec<ModFile>> {
    let clean: Vec<&ModFile> = page.files.iter().filter(|file| file.clean).collect();
    let files: Vec<ModFile> = clean
        .iter()
        .filter(|file| file.size <= MAX_ARCHIVE)
        .take(MAX_FILES)
        .map(|file| (*file).clone())
        .collect();
    if !files.is_empty() {
        return Ok(files);
    }
    Err(if !clean.is_empty() {
        refused("MOD_TOO_LARGE", "This download is too large for a sound.")
    } else if page.files.is_empty() {
        refused("MOD_UNUSABLE", "This sound has no file to download.")
    } else {
        refused(
            "MOD_NOT_CLEAN",
            "GameBanana's own check of this file is not finished or found something, so it is not installed.",
        )
    })
}

fn archive_name(file: &ModFile) -> String {
    format!("{}.archive", file.id)
}

/// Whether `name` holds a download of `file`, finished or not: the next try
/// goes on with half a file (#2476).
fn is_download(name: &str, file: &ModFile) -> bool {
    name.starts_with(&archive_name(file)) || name == format!("{}.part", file.id)
}

/// Empties the staging folder except for downloads of `files`.
pub(super) fn tidy(staging: &Path, files: &[ModFile]) -> AppResult<()> {
    std::fs::create_dir_all(staging)?;
    for entry in std::fs::read_dir(staging)? {
        let entry = entry?;
        let name = entry.file_name().to_string_lossy().into_owned();
        if entry.file_type()?.is_dir() {
            fsutil::remove_dir_if_exists(&entry.path())?;
        } else if !files.iter().any(|file| is_download(&name, file)) {
            fsutil::remove_file(&entry.path())?;
        }
    }
    Ok(())
}

/// What the archives held.
#[derive(Default)]
struct Found {
    options: Vec<Sample>,
    seen: HashSet<String>,
    /// Why sounds were left out.
    problems: Vec<Problem>,
    /// There are MP3 or OGG files.
    other: bool,
    nested: bool,
    /// There are more than [`MAX_OPTIONS`].
    full: bool,
    failed: Option<AppError>,
}

/// The work off the main threads.
struct Job {
    staging: PathBuf,
    files: Vec<ModFile>,
    cancel: CancellationToken,
}

fn split(path: &str) -> (&str, &str) {
    path.rsplit_once('/').unwrap_or(("", path))
}

impl Job {
    fn take(&self, file: &ModFile, item: &Item, found: &mut Found) -> AppResult<()> {
        let (folder, name) = split(&item.path);
        let ext = name
            .rsplit_once('.')
            .map(|(_, ext)| ext.to_ascii_lowercase());
        // Notes that macOS leaves in archives have the names of the files.
        if name.starts_with("._") || item.path.starts_with("__MACOSX/") {
            return Ok(());
        }
        match ext.as_deref() {
            Some("wav") => {}
            Some("mp3" | "ogg") => {
                found.other = true;
                return Ok(());
            }
            _ => return Ok(()),
        }
        if item.size > wav::MAX_FILE {
            found.problems.push(Problem::TooLong);
            return Ok(());
        }
        let sound = match wav::read(&std::fs::read(&item.raw)?) {
            Ok(sound) => sound,
            Err(problem) => {
                found.problems.push(problem);
                return Ok(());
            }
        };
        let bytes = sound.to_file();
        let id = sample_id(&bytes);
        if !found.seen.insert(id.clone()) {
            return Ok(());
        }
        if found.options.len() == MAX_OPTIONS {
            found.full = true;
            return Ok(());
        }
        std::fs::write(option_path(&self.staging, &id)?, bytes)?;
        // Which download it is from only matters when there are several.
        let from = if self.files.len() > 1 {
            file.name.as_str()
        } else {
            ""
        };
        let folder = [from, folder].into_iter().filter(|part| !part.is_empty());
        found.options.push(Sample {
            id,
            name: name.to_owned(),
            folder: folder.collect::<Vec<_>>().join("/"),
            seconds: (sound.seconds() * 10.0).round() / 10.0,
        });
        Ok(())
    }

    fn open(&self, file: &ModFile, found: &mut Found) -> AppResult<()> {
        let raw = self.staging.join("raw");
        fsutil::remove_dir_if_exists(&raw)?;
        let archive = self.staging.join(archive_name(file));
        let mut unpacked = archive::unpack(&archive, &file.name, &raw, &self.cancel, &|_, _| {})?;
        found.nested |= unpacked.nested;
        unpacked
            .items
            .sort_by_cached_key(|item| item.path.to_lowercase());
        for item in &unpacked.items {
            if self.cancel.is_cancelled() {
                return Err(AppError::Cancelled);
            }
            self.take(file, item, found)?;
        }
        fsutil::remove_dir_if_exists(&raw)
    }

    /// Fills `options/` with every sound of the downloads.
    fn collect(&self) -> AppResult<Found> {
        std::fs::create_dir_all(self.staging.join(OPTIONS))?;
        let mut found = Found::default();
        for file in &self.files {
            match self.open(file, &mut found) {
                Ok(()) => {}
                // One bad download doesn't spoil the others.
                Err(e) if mods::is_refused(&e) => found.failed = found.failed.or(Some(e)),
                Err(e) => return Err(e),
            }
        }
        if found.full {
            return Err(refused(
                "MOD_TOO_LARGE",
                format!("This download holds more than {MAX_OPTIONS} sounds. Get the one you want from its page."),
            ));
        }
        if found.options.is_empty() {
            return Err(nothing(found));
        }
        Ok(found)
    }
}

fn nothing(found: Found) -> AppError {
    let why = match (found.failed, found.problems.first()) {
        (_, Some(problem)) if found.problems.len() == 1 => format!("The sound in this download {problem}."),
        (_, Some(problem)) => format!("None of the sounds in this download work in TF2: the first one {problem}."),
        (Some(e), None) => return e,
        (None, None) if found.other => {
            "This download holds only MP3 or OGG files. TF2 needs a WAV file for this sound.".to_owned()
        }
        (None, None) if found.nested => {
            "This download holds other archives, which Titan doesn't open. Get it from its page instead.".to_owned()
        }
        (None, None) => "There is no sound file in this download.".to_owned(),
    };
    refused("MOD_UNUSABLE", why)
}

/// The sound to use without asking: the only one, or the one with this
/// kind's name next to the ones of the other kind.
fn clear(options: &[Sample], kind: Kind) -> Option<&Sample> {
    if let [only] = options {
        return Some(only);
    }
    let named = |sample: &Sample| {
        Kind::ALL
            .into_iter()
            .find(|kind| sample.name.eq_ignore_ascii_case(kind.file()))
    };
    let mut own = options.iter().filter(|sample| named(sample) == Some(kind));
    let one = own.next().filter(|_| own.next().is_none());
    one.filter(|_| options.iter().all(|sample| named(sample).is_some()))
}

/// Downloads `page`'s sound and puts it in place, or asks which one. What is
/// left when that fills the drive goes.
pub async fn take<R: Runtime>(
    app: &AppHandle<R>,
    state: &AppState,
    kind: Kind,
    page: &SoundPage,
    pick: Option<&str>,
    running: Running,
    cancel: &CancellationToken,
) -> AppResult<Outcome> {
    let staging = paths(&state.tf2().await?, kind).staging;
    let result = download_and_place(app, state, kind, page, pick, running, cancel).await;
    free_if_full(&staging, result).await
}

async fn download_and_place<R: Runtime>(
    app: &AppHandle<R>,
    state: &AppState,
    kind: Kind,
    page: &SoundPage,
    pick: Option<&str>,
    running: Running,
    cancel: &CancellationToken,
) -> AppResult<Outcome> {
    let files = listed(page)?;
    let paths = paths(&state.tf2().await?, kind);
    let staging = paths.staging.clone();
    let wanted = files.clone();
    tokio::task::spawn_blocking(move || tidy(&staging, &wanted)).await??;
    let mut needed = DISK_MARGIN;
    for file in &files {
        let here = bytes_here(&paths.staging.join(archive_name(file)), file.size).await;
        needed = needed.saturating_add(file.size.saturating_mul(SPACE_RATIO).saturating_sub(here));
    }
    let available = available_space(&paths.staging)?;
    if available < needed {
        return Err(AppError::DiskSpace { needed, available });
    }
    for file in &files {
        let archive = paths.staging.join(archive_name(file));
        if !download::is_file(&archive, file).await {
            mods::fetch(app, state, kind.folder(), file, &archive, cancel).await?;
        }
    }

    emit(app, ProgressEvent::new(kind.folder(), Phase::Staging));
    let job = Job {
        staging: paths.staging.clone(),
        files,
        cancel: cancel.clone(),
    };
    let found = match crate::low_priority::spawn(move || job.collect()).await? {
        // Another try would end the same.
        Err(e) if mods::is_refused(&e) => {
            remove_dir_if_exists(&paths.staging).await?;
            return Err(e);
        }
        found => found?,
    };
    let offer = Offer {
        id: page.id,
        name: page.name.clone(),
        author: page.author.clone(),
        licence: page.licence.clone(),
        options: found.options,
        unusable: found.problems.len(),
    };
    let picked = match pick {
        Some(pick) => offer.options.iter().find(|option| option.id == pick),
        None => clear(&offer.options, kind),
    };
    if let Some(picked) = picked {
        return place(app, state, kind, &offer, picked, running).await;
    }
    tokio::fs::write(paths.staging.join(OFFER), serde_json::to_vec(&offer)?).await?;
    for file in &page.files {
        // The sounds are out of it. What stays is swept with the folder.
        let _ = tokio::fs::remove_file(paths.staging.join(archive_name(file))).await;
    }
    Ok(Outcome::Choose(Question {
        id: offer.id,
        options: offer.options,
        unusable: offer.unusable,
    }))
}

/// Puts the picked sound where TF2 finds it, instead of the one before.
pub async fn place<R: Runtime>(
    app: &AppHandle<R>,
    state: &AppState,
    kind: Kind,
    offer: &Offer,
    picked: &Sample,
    running: Running,
) -> AppResult<Outcome> {
    let paths = paths(&state.tf2().await?, kind);
    paths.recover().await?;
    let next = paths.staging.join("next");
    remove_dir_if_exists(&next).await?;
    let to = next.join(kind.path());
    if let Some(parent) = to.parent() {
        tokio::fs::create_dir_all(parent).await?;
    }
    tokio::fs::copy(option_path(&paths.staging, &picked.id)?, to).await?;
    let record = Placed {
        id: offer.id,
        name: offer.name.clone(),
        author: offer.author.clone(),
        licence: offer.licence.clone(),
        file_name: picked.name.clone(),
        installed_at: now_secs(),
        url: String::new(),
    };
    tokio::fs::write(next.join(RECORD_FILE), serde_json::to_vec(&record)?).await?;

    emit(app, ProgressEvent::new(kind.folder(), Phase::Installing));
    check_closed(running)?;
    swap_into_place(&next, &paths.enabled, &paths.old).await?;
    // One that was turned off is replaced too, not kept behind the new one.
    remove_dir_if_exists(&paths.disabled).await?;
    if let Err(e) = remove_dir_if_exists(&paths.staging).await {
        log::warn!("content {}: staging not removed: {e}", kind.folder());
    }
    let placed = placed::read(&paths.enabled).unwrap_or(record);
    Ok(Outcome::Installed(placed))
}
