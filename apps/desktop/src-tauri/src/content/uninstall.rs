//! Uninstalls a Titan pack, from TF2 or from the Pictures folder.

use tauri::{AppHandle, Runtime};

use super::{disk, job_key, moved, pictures, queue};
use crate::error::AppResult;
use crate::state::AppState;

/// Takes a pack off, and out of the queue when it waits there: Update all
/// would install it again (#3780). It keeps its place when it can't go.
pub(super) async fn uninstall<R: Runtime>(app: &AppHandle<R>, state: &AppState, key: &str) -> AppResult<()> {
    // Held to the end, so the queue can't start this pack before it is out.
    let _guard = state.begin_job(&job_key(key))?;
    let in_pictures = pictures::is_recorded(state, key).await;
    if in_pictures {
        pictures::uninstall(state, key).await?;
    } else {
        let tf2 = crate::custom::huds::to_uninstall(state, key).await?;
        let pack = key.to_owned();
        tokio::task::spawn_blocking(move || disk::take_off(&tf2, &pack)).await??;
    }
    // Before the settings: the pack is gone, also when they can't be saved.
    queue::drop_waiting(app, Some(&[key.to_owned()]));
    if !in_pictures {
        moved::set_uninstalled(state, key, true).await?;
        log::info!("content {key}: uninstalled");
    }
    Ok(())
}
