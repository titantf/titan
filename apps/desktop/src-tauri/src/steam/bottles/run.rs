//! Asks the Steam inside a bottle for something: that bottle's Wine runs
//! `steam.exe` with the same arguments as on Windows (`launcher::Ask`). A
//! Steam that already runs takes them over; else this one starts.

use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, ExitStatus, Stdio};
use std::time::{Duration, Instant};

use super::{Bottle, Kind, APP_SHARED};
use crate::error::{AppError, AppResult};

/// How long a refused start takes to show. One that still runs after this is
/// Steam starting up.
const SETTLE: Duration = Duration::from_secs(4);

/// One way to start it: a fixed program, its arguments and extra variables.
/// No shell reads any of it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Launch {
    pub program: PathBuf,
    pub args: Vec<OsString>,
    pub env: Vec<(&'static str, OsString)>,
}

/// The ways to run this bottle's Steam with `args`, to be tried in order.
///
/// A second program may only join a running bottle with the same thread
/// setting (msync, esync or none) as the first. CrossOver sees to that itself;
/// for the others each setting is tried, the usual one first.
pub fn launches(bottle: &Bottle, args: &[String]) -> AppResult<Vec<Launch>> {
    let missing = |what: &str| AppError::Wrapper(format!("Can't open Steam in {}: {what}", bottle.label()));
    let wine = bottle.wine.as_deref().ok_or_else(|| missing("its Wine app is not in Applications"))?;
    let steam = bottle.steam_root().ok_or_else(|| missing("Steam is no longer in it"))?;
    let exe = ["steam.exe", "Steam.exe"]
        .map(|name| steam.join(name))
        .into_iter()
        .find(|exe| exe.is_file())
        .ok_or_else(|| missing("steam.exe is missing"))?;

    let args: Vec<OsString> = std::iter::once(exe.into_os_string()).chain(args.iter().map(OsString::from)).collect();
    let launch = |env| Launch { program: wine.to_path_buf(), args: args.clone(), env };
    if bottle.kind == Kind::CrossOver {
        let mut env = vec![("CX_BOTTLE", OsString::from(&bottle.name))];
        if let Some(dir) = bottle.prefix.parent() {
            env.push(("CX_BOTTLE_PATH", dir.into()));
        }
        return Ok(vec![launch(env)]);
    }

    // Wine's "fixme" notes would fill the log for as long as Steam runs.
    let mut base = vec![("WINEPREFIX", bottle.prefix.clone().into_os_string()), ("WINEDEBUG", "fixme-all".into())];
    if bottle.kind == Kind::App {
        if let Some(app) = super::app_around(&bottle.prefix) {
            // The libraries these apps ship for their own Wine.
            let mut libraries = app.join("Contents/Frameworks").into_os_string();
            libraries.push(":");
            libraries.push(app.join(APP_SHARED).join("wine/lib"));
            base.push(("DYLD_FALLBACK_LIBRARY_PATH", libraries));
        }
    }
    let sync: [&[&'static str]; 3] = [&["WINEMSYNC", "WINEESYNC"], &["WINEESYNC"], &[]];
    Ok(sync
        .iter()
        .map(|on| launch(base.iter().cloned().chain(on.iter().map(|key| (*key, "1".into()))).collect()))
        .collect())
}

/// Runs the bottle's Steam with `args`. Blocking, a few seconds at most.
/// `log` receives what Wine prints.
pub fn ask_steam(bottle: &Bottle, args: &[String], log: &Path) -> AppResult<()> {
    for launch in launches(bottle, args)? {
        log::info!("steam.exe {} in {} with {}", args.join(" "), bottle.label(), launch.program.display());
        let mut child = spawn(&launch, log)
            .map_err(|e| AppError::Wrapper(format!("Can't open Steam in {}: {e}", bottle.label())))?;
        match settle(&mut child, SETTLE) {
            Some(status) if !status.success() => {
                let said = std::fs::read(log).unwrap_or_default();
                if !refused_by_setting(&String::from_utf8_lossy(&said)) {
                    log::warn!("steam.exe ended with {status}, see {}", log.display());
                    return Ok(());
                }
            }
            _ => {
                // Collects the exit code when Steam closes, so that no
                // finished process is left behind.
                std::thread::spawn(move || child.wait());
                return Ok(());
            }
        }
    }
    Err(AppError::Wrapper(format!(
        "Steam in {} did not answer. Close it there and try again.",
        bottle.label()
    )))
}

/// Wine's words when the bottle runs with another thread setting.
fn refused_by_setting(said: &str) -> bool {
    said.lines().any(|line| line.contains("wineserver") && (line.contains("ESYNC") || line.contains("MSYNC")))
}

fn spawn(launch: &Launch, log: &Path) -> std::io::Result<Child> {
    if let Some(dir) = log.parent() {
        std::fs::create_dir_all(dir)?;
    }
    let mut command = Command::new(&launch.program);
    command
        .args(&launch.args)
        .envs(launch.env.iter().map(|(key, value)| (key, value)))
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        // A file, not a pipe: Steam outlives the launcher.
        .stderr(std::fs::File::create(log)?);
    #[cfg(unix)]
    std::os::unix::process::CommandExt::process_group(&mut command, 0);
    command.spawn()
}

/// The exit code when the program ends within `limit`.
fn settle(child: &mut Child, limit: Duration) -> Option<ExitStatus> {
    let end = Instant::now() + limit;
    while Instant::now() < end {
        if let Ok(Some(status)) = child.try_wait() {
            return Some(status);
        }
        std::thread::sleep(Duration::from_millis(50));
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_setting_mismatch_is_tried_again() {
        assert!(refused_by_setting(
            "x\nServer is running with WINEMSYNC but this process is not, please enable WINEMSYNC or restart wineserver.\n"
        ));
        assert!(refused_by_setting(
            "Failed to open esync shared memory file; make sure no stale wineserver instances are running without WINEESYNC."
        ));
        assert!(!refused_by_setting("wineserver: could not save registry"));
        assert!(!refused_by_setting(""));
    }
}
