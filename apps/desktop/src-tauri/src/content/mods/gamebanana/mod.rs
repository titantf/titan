//! TF2 mods from GameBanana, browsed and installed inside the launcher with
//! no key or account.
//!
//! [`api`] holds every GameBanana address, [`parse`] and [`multi`] turn its
//! JSON into the types the UI shows; [`download`], [`archive`], [`layout`],
//! [`choices`] and [`install`] put a mod into its own folder, where
//! [`record`] remembers it. Hit sounds and kill sounds are in [`sounds`]. When GameBanana is down or changes, these
//! commands fail with `GAMEBANANA_DOWN` / `GAMEBANANA_CHANGED` and nothing
//! else in the launcher is touched.

mod api;
mod archive;
mod choices;
mod download;
mod install;
mod layout;
mod multi;
mod parse;
pub mod record;
pub mod sounds;
#[cfg(test)]
mod tests;
#[cfg(test)]
mod tests_install;
#[cfg(test)]
mod tests_unpack;

use tauri::{AppHandle, State};

use self::api::Sort;
use self::choices::Choice;
pub use self::install::{put_back, turning_on, Outcome};
use self::install::Request;
use self::multi::Update;
use self::parse::{Category, ModPage, Page};
use self::record::{id_of, key_of, Record};
use crate::content::queue::late::{self, Ended, Late};
use crate::content::{emit, finish, job_key, remove_dir_if_exists, Phase, ProgressEvent};
use crate::error::{AppError, AppResult};
use crate::state::AppState;
use crate::steam::running::{check_closed, tf2_running, Running};

/// Shortest search GameBanana accepts.
const MIN_QUERY: usize = 2;
const MAX_QUERY: usize = 100;
const MAX_PAGE: u32 = 500;

/// A mod that can't be installed here; `message` is for the player.
fn refused(code: &str, message: impl Into<String>) -> AppError {
    AppError::Api {
        status: 422,
        code: code.into(),
        message: message.into(),
    }
}

/// Whether `name` is the folder of a mod or sound from GameBanana. Those are
/// not called `titan-<key>` like Titan's packs.
pub fn is_own_folder(name: &str) -> bool {
    id_of(name).is_some() || sounds::kind_of(name).is_some()
}

/// Mods and sounds from GameBanana are only moved or deleted while TF2 is
/// closed.
pub fn check_entry(name: &str, running: Running) -> AppResult<()> {
    if is_own_folder(name) {
        check_closed(running)
    } else {
        Ok(())
    }
}

#[tauri::command]
pub async fn gamebanana_categories(state: State<'_, AppState>) -> AppResult<Vec<Category>> {
    install::sweep(&state).await;
    match api::get(&state, &api::categories_url()).await? {
        Some(v) => parse::categories(&v),
        None => Err(api::changed("no categories")),
    }
}

/// One page of mods: a search when `query` is given, else the newest or most
/// popular of a category (all of TF2 without one).
#[tauri::command]
pub async fn gamebanana_browse(
    state: State<'_, AppState>,
    query: Option<String>,
    category: Option<u64>,
    sort: Option<Sort>,
    page: Option<u32>,
) -> AppResult<Page> {
    let page = page.unwrap_or(1).clamp(1, MAX_PAGE);
    let url = match query.as_deref().map(str::trim).filter(|q| !q.is_empty()) {
        Some(q) if q.chars().count() < MIN_QUERY => {
            return Err(AppError::invalid("Type at least 2 letters to search."));
        }
        Some(q) => api::search_url(&q.chars().take(MAX_QUERY).collect::<String>(), page),
        None => api::index_url(category, sort.unwrap_or(Sort::Popular), page),
    };
    let mut page = parse::page(api::get(&state, &url).await?.as_ref(), page)?;
    if !page.mods.is_empty() {
        multi::complete(&state, &mut page.mods).await;
    }
    Ok(page)
}

async fn mod_page(state: &AppState, id: u64) -> AppResult<ModPage> {
    let found = api::get(state, &api::profile_url(id)).await?;
    parse::mod_page(found.as_ref(), id)?.ok_or_else(|| AppError::NotFound(format!("GameBanana mod {id}")))
}

#[tauri::command]
pub async fn gamebanana_mod(state: State<'_, AppState>, id: u64) -> AppResult<ModPage> {
    mod_page(&state, id).await
}

/// Installs or updates a mod from one of its files. Progress arrives as
/// `content://progress` events under the mod's key. With `choose` as the
/// answer nothing is installed until the player picked, and this is called
/// again with the `choice`.
#[tauri::command]
pub async fn gamebanana_install(
    app: AppHandle,
    state: State<'_, AppState>,
    id: u64,
    file_id: u64,
    choice: Option<Choice>,
    ask: Option<bool>,
) -> AppResult<Outcome> {
    let key = key_of(id);
    let guard = state.begin_job(&job_key(&key))?;
    let asked_by = late::begin(&app, &key);
    log::info!("content {key}: file {file_id} started");
    emit(&app, ProgressEvent::new(&key, Phase::Fetching));
    let request = Request {
        file_id,
        choice,
        ask: ask.unwrap_or_default(),
    };
    let mut name = None;
    let result = async {
        check_closed(tf2_running)?;
        let page = mod_page(&state, id).await?;
        name = Some(page.name.clone());
        install::install(&app, &state, &page, request, tf2_running, &guard.token).await
    }
    .await;
    // For the progress bar a question is an end, like a cancel.
    let (result, question) = match result {
        Ok(Outcome::Installed(report)) => (Ok(report), None),
        Ok(Outcome::Choose(choices)) => (Err(AppError::Cancelled), Some(choices)),
        Err(e) => (Err(e), None),
    };
    finish(&app, &key, &result);
    let answer = match question {
        Some(choices) => Ok(Outcome::Choose(choices)),
        None => result.map(Outcome::Installed),
    };
    late::tell(&app, asked_by, Late::Mod { id, name, ended: Ended::of(&answer) });
    answer
}

/// The player closed the question: the download is not kept.
#[tauri::command]
pub async fn gamebanana_discard(app: AppHandle, state: State<'_, AppState>, id: u64) -> AppResult<()> {
    let key = key_of(id);
    late::begin(&app, &key);
    let _guard = state.begin_job(&job_key(&key))?;
    let tf2 = state.tf2().await?;
    remove_dir_if_exists(&install::paths(&tf2, &key).staging).await
}

/// Installed mods, turned on or off.
async fn installed(state: &AppState) -> AppResult<Vec<Record>> {
    let tf2 = state.tf2().await?;
    Ok(tokio::task::spawn_blocking(move || {
        [tf2.custom_dir.clone(), tf2.disabled_dir()]
            .iter()
            .filter_map(|dir| std::fs::read_dir(dir).ok())
            .flat_map(|read| read.filter_map(Result::ok))
            .filter_map(|entry| record::read(&entry.path()))
            .collect()
    })
    .await?)
}

/// Installed mods that have a newer file on GameBanana.
#[tauri::command]
pub async fn gamebanana_updates(state: State<'_, AppState>) -> AppResult<Vec<Update>> {
    let records = installed(&state).await?;
    multi::updates(&state, &records).await
}
