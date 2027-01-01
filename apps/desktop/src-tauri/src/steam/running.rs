//! Whether TF2 is running, as Steam itself notes it: in the registry on
//! Windows, in `registry.vdf` on Linux. The game's process is never looked at
//! or touched here, so nothing can look odd to an anti-cheat.

use crate::error::{AppError, AppResult};

#[cfg(any(target_os = "windows", target_os = "linux", test))]
const TF2: u32 = 440;

/// Whether Steam keeps such a note here at all. Without one nobody hears when
/// TF2 opens or closes.
pub const NOTED: bool = cfg!(any(target_os = "windows", target_os = "linux"));

/// [`tf2_running`], or what a test says instead.
pub type Running = fn() -> Option<bool>;

/// HUD files only change while TF2 is closed. When Steam doesn't say, the
/// player is asked to close it (the window in the app), not stopped.
pub fn check_closed(running: Running) -> AppResult<()> {
    if running() == Some(true) {
        Err(AppError::GameRunning)
    } else {
        Ok(())
    }
}

/// `None` when Steam keeps no such note here (macOS, or Steam never ran).
/// After a crash the note can be stale until Steam starts again.
pub fn tf2_running() -> Option<bool> {
    note()
}

/// `running`: the app Steam says is running. `flag`: TF2's own entry.
/// `steam`: Steam's process number, 0 once it has closed.
#[cfg(any(target_os = "windows", target_os = "linux", test))]
fn says(running: Option<u32>, flag: Option<u32>, steam: Option<u32>) -> Option<bool> {
    if running.is_none() && flag.is_none() {
        return None;
    }
    Some(steam != Some(0) && (running == Some(TF2) || flag == Some(1)))
}

#[cfg(target_os = "windows")]
fn note() -> Option<bool> {
    use winreg::enums::HKEY_CURRENT_USER;
    use winreg::RegKey;

    let steam = RegKey::predef(HKEY_CURRENT_USER)
        .open_subkey(r"Software\Valve\Steam")
        .ok()?;
    let number = |sub: &str, value: &str| {
        steam
            .open_subkey(sub)
            .ok()
            .and_then(|key| key.get_value::<u32, _>(value).ok())
    };
    says(
        steam.get_value("RunningAppID").ok(),
        number(&format!(r"Apps\{TF2}"), "Running"),
        number("ActiveProcess", "pid"),
    )
}

#[cfg(target_os = "linux")]
fn note() -> Option<bool> {
    let home = dirs::home_dir()?;
    [
        ".steam/registry.vdf",
        ".var/app/com.valvesoftware.Steam/.steam/registry.vdf",
        "snap/steam/common/.steam/registry.vdf",
    ]
    .iter()
    .filter_map(|file| std::fs::read_to_string(home.join(file)).ok())
    .filter_map(|src| parse(&src))
    .reduce(|a, b| a || b)
}

#[cfg(not(any(target_os = "windows", target_os = "linux")))]
fn note() -> Option<bool> {
    None
}

#[cfg(any(target_os = "linux", test))]
fn parse(src: &str) -> Option<bool> {
    let root = super::vdf::parse(src).ok()?;
    let steam = root.path(&["Registry", "HKCU", "Software", "Valve", "Steam"])?;
    let number = |keys: &[&str]| steam.path(keys)?.as_str()?.parse().ok();
    let app = TF2.to_string();
    says(
        number(&["RunningAppID"]),
        number(&["Apps", app.as_str(), "Running"]),
        None,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn steam_says_whether_tf2_runs() {
        assert_eq!(says(Some(440), None, Some(7)), Some(true));
        assert_eq!(says(Some(0), Some(1), Some(7)), Some(true));
        assert_eq!(says(Some(0), Some(0), Some(7)), Some(false));
        assert_eq!(says(Some(570), None, None), Some(false), "another game");
        assert_eq!(says(Some(440), Some(1), Some(0)), Some(false), "Steam closed");
        assert_eq!(says(None, None, Some(7)), None);
    }

    #[test]
    fn reads_registry_vdf() {
        let file = |running: &str| {
            format!(
                r#""Registry" {{ "HKCU" {{ "Software" {{ "Valve" {{ "Steam" {{
                    "language" "english"
                    "apps" {{ "440" {{ "installed" "1" "Running" "{running}" }} }}
                }} }} }} }} }}"#
            )
        };
        assert_eq!(parse(&file("1")), Some(true));
        assert_eq!(parse(&file("0")), Some(false));
        assert_eq!(parse(r#""Registry" { "HKCU" { } }"#), None);
    }
}
