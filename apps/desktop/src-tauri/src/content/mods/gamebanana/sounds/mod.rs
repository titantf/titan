//! Downloads, Hit sounds (#844): GameBanana's TF2 hit sounds and kill sounds.
//!
//! [`list`] reads both lists, [`wav`] turns any WAV file into one TF2 plays,
//! [`install`] gets a sound and asks which file when there are several, and
//! [`placed`] knows what is in use. Each kind has one folder of its own in
//! `tf/custom` with a single sound file. TF2's own setting for these sounds
//! belongs to the game settings, not to this module.

mod adpcm;
mod install;
mod list;
pub mod placed;
#[cfg(test)]
mod tests;
#[cfg(test)]
mod tests_wav;
mod wav;

use base64::Engine;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, State};

pub use self::install::{Outcome, Question};
use self::list::{SoundPage, SoundsPage};
use self::placed::Status;
use super::api::{self, Sort};
use super::{MAX_PAGE, MAX_QUERY, MIN_QUERY};
use crate::content::queue::late::{self, Ended, Late};
use crate::content::{emit, job_key, remove_dir_if_exists, Phase, ProgressEvent};
use crate::error::{AppError, AppResult};
use crate::state::AppState;
use crate::steam::running::{check_closed, tf2_running};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Hit,
    Kill,
}

impl Kind {
    pub const ALL: [Self; 2] = [Self::Hit, Self::Kill];

    /// GameBanana's category of TF2 sounds.
    fn category(self) -> u64 {
        match self {
            Self::Hit => 381,
            Self::Kill => 2630,
        }
    }

    /// Its folder in `tf/custom`, and its key for jobs and progress. TF2 takes
    /// a file from the first folder in the alphabet that has it, so the
    /// player's pick has to sort early.
    pub fn folder(self) -> &'static str {
        match self {
            Self::Hit => "0-titan-hitsound",
            Self::Kill => "0-titan-killsound",
        }
    }

    fn file(self) -> &'static str {
        match self {
            Self::Hit => "hitsound.wav",
            Self::Kill => "killsound.wav",
        }
    }

    /// Where TF2 looks for it, lowercase.
    fn path(self) -> String {
        format!("sound/ui/{}", self.file())
    }
}

/// The kind that an entry of `tf/custom` is the folder of.
pub fn kind_of(name: &str) -> Option<Kind> {
    Kind::ALL
        .into_iter()
        .find(|kind| kind.folder().eq_ignore_ascii_case(name))
}

/// One page of a kind's list, searched by name when `query` is given.
#[tauri::command]
pub async fn gamebanana_sounds(
    state: State<'_, AppState>,
    kind: Kind,
    query: Option<String>,
    sort: Option<Sort>,
    page: Option<u32>,
) -> AppResult<SoundsPage> {
    let page = page.unwrap_or(1).clamp(1, MAX_PAGE);
    let query: String = query
        .unwrap_or_default()
        .trim()
        .chars()
        .take(MAX_QUERY)
        .collect();
    if !query.is_empty() && query.chars().count() < MIN_QUERY {
        return Err(AppError::invalid("Type at least 2 letters to search."));
    }
    let url = list::index_url(kind, &query, sort.unwrap_or(Sort::Popular), page);
    list::page(api::get(&state, &url).await?.as_ref(), page)
}

async fn sound_page(state: &AppState, id: u64) -> AppResult<SoundPage> {
    let found = api::get(state, &list::profile_url(id)).await?;
    list::sound_page(found.as_ref(), id)?
        .ok_or_else(|| AppError::NotFound(format!("GameBanana sound {id}")))
}

/// Makes a sound the hit sound or kill sound. With `choose` as the answer
/// nothing changed yet: the player listens, and this is called again with the
/// `pick`. Progress arrives as `content://progress` under the kind's key.
#[tauri::command]
pub async fn gamebanana_sound_use(
    app: AppHandle,
    state: State<'_, AppState>,
    kind: Kind,
    id: u64,
    pick: Option<String>,
) -> AppResult<Outcome> {
    let key = kind.folder();
    let guard = state.begin_job(&job_key(key))?;
    let asked_by = late::begin(&app, key);
    log::info!("content {key}: sound {id} started");
    emit(&app, ProgressEvent::new(key, Phase::Fetching));
    let mut name = None;
    let result = async {
        check_closed(tf2_running)?;
        if let Some(pick) = pick.as_deref() {
            if let Some((offer, picked)) = install::offered(&state, kind, id, pick).await? {
                return install::place(&app, &state, kind, &offer, &picked, tf2_running).await;
            }
        }
        let page = sound_page(&state, id).await?;
        name = Some(page.name.clone());
        install::take(
            &app,
            &state,
            kind,
            &page,
            pick.as_deref(),
            tf2_running,
            &guard.token,
        )
        .await
    }
    .await;
    let mut done = ProgressEvent::new(key, Phase::Done);
    match &result {
        Ok(Outcome::Installed(sound)) => log::info!("content {key}: {} is in use", sound.name),
        // For the progress bar a question is an end, like a cancel.
        Ok(Outcome::Choose(_)) | Err(AppError::Cancelled) => done.phase = Phase::Cancelled,
        Err(e) => {
            log::warn!("content {key}: {e}");
            done.phase = Phase::Failed;
            done.message = Some(e.friendly());
        }
    }
    emit(&app, done);
    if let Ok(Outcome::Installed(sound)) = &result {
        name = Some(sound.name.clone());
    }
    late::tell(&app, asked_by, Late::Sound { sound: kind, id, name, ended: Ended::of(&result) });
    result
}

/// The player closed the question: the download is not kept.
#[tauri::command]
pub async fn gamebanana_sound_discard(app: AppHandle, state: State<'_, AppState>, kind: Kind) -> AppResult<()> {
    late::begin(&app, kind.folder());
    let _guard = state.begin_job(&job_key(kind.folder()))?;
    let tf2 = state.tf2().await?;
    remove_dir_if_exists(&install::paths(&tf2, kind).staging).await
}

/// A sound on this computer to listen to, as a `data:` address: one of the
/// files to pick from, or without `pick` the one in use.
#[tauri::command]
pub async fn gamebanana_sound_sample(
    state: State<'_, AppState>,
    kind: Kind,
    pick: Option<String>,
) -> AppResult<String> {
    let tf2 = state.tf2().await?;
    let paths = install::paths(&tf2, kind);
    let path = match pick {
        Some(pick) => install::option_path(&paths.staging, &pick)?,
        None => paths.current().0.join(kind.path()),
    };
    let bytes = tokio::task::spawn_blocking(move || wav::load(&path)).await??;
    let text = base64::engine::general_purpose::STANDARD.encode(bytes);
    Ok(format!("data:audio/wav;base64,{text}"))
}

/// What TF2 plays now, for both kinds.
#[tauri::command]
pub async fn gamebanana_sounds_in_use(state: State<'_, AppState>) -> AppResult<Vec<Status>> {
    let tf2 = state.tf2().await?;
    Ok(tokio::task::spawn_blocking(move || placed::statuses(&tf2)).await?)
}

/// Back to TF2's own sound.
#[tauri::command]
pub async fn gamebanana_sound_remove(state: State<'_, AppState>, kind: Kind) -> AppResult<()> {
    let _guard = state.begin_job(&job_key(kind.folder()))?;
    let tf2 = state.tf2().await?;
    tokio::task::spawn_blocking(move || placed::remove(&tf2, kind, tf2_running)).await?
}
