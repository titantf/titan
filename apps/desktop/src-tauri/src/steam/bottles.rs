//! TF2 on a Mac: Valve ended the native version in 2024, so players run
//! Windows Steam inside a Wine app (CrossOver, Whisky, Sikarugir and other
//! Wineskin-style apps, or plain Wine). Each keeps a Windows drive in a folder,
//! its "bottle". This finds those folders, reads the Steam libraries in them
//! and asks the Steam inside to open a link or start the game.
//!
//! Scanned on macOS only, but built and tested on every OS.

mod run;

use std::path::{Component, Path, PathBuf};

pub use run::ask_steam;

/// Steam's folder on a bottle's C: drive, the usual one first.
const STEAM_DIRS: [&str; 2] = ["Program Files (x86)/Steam", "Program Files/Steam"];
/// Whisky, and the fork that took over when it stopped in 2025.
const WHISKY_IDS: [&str; 2] = ["com.isaacmarovitz.Whisky", "com.franke.Whisky"];
/// Where a Wine app keeps its bottle and its own Wine, under `Contents`.
const APP_SHARED: &str = "Contents/SharedSupport";

/// Where to look; fixed folders on a Mac, a temp folder in the tests.
#[derive(Debug, Clone)]
pub struct Places {
    pub home: PathBuf,
    /// Application folders, such as `/Applications`.
    pub apps: Vec<PathBuf>,
    /// Folders a package manager puts `wine` in.
    pub bins: Vec<PathBuf>,
}

impl Places {
    pub fn system() -> Option<Self> {
        let home = dirs::home_dir()?;
        Some(Self {
            apps: vec![PathBuf::from("/Applications"), home.join("Applications")],
            bins: vec![PathBuf::from("/opt/homebrew/bin"), PathBuf::from("/usr/local/bin")],
            home,
        })
    }

    fn crossover_bottles(&self) -> PathBuf {
        self.home.join("Library/Application Support/CrossOver/Bottles")
    }

    fn whisky_bottles(&self) -> impl Iterator<Item = PathBuf> + '_ {
        WHISKY_IDS
            .iter()
            .map(|id| self.home.join("Library/Containers").join(id).join("Bottles"))
    }

    /// The first bottles folder that exists: where the folder picker opens.
    /// macOS hides `~/Library` in it, so nobody finds the way there by hand.
    pub fn bottles_dir(&self) -> Option<PathBuf> {
        std::iter::once(self.crossover_bottles())
            .chain(self.whisky_bottles())
            .find(|dir| dir.is_dir())
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    CrossOver,
    Whisky,
    /// One app with its own Wine and bottle (Sikarugir, Kegworks, Wineskin,
    /// Porting Kit).
    App,
    Wine,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Bottle {
    pub kind: Kind,
    /// As the player sees it in that app.
    pub name: String,
    /// The folder with `drive_c` in it (Wine's "prefix").
    pub prefix: PathBuf,
    /// The Wine program that runs this bottle; none when its app is gone.
    pub wine: Option<PathBuf>,
}

impl Bottle {
    /// The bottle in `prefix`, when that folder is one.
    pub fn at(prefix: &Path, places: &Places) -> Option<Self> {
        if !prefix.join("drive_c").is_dir() {
            return None;
        }
        let folder = file_name(prefix);
        let (kind, name, wine) = if let Some(app) = app_around(prefix) {
            let shared = app.join(APP_SHARED);
            let stem = app.file_stem().unwrap_or_default().to_string_lossy().into_owned();
            (Kind::App, stem, first_file(["wine/bin/wine", "wine/bin/wine64"].map(|p| shared.join(p))))
        } else if prefix.join("cxbottle.conf").is_file() || prefix.starts_with(places.crossover_bottles()) {
            let apps = ["CrossOver.app", "CrossOver Preview.app"];
            let wine = in_apps(places, &apps, "Contents/SharedSupport/CrossOver/bin/wine");
            (Kind::CrossOver, folder, wine)
        } else if let Some(name) = whisky_name(prefix, places) {
            let support = places.home.join("Library/Application Support");
            let wine = first_file(WHISKY_IDS.map(|id| support.join(id).join("Libraries/Wine/bin/wine64")));
            (Kind::Whisky, name.unwrap_or(folder), wine)
        } else {
            let apps = ["Wine Stable.app", "Wine Staging.app", "Wine Devel.app"];
            let wine = in_apps(places, &apps, "Contents/Resources/wine/bin/wine")
                .or_else(|| first_file(places.bins.iter().map(|bin| bin.join("wine"))));
            (Kind::Wine, folder, wine)
        };
        Some(Self { kind, name, prefix: prefix.to_path_buf(), wine })
    }

    /// The bottle a folder is in, for one the player picked by hand.
    pub fn around(path: &Path, places: &Places) -> Option<Self> {
        let drive = path.ancestors().find(|p| file_name(p).eq_ignore_ascii_case("drive_c"))?;
        Self::at(drive.parent()?, places)
    }

    /// Steam's folder inside the bottle.
    pub fn steam_root(&self) -> Option<PathBuf> {
        STEAM_DIRS
            .iter()
            .map(|dir| self.prefix.join("drive_c").join(dir))
            .find(|dir| dir.join("steamapps").is_dir())
    }

    /// Where a Windows path of this bottle is on the Mac. Wine keeps a link
    /// for each drive letter in `dosdevices`.
    pub fn host_path(&self, windows: &str) -> Option<PathBuf> {
        let (drive, rest) = windows.split_once(':')?;
        let letter = drive.chars().next().filter(|c| drive.len() == 1 && c.is_ascii_alphabetic())?;
        let letter = letter.to_ascii_lowercase();
        let link = self.prefix.join("dosdevices").join(format!("{letter}:"));
        let root = match std::fs::canonicalize(link) {
            Ok(dir) => dir,
            Err(_) if letter == 'c' => self.prefix.join("drive_c"),
            Err(_) => return None,
        };
        let parts: PathBuf = rest.split(['\\', '/']).filter(|part| !part.is_empty()).collect();
        parts
            .components()
            .all(|part| matches!(part, Component::Normal(_)))
            .then(|| root.join(parts))
    }

    /// "CrossOver bottle “Steam”", for the screen.
    pub fn label(&self) -> String {
        match self.kind {
            Kind::CrossOver => format!("CrossOver bottle “{}”", self.name),
            Kind::Whisky => format!("Whisky bottle “{}”", self.name),
            Kind::App => format!("the app “{}”", self.name),
            Kind::Wine if self.name == ".wine" => "Wine".to_owned(),
            Kind::Wine => format!("Wine folder “{}”", self.name),
        }
    }
}

/// Every bottle with Steam in it: CrossOver, Whisky, Wine apps, plain Wine.
pub fn find(places: &Places) -> Vec<Bottle> {
    let mut prefixes = folders_in(&places.crossover_bottles());
    prefixes.extend(places.whisky_bottles().flat_map(|dir| folders_in(&dir)));
    prefixes.extend(places.apps.iter().flat_map(|dir| wine_apps(dir)));
    prefixes.extend(wine_folders(&places.home));
    prefixes
        .iter()
        .filter_map(|prefix| Bottle::at(prefix, places))
        .filter(|bottle| bottle.steam_root().is_some())
        .collect()
}

/// Plain Wine keeps its bottle where the player says: `~/.wine` when they say
/// nothing, else mostly another folder named after Wine or one in `~/Games`.
/// Other folders of the home are left alone; macOS asks before an app may look
/// into some of them.
fn wine_folders(home: &Path) -> Vec<PathBuf> {
    let mut found = vec![home.join(".wine")];
    let names = std::fs::read_dir(home).into_iter().flatten().flatten().map(|entry| entry.path());
    let mut named: Vec<PathBuf> = names
        .filter(|path| file_name(path).to_lowercase().contains("wine") && !found.contains(path))
        .collect();
    named.sort();
    found.extend(named);
    found.extend(folders_in(&home.join("Games")));
    found
}

/// The bottles of the Wine apps in an applications folder. They sit in it or
/// in a folder of their maker ("Sikarugir", "Porting Kit"); an app's own
/// insides are never walked.
fn wine_apps(dir: &Path) -> Vec<PathBuf> {
    let mut found = Vec::new();
    let mut walk = walkdir::WalkDir::new(dir).min_depth(1).max_depth(3).sort_by_file_name().into_iter();
    while let Some(entry) = walk.next() {
        let Ok(entry) = entry else { continue };
        if entry.file_type().is_dir() && entry.path().extension().is_some_and(|e| e == "app") {
            walk.skip_current_dir();
            let prefix = entry.path().join(APP_SHARED).join("prefix");
            if prefix.join("drive_c").is_dir() {
                found.push(prefix);
            }
        }
    }
    found
}

fn folders_in(dir: &Path) -> Vec<PathBuf> {
    let mut out: Vec<PathBuf> = std::fs::read_dir(dir)
        .map(|entries| entries.flatten().map(|e| e.path()).filter(|p| p.is_dir()).collect())
        .unwrap_or_default();
    out.sort();
    out
}

fn file_name(path: &Path) -> String {
    path.file_name().unwrap_or_default().to_string_lossy().into_owned()
}

/// `X.app` for `X.app/Contents/SharedSupport/prefix`.
fn app_around(prefix: &Path) -> Option<&Path> {
    let app = prefix.ancestors().nth(3)?;
    let is_app = app.extension().is_some_and(|e| e == "app") && prefix.starts_with(app.join(APP_SHARED));
    is_app.then_some(app)
}

/// Whisky names a bottle's folder by an id; the name is in `Metadata.plist`.
/// None: not one of its bottles. `Some(None)`: one without a readable name.
fn whisky_name(prefix: &Path, places: &Places) -> Option<Option<String>> {
    let metadata = std::fs::read_to_string(prefix.join("Metadata.plist")).ok();
    if metadata.is_none() && !places.whisky_bottles().any(|dir| prefix.starts_with(dir)) {
        return None;
    }
    Some(metadata.and_then(|plist| {
        let (_, after) = plist.split_once("<key>name</key>")?;
        let (name, _) = after.trim_start().strip_prefix("<string>")?.split_once("</string>")?;
        let name = name.replace("&lt;", "<").replace("&gt;", ">").replace("&amp;", "&");
        (!name.trim().is_empty()).then_some(name)
    }))
}

fn first_file(paths: impl IntoIterator<Item = PathBuf>) -> Option<PathBuf> {
    paths.into_iter().find(|path| path.is_file())
}

fn in_apps(places: &Places, names: &[&str], inside: &str) -> Option<PathBuf> {
    first_file(places.apps.iter().flat_map(|dir| names.iter().map(move |name| dir.join(name).join(inside))))
}

#[cfg(test)]
mod tests;
