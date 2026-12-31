//! What a mod or a sound from GameBanana, or a backup, still has to tell when
//! the page that started it was let go (#5651, #5652): how it ended waits for
//! the next page, and a question waits until it is answered. The page gets it
//! as it starts ([`super::QueueStart`]), or by [`EVENT_LATE`] when it is there.

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, Runtime};

use super::{Lane, Queue, MISSED_MAX};
use crate::content::mods::gamebanana::record::key_of;
use crate::content::mods::gamebanana::{self as mods, sounds};
use crate::custom::backup::{BackupInfo, RestoreReport};
use crate::error::{AppError, AppResult};

/// Something for a later page than the one that asked ([`Late`]).
pub const EVENT_LATE: &str = "launcher://late";
/// The key of a backup or a restore: one runs at a time.
pub const BACKUP: &str = "backup";

/// A command's answer, or its error.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Ended<T> {
    pub done: Option<T>,
    pub code: Option<String>,
    pub message: Option<String>,
}

impl<T: Clone> Ended<T> {
    pub fn of(result: &AppResult<T>) -> Self {
        let error = result.as_ref().err();
        Self {
            done: result.as_ref().ok().cloned(),
            code: error.map(|e| e.code().to_owned()),
            message: error.map(AppError::friendly),
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "what", rename_all = "snake_case")]
pub enum Late {
    Backup(Ended<BackupInfo>),
    Restore(Ended<RestoreReport>),
    /// `name` is not known when GameBanana did not answer.
    Mod { id: u64, name: Option<String>, ended: Ended<mods::Outcome> },
    Sound { sound: sounds::Kind, id: u64, name: Option<String>, ended: Ended<sounds::Outcome> },
}

impl Late {
    /// The newest one of a key counts.
    fn key(&self) -> String {
        match self {
            Self::Backup(_) | Self::Restore(_) => BACKUP.to_owned(),
            Self::Mod { id, .. } => key_of(*id),
            Self::Sound { sound, .. } => sound.folder().to_owned(),
        }
    }

    /// Nothing was installed yet: the player picks first.
    fn asks(&self) -> bool {
        match self {
            Self::Backup(_) | Self::Restore(_) => false,
            Self::Mod { ended, .. } => matches!(ended.done, Some(mods::Outcome::Choose(_))),
            Self::Sound { ended, .. } => matches!(ended.done, Some(sounds::Outcome::Choose(_))),
        }
    }
}

impl Lane {
    /// Whether what page `asked_by` started is told to a later page now. That
    /// page itself has the command's answer, but it can go before the player
    /// has answered a question.
    fn settle_late(&mut self, asked_by: u64, late: Late) -> Option<Late> {
        self.forget_late(&late.key());
        if late.asks() || !self.page {
            if self.late.len() >= MISSED_MAX {
                self.late.remove(0);
            }
            self.late.push(late.clone());
        }
        (self.page && self.pages != asked_by).then_some(late)
    }

    fn forget_late(&mut self, key: &str) {
        self.late.retain(|kept| kept.key() != key);
    }

    /// For a page that starts; the open questions stay.
    pub(super) fn take_late(&mut self) -> Vec<Late> {
        let asks = self.late.iter().filter(|late| late.asks()).cloned().collect();
        std::mem::replace(&mut self.late, asks)
    }
}

/// Forgets what `key` had to tell, and returns the page that asks now, for
/// [`tell`].
pub fn begin<R: Runtime>(app: &AppHandle<R>, key: &str) -> u64 {
    let queue = app.state::<Queue>();
    let mut lane = queue.lane();
    lane.forget_late(key);
    lane.pages
}

/// Tells how something that page `asked_by` started has ended.
pub fn tell<R: Runtime>(app: &AppHandle<R>, asked_by: u64, late: Late) {
    let queue = app.state::<Queue>();
    let Some(late) = queue.lane().settle_late(asked_by, late) else { return };
    if let Err(e) = app.emit(EVENT_LATE, late) {
        log::debug!("late result emit failed: {e}");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn question(id: u64) -> Late {
        let question = sounds::Question { id, options: Vec::new(), unusable: 1 };
        let ended = Ended::of(&Ok(sounds::Outcome::Choose(question)));
        Late::Sound { sound: sounds::Kind::Hit, id, name: Some("Bells".into()), ended }
    }

    fn failed(id: u64) -> Late {
        Late::Mod { id, name: None, ended: Ended::of(&Err(AppError::GameRunning)) }
    }

    fn keys(late: &[Late]) -> Vec<String> {
        late.iter().map(Late::key).collect()
    }

    #[test]
    fn a_result_goes_to_the_page_that_is_there_or_the_next_one() {
        let mut lane = Lane { page: true, pages: 1, ..Lane::default() };
        assert!(lane.settle_late(1, failed(7)).is_none(), "the command answers its own page");
        assert!(lane.take_late().is_empty());
        lane.page = false;
        assert!(lane.settle_late(1, failed(7)).is_none());
        assert!(lane.settle_late(1, failed(7)).is_none());
        lane.page = true;
        lane.pages = 2;
        assert_eq!(keys(&lane.take_late()), [key_of(7)], "once, to the next page");
        assert!(lane.take_late().is_empty());
        assert!(lane.settle_late(1, failed(7)).is_some(), "the next page is there already");
        assert!(lane.late.is_empty());
    }

    #[test]
    fn a_question_waits_until_it_is_answered() {
        let mut lane = Lane { page: true, pages: 1, ..Lane::default() };
        assert!(lane.settle_late(1, question(3)).is_none());
        let hit = sounds::Kind::Hit.folder();
        for time in 1..=2 {
            assert_eq!(keys(&lane.take_late()), [hit], "page {time} that went without an answer");
        }
        lane.settle_late(1, question(4));
        assert_eq!(lane.late.len(), 1, "a newer question takes its place");
        lane.forget_late(hit);
        assert!(lane.take_late().is_empty());
    }

    #[test]
    fn the_page_reads_it_like_the_commands_answer() {
        let json = serde_json::to_value(question(3)).expect("json");
        assert_eq!((&json["what"], &json["sound"], &json["name"]), (&"sound".into(), &"hit".into(), &"Bells".into()));
        assert_eq!((&json["ended"]["done"]["kind"], &json["ended"]["done"]["unusable"]), (&"choose".into(), &1.into()));
        let json = serde_json::to_value(failed(7)).expect("json");
        assert_eq!((&json["what"], &json["ended"]["code"]), (&"mod".into(), &"GAME_RUNNING".into()));
        let backup = Late::Backup(Ended::of(&Err(AppError::Cancelled)));
        assert_eq!(serde_json::to_value(backup).expect("json")["what"], "backup");
    }
}
