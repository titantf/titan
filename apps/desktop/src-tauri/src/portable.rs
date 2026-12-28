//! Portable mode (#961, Windows): a file named `portable` next to the exe
//! keeps everything in a `data` folder beside it, so the launcher runs from
//! any folder or USB stick and leaves nothing on the PC:
//!
//! - settings, logs, backups and caches in `data\config`, `data\logs`,
//!   `data\data`, `data\cache`: every `app_*_dir` Tauri hands out
//!   ([`configure`]);
//! - the session in `data\data\session.bin`, sealed for this Windows user
//!   (`auth::store`), not in the Windows credential store;
//! - the WebView2 profile in `data\webview`: Tauri makes the local data
//!   folder for every webview, so that folder is `data\webview` too;
//! - no `titan-desktop://` registration unless the player turns it on in
//!   Settings: sign-in comes back over a loopback address (`auth::loopback`);
//! - no Windows notifications unless the player turns them on: Windows shows
//!   them only for an app with a key in the registry (`notices::toast`);
//! - updates replace the exe in place (`updater::portable`), the old one is
//!   removed at the next start.
//!
//! The zip on the downloads page is the same exe plus the marker file.

use std::path::{Path, PathBuf};
use std::sync::OnceLock;

use tauri::utils::config::{AppDirectoriesOverride, AppDirectoryOverrides};
use tauri::{Manager, Runtime};

/// The marker file next to the exe.
pub const MARKER: &str = "portable";
/// The folder next to the exe that holds everything.
pub const DATA_DIR: &str = "data";
/// Microsoft's page for the WebView2 runtime.
const WEBVIEW2_DOWNLOAD: &str = "https://developer.microsoft.com/microsoft-edge/webview2/";

static ROOT: OnceLock<Option<PathBuf>> = OnceLock::new();

/// The folders inside `data`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Folder {
    Config,
    Data,
    Logs,
    Cache,
    Webview,
}

impl Folder {
    pub const ALL: [Folder; 5] = [
        Folder::Config,
        Folder::Data,
        Folder::Logs,
        Folder::Cache,
        Folder::Webview,
    ];

    pub fn name(self) -> &'static str {
        match self {
            Folder::Config => "config",
            Folder::Data => "data",
            Folder::Logs => "logs",
            Folder::Cache => "cache",
            Folder::Webview => "webview",
        }
    }
}

/// The `app_*_dir` folders of a portable launcher, all inside `root`.
fn directory_overrides(root: &Path) -> AppDirectoryOverrides {
    let dir = |kind: Folder| Some(root.join(kind.name()));
    AppDirectoryOverrides {
        config: dir(Folder::Config),
        data: dir(Folder::Data),
        local_data: dir(Folder::Webview),
        cache: dir(Folder::Cache),
        log: dir(Folder::Logs),
    }
}

/// Before the builder: every folder Tauri hands out or makes itself
/// (`app_*_dir`, the log plugin's log folder, the local data folder it
/// creates for each webview) lands in `data`, not in AppData.
pub fn configure<R: Runtime>(context: &mut tauri::Context<R>) {
    if let Some(root) = root() {
        context.config_mut().app.app_directories_override =
            Some(AppDirectoriesOverride::Directories(directory_overrides(root)));
    }
}

/// `<exe folder>\data` when this is a portable launcher (Windows only).
pub fn root() -> Option<&'static Path> {
    ROOT.get_or_init(|| {
        if !cfg!(windows) {
            return None;
        }
        std::env::current_exe().ok().and_then(|exe| root_for(&exe))
    })
    .as_deref()
}

pub fn is_portable() -> bool {
    root().is_some()
}

/// The data folder of an exe at `exe`, when the marker sits next to it.
pub fn root_for(exe: &Path) -> Option<PathBuf> {
    let dir = exe.parent()?;
    dir.join(MARKER).is_file().then(|| dir.join(DATA_DIR))
}

/// A folder inside `data`, in portable mode.
pub fn folder(kind: Folder) -> Option<PathBuf> {
    root().map(|root| root.join(kind.name()))
}

/// Settings: `data\config`, or the app config folder.
pub fn config_dir<R: Runtime, M: Manager<R>>(app: &M) -> tauri::Result<PathBuf> {
    folder(Folder::Config).map_or_else(|| app.path().app_config_dir(), Ok)
}

/// Backups and other files of the app: `data\data`, or the app data folder.
pub fn data_dir<R: Runtime, M: Manager<R>>(app: &M) -> tauri::Result<PathBuf> {
    folder(Folder::Data).map_or_else(|| app.path().app_data_dir(), Ok)
}

/// Logs: `data\logs`, or the app log folder.
pub fn log_dir<R: Runtime, M: Manager<R>>(app: &M) -> tauri::Result<PathBuf> {
    folder(Folder::Logs).map_or_else(|| app.path().app_log_dir(), Ok)
}

/// Where an in-place update leaves the exe it replaced.
pub fn old_exe(exe: &Path) -> PathBuf {
    let mut name = exe.as_os_str().to_owned();
    name.push(".old");
    PathBuf::from(name)
}

/// Runs first in `run()`. In portable mode: makes the folders and checks that
/// they can be written, points WebView2 at `data\webview`, checks that
/// WebView2 is installed, and removes the exe an update left behind. False
/// when the launcher must not start; the player was told why.
pub fn prepare() -> bool {
    let Some(root) = root() else {
        return true;
    };
    if let Err(e) = make_folders(root) {
        alert(&format!(
            "Titan Launcher can't write to its folder:\n{}\n\n{e}\n\nMove the Titan Launcher folder somewhere you can write to (not Program Files or a read-only drive) and start it again.",
            root.display()
        ));
        return false;
    }
    // Read by WebView2 when the window opens; it takes the place of the
    // AppData folder Tauri would give it.
    std::env::set_var("WEBVIEW2_USER_DATA_FOLDER", root.join(Folder::Webview.name()));
    remove_old_exe();
    if !webview_installed() {
        // The installer would fetch it; the zip can't, and opening a
        // browser from here would be one more thing to trust.
        alert(&format!(
            "Titan Launcher needs Microsoft Edge WebView2, which isn't installed on this PC.\n\nGet the Evergreen runtime at {WEBVIEW2_DOWNLOAD} and start Titan Launcher again."
        ));
        return false;
    }
    true
}

fn make_folders(root: &Path) -> std::io::Result<()> {
    for kind in Folder::ALL {
        std::fs::create_dir_all(root.join(kind.name()))?;
    }
    let probe = root.join(".write-test");
    std::fs::write(&probe, b"ok")?;
    std::fs::remove_file(&probe)
}

/// The exe an update replaced may still be closing: a few tries, off the
/// main thread.
fn remove_old_exe() {
    let Ok(exe) = std::env::current_exe() else {
        return;
    };
    let old = old_exe(&exe);
    if !old.exists() {
        return;
    }
    std::thread::spawn(move || {
        for _ in 0..20 {
            match std::fs::remove_file(&old) {
                Ok(()) => return,
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => return,
                Err(_) => std::thread::sleep(std::time::Duration::from_secs(1)),
            }
        }
        log::warn!("cannot remove {} (the exe before the update)", old.display());
    });
}

fn webview_installed() -> bool {
    tauri::webview_version().is_ok()
}

/// Registers the `titan-desktop://` link at start and when the setting
/// changes. An installed launcher always has it; a portable one only when
/// the player turned it on, and turning it off removes this exe's entry
/// (never another launcher's).
#[cfg(any(windows, target_os = "linux"))]
pub fn sync_link<R: Runtime>(app: &tauri::AppHandle<R>, link_handler: bool) {
    use tauri_plugin_deep_link::DeepLinkExt;

    if is_portable() && !link_handler {
        remove_own_link();
        return;
    }
    if let Err(e) = app.deep_link().register_all() {
        log::warn!("deep link registration failed: {e}");
    }
}

#[cfg(not(any(windows, target_os = "linux")))]
pub fn sync_link<R: Runtime>(_app: &tauri::AppHandle<R>, _link_handler: bool) {}

/// The command the deep-link plugin registers for `exe`.
#[cfg(any(windows, test))]
fn link_command(exe: &Path) -> String {
    let exe = exe.display().to_string();
    let exe = exe.strip_prefix(r"\\?\").unwrap_or(&exe);
    format!("\"{exe}\" \"%1\"")
}

/// Removes `HKCU\Software\Classes\titan-desktop` when it opens this exe.
/// Not the plugin's `unregister`: it deletes the machine-wide key first,
/// which fails without admin rights before it reaches the player's own.
#[cfg(windows)]
fn remove_own_link() {
    use winreg::enums::HKEY_CURRENT_USER;
    use winreg::RegKey;

    let Ok(exe) = std::env::current_exe() else {
        return;
    };
    let path = format!(r"Software\Classes\{}", crate::auth::DEEP_LINK_SCHEME);
    let classes = RegKey::predef(HKEY_CURRENT_USER);
    let command = classes
        .open_subkey(format!(r"{path}\shell\open\command"))
        .and_then(|key| key.get_value::<String, _>(""));
    let Ok(command) = command else {
        return;
    };
    if !command.eq_ignore_ascii_case(&link_command(&exe)) {
        return;
    }
    if let Err(e) = classes.delete_subkey_all(&path) {
        log::warn!("cannot remove the {path} link: {e}");
    }
}

#[cfg(target_os = "linux")]
fn remove_own_link() {}

/// A message of its own, for when the launcher has no window.
#[cfg(windows)]
pub fn alert(text: &str) {
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        MessageBoxW, MB_ICONWARNING, MB_OK, MB_SETFOREGROUND, MB_TOPMOST,
    };

    let wide = |s: &str| s.encode_utf16().chain(std::iter::once(0)).collect::<Vec<u16>>();
    let text = wide(text);
    let title = wide("Titan Launcher");
    let style = MB_OK | MB_ICONWARNING | MB_SETFOREGROUND | MB_TOPMOST;
    // SAFETY: both strings end in a zero and outlive the call; no owner window.
    unsafe {
        MessageBoxW(std::ptr::null_mut(), text.as_ptr(), title.as_ptr(), style);
    }
}

#[cfg(not(windows))]
pub fn alert(text: &str) {
    eprintln!("{text}");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_marker_next_to_the_exe_makes_it_portable() {
        let dir = tempfile::tempdir().expect("tempdir");
        let exe = dir.path().join("Titan Launcher.exe");
        std::fs::write(&exe, b"MZ").expect("exe");
        assert_eq!(root_for(&exe), None);
        std::fs::write(dir.path().join(MARKER), b"").expect("marker");
        assert_eq!(root_for(&exe), Some(dir.path().join(DATA_DIR)));
        // A folder named like the marker is not one.
        let other = tempfile::tempdir().expect("tempdir");
        std::fs::create_dir(other.path().join(MARKER)).expect("dir");
        assert_eq!(root_for(&other.path().join("x.exe")), None);
    }

    #[test]
    fn folders_and_the_old_exe() {
        let names: Vec<_> = Folder::ALL.iter().map(|f| f.name()).collect();
        assert_eq!(names, ["config", "data", "logs", "cache", "webview"]);
        assert_eq!(
            old_exe(Path::new("E:/Titan/Titan Launcher.exe")),
            PathBuf::from("E:/Titan/Titan Launcher.exe.old")
        );
    }

    #[test]
    fn folders_can_be_made_and_written() {
        let dir = tempfile::tempdir().expect("tempdir");
        let root = dir.path().join(DATA_DIR);
        make_folders(&root).expect("folders");
        for kind in Folder::ALL {
            assert!(root.join(kind.name()).is_dir());
        }
        assert!(!root.join(".write-test").exists());
    }

    #[test]
    fn every_app_folder_is_inside_data() {
        let root = Path::new("E:/Titan/data");
        let dirs = directory_overrides(root);
        assert_eq!(dirs.config, Some(root.join("config")));
        assert_eq!(dirs.data, Some(root.join("data")));
        assert_eq!(dirs.local_data, Some(root.join("webview")));
        assert_eq!(dirs.cache, Some(root.join("cache")));
        assert_eq!(dirs.log, Some(root.join("logs")));
    }

    #[test]
    fn the_link_command_is_the_plugins() {
        assert_eq!(
            link_command(Path::new(r"\\?\E:\Titan\Titan Launcher.exe")),
            r#""E:\Titan\Titan Launcher.exe" "%1""#
        );
    }

    #[test]
    fn installed_launchers_are_not_portable_in_tests() {
        // The test binary has no marker next to it.
        assert!(!is_portable());
    }
}
