//! Steam install + library discovery on Windows, Linux and macOS.

pub mod bottles;
pub mod running;
pub mod vdf;

use std::path::{Path, PathBuf};

use bottles::{Bottle, Places};
use serde::Serialize;

pub const TF2_APP_ID: &str = "440";
const TF2_DEFAULT_INSTALL_DIR: &str = "Team Fortress 2";

/// Where Steam keeps its root on this OS, most specific first.
pub fn candidate_steam_roots() -> Vec<PathBuf> {
    let mut roots = Vec::new();
    platform_roots(&mut roots);
    dedupe_existing(roots)
}

#[cfg(target_os = "windows")]
fn platform_roots(roots: &mut Vec<PathBuf>) {
    use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE};
    use winreg::RegKey;

    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    if let Ok(key) = hkcu.open_subkey(r"Software\Valve\Steam") {
        if let Ok(path) = key.get_value::<String, _>("SteamPath") {
            roots.push(PathBuf::from(path.replace('/', "\\")));
        }
    }
    let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);
    for sub in [r"SOFTWARE\WOW6432Node\Valve\Steam", r"SOFTWARE\Valve\Steam"] {
        if let Ok(key) = hklm.open_subkey(sub) {
            if let Ok(path) = key.get_value::<String, _>("InstallPath") {
                roots.push(PathBuf::from(path));
            }
        }
    }
    for var in ["ProgramFiles(x86)", "ProgramFiles"] {
        if let Some(base) = std::env::var_os(var) {
            roots.push(PathBuf::from(base).join("Steam"));
        }
    }
}

/// The `steam.exe` this player's Steam runs from, as Steam itself notes it.
#[cfg(target_os = "windows")]
pub fn program() -> Option<PathBuf> {
    use winreg::enums::HKEY_CURRENT_USER;
    use winreg::RegKey;

    let noted = RegKey::predef(HKEY_CURRENT_USER)
        .open_subkey(r"Software\Valve\Steam")
        .and_then(|key| key.get_value::<String, _>("SteamExe"))
        .ok()
        .map(|path| PathBuf::from(path.replace('/', "\\")));
    let mut roots = Vec::new();
    platform_roots(&mut roots);
    noted.into_iter().chain(roots.into_iter().map(|root| root.join("steam.exe"))).find(|path| path.is_file())
}

#[cfg(target_os = "linux")]
fn platform_roots(roots: &mut Vec<PathBuf>) {
    if let Some(home) = dirs::home_dir() {
        roots.push(home.join(".steam/steam"));
        roots.push(home.join(".steam/root"));
        roots.push(home.join(".local/share/Steam"));
        // Flatpak and Snap sandboxes.
        roots.push(home.join(".var/app/com.valvesoftware.Steam/.local/share/Steam"));
        roots.push(home.join("snap/steam/common/.local/share/Steam"));
    }
    if let Some(data) = dirs::data_dir() {
        roots.push(data.join("Steam"));
    }
}

#[cfg(target_os = "macos")]
fn platform_roots(roots: &mut Vec<PathBuf>) {
    if let Some(home) = dirs::home_dir() {
        roots.push(home.join("Library/Application Support/Steam"));
    }
}

#[cfg(not(any(target_os = "windows", target_os = "linux", target_os = "macos")))]
fn platform_roots(_roots: &mut Vec<PathBuf>) {}

/// The folder itself, behind links and in its own upper and lower case.
fn resolved(path: PathBuf) -> PathBuf {
    std::fs::canonicalize(&path).map(strip_verbatim).unwrap_or(path)
}

/// Keeps existing directories that look like Steam, resolving symlinks
/// (`~/.steam/steam` usually points at `~/.local/share/Steam`).
fn dedupe_existing(paths: Vec<PathBuf>) -> Vec<PathBuf> {
    let mut out: Vec<PathBuf> = Vec::new();
    for path in paths {
        if !path.join("steamapps").is_dir() {
            continue;
        }
        let resolved = resolved(path);
        if !out.iter().any(|p| same_path(p, &resolved)) {
            out.push(resolved);
        }
    }
    out
}

/// `canonicalize` returns verbatim paths on Windows (`\\?\C:\…`,
/// `\\?\UNC\server\share`); turn them back into ordinary paths so they
/// compare equal to `libraryfolders.vdf` entries and display normally.
pub fn strip_verbatim(path: PathBuf) -> PathBuf {
    let text = path.to_string_lossy();
    if let Some(rest) = text.strip_prefix(r"\\?\UNC\") {
        return PathBuf::from(format!(r"\\{rest}"));
    }
    match text.strip_prefix(r"\\?\") {
        // Only drive paths (`C:\…`); other verbatim forms keep their prefix.
        Some(rest) if rest.as_bytes().get(1) == Some(&b':') => PathBuf::from(rest),
        _ => path,
    }
}

/// Compares paths ignoring a verbatim prefix, trailing separators and (on
/// Windows) case and separator style.
fn same_path(a: &Path, b: &Path) -> bool {
    let norm = |p: &Path| {
        let text = strip_verbatim(p.to_path_buf()).to_string_lossy().into_owned();
        let text = if cfg!(windows) {
            text.replace('/', "\\").to_lowercase()
        } else {
            text
        };
        text.trim_end_matches(['/', '\\']).to_owned()
    };
    norm(a) == norm(b)
}

/// A Steam library and whether its manifest lists TF2.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Library {
    pub path: PathBuf,
    pub has_tf2: bool,
}

/// Parses `steamapps/libraryfolders.vdf` (new format with `path`/`apps`
/// objects, or the legacy `"1" "D:\\Lib"` format).
pub fn parse_library_folders(src: &str) -> Vec<Library> {
    let Ok(root) = vdf::parse(src) else {
        return Vec::new();
    };
    let Some(folders) = root.get("libraryfolders") else {
        return Vec::new();
    };
    folders
        .entries()
        .iter()
        .filter(|(key, _)| key.chars().all(|c| c.is_ascii_digit()))
        .filter_map(|(_, value)| match value {
            vdf::Vdf::Str(path) => Some(Library {
                path: PathBuf::from(path),
                has_tf2: false,
            }),
            obj @ vdf::Vdf::Obj(_) => obj.get("path").and_then(vdf::Vdf::as_str).map(|path| Library {
                path: PathBuf::from(path),
                has_tf2: obj.path(&["apps", TF2_APP_ID]).is_some(),
            }),
        })
        .collect()
}

/// `installdir` from `appmanifest_440.acf`.
pub fn parse_install_dir(acf: &str) -> Option<String> {
    vdf::parse(acf)
        .ok()?
        .path(&["AppState", "installdir"])
        .and_then(vdf::Vdf::as_str)
        .filter(|dir| !dir.is_empty() && !dir.contains(['/', '\\']) && dir != &"..")
        .map(str::to_owned)
}

/// All libraries of a Steam root (the root itself is always one).
pub fn libraries(steam_root: &Path) -> Vec<Library> {
    libraries_at(steam_root, |path| Some(strip_verbatim(path)))
}

/// `host` says where a path from Steam's own list is on this computer: in a
/// bottle Steam writes Windows paths.
fn libraries_at(steam_root: &Path, host: impl Fn(PathBuf) -> Option<PathBuf>) -> Vec<Library> {
    let mut libs: Vec<Library> = std::fs::read_to_string(steam_root.join("steamapps/libraryfolders.vdf"))
        .map(|src| parse_library_folders(&src))
        .unwrap_or_default()
        .into_iter()
        .filter_map(|l| Some(Library { path: host(l.path)?, has_tf2: l.has_tf2 }))
        .collect();
    if !libs.iter().any(|l| same_path(&l.path, steam_root)) {
        libs.insert(
            0,
            Library {
                path: steam_root.to_path_buf(),
                has_tf2: false,
            },
        );
    }
    libs.retain(|l| l.path.join("steamapps").is_dir());
    libs
}

/// TF2 game root inside a library, when its app manifest or folder exists.
pub fn tf2_in_library(library: &Path) -> Option<PathBuf> {
    let steamapps = library.join("steamapps");
    let install_dir = std::fs::read_to_string(steamapps.join(format!("appmanifest_{TF2_APP_ID}.acf")))
        .ok()
        .and_then(|acf| parse_install_dir(&acf))
        .unwrap_or_else(|| TF2_DEFAULT_INSTALL_DIR.to_owned());
    let game = steamapps.join("common").join(install_dir);
    game.join("tf").is_dir().then_some(game)
}

/// A TF2 install, and on a Mac the bottle whose Steam has it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Found {
    pub path: PathBuf,
    pub bottle: Option<Bottle>,
    /// Steam's own list says TF2 is in this library.
    listed: bool,
}

#[derive(Debug, Clone, Default)]
pub struct SteamScan {
    pub steam_roots: Vec<PathBuf>,
    pub libraries: Vec<Library>,
    /// Every TF2 install found (first = preferred).
    pub tf2_candidates: Vec<Found>,
}

impl SteamScan {
    /// Adds one Steam's libraries and its TF2.
    fn add(&mut self, root: PathBuf, libraries: Vec<Library>, bottle: Option<&Bottle>) {
        for lib in libraries {
            if self.libraries.iter().any(|l| same_path(&l.path, &lib.path)) {
                continue;
            }
            if let Some(path) = tf2_in_library(&lib.path) {
                if !self.tf2_candidates.iter().any(|f| same_path(&f.path, &path)) {
                    self.tf2_candidates.push(Found { path, bottle: bottle.cloned(), listed: lib.has_tf2 });
                }
            }
            self.libraries.push(lib);
        }
        self.steam_roots.push(root);
        // Bottles first: a TF2 that a Mac's native Steam still has no longer
        // starts. Then the libraries whose list names TF2.
        self.tf2_candidates.sort_by_key(|f| (f.bottle.is_none(), !f.listed));
    }

    /// The bottle a TF2 folder belongs to.
    pub fn bottle_of(&self, game_dir: &Path) -> Option<&Bottle> {
        self.tf2_candidates
            .iter()
            .find(|f| same_path(&f.path, game_dir))
            .and_then(|f| f.bottle.as_ref())
    }
}

/// Full blocking scan (call via `spawn_blocking`).
pub fn scan() -> SteamScan {
    let mut scan = match Places::system() {
        Some(places) if cfg!(target_os = "macos") => scan_bottles(&places),
        _ => SteamScan::default(),
    };
    for root in candidate_steam_roots() {
        let libraries = libraries(&root);
        scan.add(root, libraries, None);
    }
    scan
}

/// The Steams inside Wine bottles.
pub fn scan_bottles(places: &Places) -> SteamScan {
    let mut scan = SteamScan::default();
    for bottle in bottles::find(places) {
        if let Some(root) = bottle.steam_root().map(resolved) {
            let libraries = libraries_at(&root, |path| bottle.host_path(&path.to_string_lossy()).map(resolved));
            scan.add(root, libraries, Some(&bottle));
        }
    }
    scan
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn verbatim_paths_compare_equal() {
        assert_eq!(
            strip_verbatim(PathBuf::from(r"\\?\C:\Program Files (x86)\Steam")),
            PathBuf::from(r"C:\Program Files (x86)\Steam")
        );
        assert_eq!(
            strip_verbatim(PathBuf::from(r"\\?\UNC\nas\games")),
            PathBuf::from(r"\\nas\games")
        );
        assert_eq!(strip_verbatim(PathBuf::from("/home/a/Steam")), PathBuf::from("/home/a/Steam"));
        assert!(same_path(
            Path::new(r"\\?\C:\Steam"),
            Path::new(r"C:\Steam")
        ));
        assert!(same_path(Path::new("/a/Steam/"), Path::new("/a/Steam")));
        assert!(!same_path(Path::new("/a/Steam"), Path::new("/a/Steam2")));
    }

    #[cfg(windows)]
    #[test]
    fn windows_paths_compare_case_and_separator_insensitively() {
        assert!(same_path(Path::new(r"C:\Program Files (x86)\Steam"), Path::new("c:/program files (x86)/steam/")));
        assert!(same_path(Path::new(r"\\?\D:\SteamLibrary"), Path::new(r"d:\steamlibrary\")));
        assert!(!same_path(Path::new(r"C:\Steam"), Path::new(r"D:\Steam")));
    }

    #[cfg(not(windows))]
    #[test]
    fn unix_paths_are_case_sensitive() {
        assert!(!same_path(Path::new("/home/a/Steam"), Path::new("/home/a/steam")));
    }

    #[test]
    fn library_folders_new_and_legacy_formats() {
        let new = r#""libraryfolders" { "contentstatsid" "1" "0" { "path" "/home/u/.local/share/Steam" "apps" { "570" "1" } } "1" { "path" "/mnt/games" "apps" { "440" "2" } } }"#;
        let libs = parse_library_folders(new);
        assert_eq!(libs.len(), 2);
        assert!(!libs[0].has_tf2);
        assert!(libs[1].has_tf2);
        assert_eq!(libs[1].path, PathBuf::from("/mnt/games"));

        let legacy = r#""LibraryFolders" { "TimeNextStatsReport" "1" "ContentStatsID" "2" "1" "D:\\Games\\Steam" }"#;
        let libs = parse_library_folders(legacy);
        assert_eq!(libs.len(), 1);
        assert_eq!(libs[0].path, PathBuf::from("D:\\Games\\Steam"));
        assert!(parse_library_folders("garbage {").is_empty());
    }

    #[test]
    fn install_dir_from_acf() {
        let acf = r#""AppState" { "appid" "440" "installdir" "Team Fortress 2" }"#;
        assert_eq!(parse_install_dir(acf).as_deref(), Some("Team Fortress 2"));
        assert_eq!(parse_install_dir(r#""AppState" { "installdir" "../evil" }"#), None);
    }

    #[test]
    fn finds_tf2_in_fake_library() {
        let dir = tempfile::tempdir().expect("tempdir");
        let lib = dir.path();
        let game = lib.join("steamapps/common/TF2 Custom");
        std::fs::create_dir_all(game.join("tf")).expect("mkdir");
        std::fs::write(
            lib.join("steamapps/appmanifest_440.acf"),
            r#""AppState" { "installdir" "TF2 Custom" }"#,
        )
        .expect("write");
        assert_eq!(tf2_in_library(lib), Some(game));
        let libs = libraries(lib);
        assert_eq!(libs.len(), 1);
    }
}
