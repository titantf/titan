//! Whether a server has a seat for the player (#4289), by the rule Home has
//! (`apps/desktop/src/lib/home.ts`): the last free seats are kept for Titan+
//! and staff, and the server sends everybody else away.

use super::is_at;
use crate::api;
use crate::auth::{has_session_for_site, Account};
use crate::current_game::{MyGame, Place};
use crate::launcher::Server;
use crate::offline::Keep;
use crate::state::AppState;

/// No seat is left for a player with or without `plus` (Titan+ or staff).
/// Players still loading hold theirs. A server that doesn't say is not full.
pub fn is_full(server: &Server, plus: bool) -> bool {
    server.state.as_ref().is_some_and(|state| {
        let kept = if plus { 0 } else { state.reserved };
        let taken = state.players.saturating_add(state.connecting);
        state.slots > 0 && taken.saturating_add(kept) >= state.slots
    })
}

/// Whether the kept seats are open to the player. Signed out they are not, as
/// on Home; without an answer they are, so no member is shut out: the server
/// itself has the last word.
pub async fn has_plus(state: &AppState) -> bool {
    if !has_session_for_site(state).await {
        return false;
    }
    match api::get_kept::<Account>(state, "/core/me", api::MAX_JSON_BYTES, Keep::Account).await {
        Ok(account) => account.value.plus,
        Err(_) => true,
    }
}

/// Whether `game` is on `server`; `None` when titan.tf can't tell.
pub fn seen_on(server: &Server, game: &MyGame) -> Option<bool> {
    match &game.address {
        Some(at) => Some(is_at(server, at)),
        None => (game.state == Place::Menu).then_some(false),
    }
}
