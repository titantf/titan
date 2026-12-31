//! Whether TF2 stopped by itself soon after a join (#5270).
//!
//! A TF2 that crashes while it loads a server's map leaves no word: the server
//! only hears silence, and the player looks at the desktop. So after a join of
//! the player's own the launcher keeps looking for [`WATCH_FOR`], writes the
//! end to its log, and offers to join again. A crash or a hang is also sent to
//! titan.tf as a client error ([`report`]), so nobody has to ask for the log.
//!
//! TF2's process is not opened or read for this. What is looked at: Steam's
//! note, whether TF2's window is there and answers Windows, and whether Steam
//! wrote a crash file for TF2 meanwhile (its name and time only). A TF2 that
//! just closes was closed by the player: that is one line in the log, never a
//! message.

use std::path::PathBuf;
use std::time::{Duration, Instant, SystemTime};

use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};

use super::{connect, gone, newest, tell, Place, LOOK_EVERY};
use crate::commands::{send_client_error, ClientErrorReport};
use crate::launcher::fetch_servers;
use crate::play::window_hangs;
use crate::state::AppState;
use crate::steam::candidate_steam_roots;
use crate::steam::running::tf2_running;

const STOPPED: &str = "TF2 stopped working after you joined a server. Do you want to join it again?";

/// A server's files and map can take minutes to load.
const WATCH_FOR: Duration = Duration::from_secs(300);
/// Steam's note can stay after a crash; the window doesn't. TF2 also makes a
/// new window when it changes its video mode, so a short gap is no end.
const GONE_AFTER: Duration = Duration::from_secs(20);
/// Loading a map keeps the window from answering too, but not this long.
const HANGS_AFTER: Duration = Duration::from_secs(30);

/// What Steam's crash files for TF2 start with, in `dumps` of its folder.
const CRASH_FILES: [&str; 2] = ["crash_tf_win64.exe_", "crash_tf.exe_"];

/// What a look found out.
#[derive(Debug, PartialEq, Eq)]
enum News {
    Nothing,
    Hangs,
    /// It answers again, after this long.
    Answers(Duration),
    Ended,
}

/// The looks so far. `at`: the time since the join.
#[derive(Debug, Default)]
struct Run {
    closed: u8,
    /// Since when the window that was there is gone.
    gone: Option<Duration>,
    had_window: bool,
    /// The first and the last look of a window that doesn't answer.
    hangs: Option<(Duration, Duration)>,
    told: bool,
}

impl Run {
    /// `running`: Steam's note. `hangs`: `None` without a window.
    fn look(&mut self, at: Duration, running: Option<bool>, hangs: Option<bool>) -> News {
        // Twice, because Steam's note also blinks while TF2 starts.
        self.closed = if running == Some(false) { self.closed + 1 } else { 0 };
        if hangs.is_some() {
            self.had_window = true;
            self.gone = None;
        } else if self.had_window {
            self.gone.get_or_insert(at);
        }
        if self.closed >= 2 || self.gone.is_some_and(|since| at.saturating_sub(since) >= GONE_AFTER) {
            return News::Ended;
        }
        match hangs {
            Some(true) => {
                self.hangs = Some((self.hangs.map_or(at, |(since, _)| since), at));
                if self.hung() && !self.told {
                    self.told = true;
                    return News::Hangs;
                }
            }
            Some(false) => {
                let hung = self.hangs.take();
                if std::mem::take(&mut self.told) {
                    return News::Answers(hung.map_or(Duration::ZERO, |(since, _)| at.saturating_sub(since)));
                }
            }
            None => {}
        }
        News::Nothing
    }

    /// Whether the window had stopped answering when it was last seen.
    fn hung(&self) -> bool {
        self.hangs.is_some_and(|(since, last)| last.saturating_sub(since) >= HANGS_AFTER)
    }

    /// How the window was at the last look, for the log.
    fn window(&self) -> &'static str {
        if !self.had_window {
            "was never seen"
        } else if self.gone.is_some() {
            "is gone"
        } else if self.hung() {
            "doesn't answer"
        } else {
            "answers"
        }
    }
}

fn yes(sure: bool) -> &'static str {
    if sure {
        "yes"
    } else {
        "no"
    }
}

/// What titan.tf is told about a TF2 that crashed or hung `after` seconds after
/// a join; `None` for one that works or that the player closed. Never the
/// server's address, a file's name or anything about the player.
fn report(ended: bool, after: u64, map: &str, crashed: bool, hung: bool) -> Option<ClientErrorReport> {
    if !crashed && !hung {
        return None;
    }
    let what = if ended { "ended" } else { "still hangs" };
    Some(ClientErrorReport {
        message: format!(
            "TF2 {what} {after} s after a join, map {map}; crash file: {}, hung: {}",
            yes(crashed),
            yes(hung)
        ),
        name: Some("GameStoppedError".into()),
        request_id: None,
        route: Some(if ended { "/join/ended" } else { "/join/hangs" }.into()),
        stack: None,
    })
}

/// Whether Steam wrote a crash file for TF2 since `since`.
fn crash_file(roots: &[PathBuf], since: SystemTime) -> bool {
    roots.iter().filter_map(|root| std::fs::read_dir(root.join("dumps")).ok()).flatten().flatten().any(|file| {
        let name = file.file_name().to_string_lossy().to_ascii_lowercase();
        CRASH_FILES.iter().any(|start| name.starts_with(start))
            && file.metadata().and_then(|about| about.modified()).is_ok_and(|written| written >= since)
    })
}

/// The map on the server at `address`, for the log and the report.
async fn map_on(state: &AppState, address: &str) -> String {
    let servers = fetch_servers(state).await.unwrap_or_default();
    let server = servers.into_iter().find(|server| gone::is_at(server, address));
    let map = server.and_then(|server| server.state).map(|state| state.map);
    map.filter(|map| !map.is_empty()).unwrap_or_else(|| "unknown".to_owned())
}

/// Looks after the TF2 that `click` sent to `address`, until it ends, a newer
/// click replaces it or time is up.
pub(super) async fn look_after(app: &AppHandle, click: u32, address: String) {
    let (start, since) = (Instant::now(), SystemTime::now());
    // Asked now: minutes later the server may be on another map.
    let map = {
        let (app, address) = (app.clone(), address.clone());
        tauri::async_runtime::spawn(async move { map_on(&app.state::<AppState>(), &address).await })
    };
    let mut run = Run::default();
    let ended = loop {
        tokio::time::sleep(LOOK_EVERY).await;
        if newest() != click || start.elapsed() >= WATCH_FOR {
            break false;
        }
        let Ok((running, hangs)) = tokio::task::spawn_blocking(|| (tf2_running(), window_hangs())).await else {
            return;
        };
        match run.look(start.elapsed(), running, hangs) {
            News::Nothing => {}
            News::Hangs => {
                log::warn!("#{click}: TF2's window doesn't answer, {} s after the join", start.elapsed().as_secs());
            }
            News::Answers(after) => log::info!("#{click}: TF2 answers again after {} s", after.as_secs()),
            News::Ended => break true,
        }
    };
    let (after, hung) = (start.elapsed().as_secs(), run.hung());
    let map = map.await.unwrap_or_else(|_| "unknown".to_owned());
    if !ended {
        log::info!("#{click}: no longer looking after TF2, {after} s after the join; its window {}", run.window());
        if let Some(report) = report(false, after, &map, false, hung) {
            send_client_error(app, &report);
        }
        return;
    }
    let looked = tokio::task::spawn_blocking(move || crash_file(&candidate_steam_roots(), since)).await;
    let crashed = looked.unwrap_or(false);
    log::info!(
        "#{click}: TF2 ended {after} s after the join of {address}, map {map}; crash file: {}, hung: {}",
        yes(crashed),
        yes(hung)
    );
    if let Some(report) = report(true, after, &map, crashed, hung) {
        send_client_error(app, &report);
    }
    if (crashed || hung) && newest() == click {
        offer(app, click, address);
    }
}

/// Asks whether to join `address` again.
fn offer(app: &AppHandle, click: u32, address: String) {
    let again = app.clone();
    app.dialog()
        .message(STOPPED)
        .title("Titan Launcher")
        .kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::OkCancelCustom("Join again".into(), "Close".into()))
        .show(move |yes| {
            // The question may be old: a server picked since then counts.
            if !yes || newest() != click {
                return;
            }
            tauri::async_runtime::spawn(async move {
                if let Err(e) = connect(&again, &again.state::<AppState>(), &address, Place::Tray).await {
                    tell(&again, &e.friendly());
                }
            });
        });
}

#[cfg(test)]
mod tests {
    use super::*;

    const OPEN: Option<bool> = Some(true);
    const CLOSED: Option<bool> = Some(false);
    const FINE: Option<bool> = Some(false);
    const HANGS: Option<bool> = Some(true);

    fn secs(at: u64) -> Duration {
        Duration::from_secs(at)
    }

    #[test]
    fn a_tf2_that_closes_has_ended_but_did_not_hang() {
        let mut run = Run::default();
        assert_eq!(run.look(secs(2), OPEN, None), News::Nothing, "no window yet");
        assert_eq!(run.look(secs(4), OPEN, FINE), News::Nothing);
        assert_eq!(run.look(secs(6), CLOSED, None), News::Nothing, "one look is not enough");
        assert_eq!(run.look(secs(8), CLOSED, None), News::Ended);
        assert!(!run.hung());
    }

    #[test]
    fn a_window_that_stays_away_is_an_end_even_with_an_old_note() {
        let mut run = Run::default();
        for at in (2..60).step_by(2) {
            assert_eq!(run.look(secs(at), OPEN, None), News::Nothing, "it has no window yet at {at} s");
        }
        assert_eq!(run.look(secs(60), OPEN, FINE), News::Nothing);
        assert_eq!(run.look(secs(62), OPEN, None), News::Nothing);
        assert_eq!(run.look(secs(64), OPEN, FINE), News::Nothing, "a new video mode");
        assert_eq!(run.look(secs(66), OPEN, None), News::Nothing);
        assert_eq!(run.look(secs(84), OPEN, None), News::Nothing);
        assert_eq!(run.look(secs(86), OPEN, None), News::Ended);
    }

    #[test]
    fn a_window_that_hangs_until_the_end_is_known() {
        let mut run = Run::default();
        assert_eq!(run.look(secs(10), OPEN, HANGS), News::Nothing);
        assert_eq!(run.look(secs(38), OPEN, HANGS), News::Nothing, "loading a map does this too");
        assert_eq!(run.look(secs(40), OPEN, HANGS), News::Hangs);
        assert_eq!(run.look(secs(42), OPEN, HANGS), News::Nothing, "said once");
        assert_eq!(run.look(secs(44), CLOSED, None), News::Nothing);
        assert_eq!(run.look(secs(46), CLOSED, None), News::Ended);
        assert!(run.hung());
    }

    #[test]
    fn a_map_that_loads_slowly_is_not_a_hang_afterwards() {
        let mut run = Run::default();
        run.look(secs(10), OPEN, HANGS);
        assert_eq!(run.look(secs(40), OPEN, HANGS), News::Hangs);
        assert_eq!(run.look(secs(50), OPEN, FINE), News::Answers(secs(40)));
        assert!(!run.hung());
        // Short pauses say nothing.
        run.look(secs(60), OPEN, HANGS);
        assert_eq!(run.look(secs(62), OPEN, FINE), News::Nothing);
    }

    #[test]
    fn without_a_note_or_a_window_nothing_ends() {
        let mut run = Run::default();
        assert!((1..100).all(|at| run.look(secs(at * 2), None, None) == News::Nothing));
    }

    #[test]
    fn a_crash_or_a_hang_is_reported_without_the_server_or_the_player() {
        let crash = report(true, 47, "cp_example", true, false).expect("a crash");
        let body = crate::commands::client_error_body(&crash, "0.2.61");
        assert_eq!(
            body,
            serde_json::json!({
                "app": "desktop",
                "message": "TF2 ended 47 s after a join, map cp_example; crash file: yes, hung: no",
                "name": "GameStoppedError",
                "route": "/join/ended",
                "version": "0.2.61",
            })
        );
        let hang = report(false, 300, "cp_example", false, true).expect("a hang");
        assert_eq!(hang.message, "TF2 still hangs 300 s after a join, map cp_example; crash file: no, hung: yes");
        assert_eq!(hang.route.as_deref(), Some("/join/hangs"));
    }

    #[test]
    fn a_tf2_that_works_or_was_closed_is_not_reported() {
        assert!(report(false, 300, "cp_example", false, false).is_none(), "the player plays");
        assert!(report(true, 47, "cp_example", false, false).is_none(), "the player closed it");
    }

    #[test]
    fn the_log_says_how_the_window_was_when_the_looking_stops() {
        let mut run = Run::default();
        run.look(secs(2), OPEN, None);
        assert_eq!(run.window(), "was never seen");
        run.look(secs(4), OPEN, FINE);
        assert_eq!(run.window(), "answers");
        run.look(secs(6), OPEN, HANGS);
        assert_eq!(run.window(), "answers", "a short pause");
        run.look(secs(36), OPEN, HANGS);
        assert_eq!(run.window(), "doesn't answer");
        run.look(secs(38), OPEN, None);
        assert_eq!(run.window(), "is gone");
    }

    #[test]
    fn only_a_new_crash_file_of_tf2_counts() {
        let dir = tempfile::tempdir().expect("tempdir");
        let roots = [dir.path().to_path_buf()];
        let before = SystemTime::now() - secs(60);
        assert!(!crash_file(&roots, before), "no dumps folder");
        let dumps = dir.path().join("dumps");
        std::fs::create_dir(&dumps).expect("dumps");
        for name in ["crash_hl2.exe_1.dmp", "assert_tf_win64.exe_1.dmp", "settings.dat"] {
            std::fs::write(dumps.join(name), "x").expect(name);
        }
        assert!(!crash_file(&roots, before), "another game's");
        std::fs::write(dumps.join("crash_tf_win64.exe_1.dmp"), "x").expect("crash");
        assert!(crash_file(&roots, before));
        assert!(!crash_file(&roots, SystemTime::now() + secs(60)), "from an earlier run");
    }
}
