//! Finds the mod inside an archive. Authors pack them in every way: the game
//! folders at the top, inside one or more folders, as VPKs, several looks next
//! to each other, or a bare map. Each place that holds game folders is one
//! [`Part`]; with more than one the player picks.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};

use super::archive::Item;
use crate::error::{AppError, AppResult};
use crate::tf2::is_reserved_device_name;

/// Folders TF2 reads inside a folder of `tf/custom`.
const GAME_DIRS: [&str; 11] = [
    "materials", "models", "sound", "resource", "scripts", "particles", "cfg", "maps", "media", "expressions", "scenes",
];
/// Server plugins live under `addons/<one of these>`; they are no mods.
const SERVER_DIRS: [&str; 5] = ["sourcemod", "metamod", "source-python", "eventscripts", "stripper"];
/// Files that say something about a mod but change nothing in the game.
const TEXTS: [&str; 4] = ["txt", "md", "png", "jpg"];
/// Longest path inside the mod's folder.
const MAX_PATH: usize = 200;

/// Something in the archive that can be installed by itself.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Part {
    /// Its folder or VPK in the archive; empty for the archive's top.
    pub id: String,
    pub name: String,
    pub files: Vec<Placed>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Placed {
    /// Where it goes inside the mod's folder.
    pub path: String,
    /// Its index in the unpacked items.
    pub item: usize,
    /// It can change the player's settings and keys.
    pub config: bool,
}

fn extension(path: &str) -> &str {
    path.rsplit('/').next().and_then(|name| name.rsplit_once('.')).map_or("", |(_, ext)| ext)
}

/// A name that every system can hold.
fn is_safe(path: &str) -> bool {
    path.len() <= MAX_PATH
        && path.split('/').all(|part| {
            !part.is_empty()
                && !part.starts_with('.')
                && !part.ends_with(['.', ' '])
                && !is_reserved_device_name(part)
                && !part.chars().any(|c| c.is_control() || "<>:\"|?*\\".contains(c))
        })
}

/// Where a [`Placed`] file goes in `base`: every name that [`parts`] lets
/// through, with the brackets and quotes authors use.
pub fn join(base: &Path, path: &str) -> AppResult<PathBuf> {
    if !is_safe(path) {
        return Err(AppError::UnsafePath(path.to_owned()));
    }
    Ok(path.split('/').fold(base.to_path_buf(), |dir, part| dir.join(part)))
}

pub fn is_config(path: &str) -> bool {
    let lower = path.to_lowercase();
    lower.starts_with("cfg/") || matches!(extension(&lower), "cfg" | "rc")
}

/// The index of the game folder in `parts`, the lowercase folders of a path.
fn game_dir(parts: &[String]) -> Option<usize> {
    let first = parts.iter().position(|part| GAME_DIRS.contains(&part.as_str()))?;
    let server = parts[..first]
        .windows(2)
        .any(|pair| pair[0] == "addons" && SERVER_DIRS.contains(&pair[1].as_str()));
    if server {
        return None;
    }
    // Folders like `Sounds pack/sound/sound/ui` or `Maps/materials`: the
    // first one is only the author's own folder.
    let next = parts.get(first + 1).map_or("", String::as_str);
    let deeper = match parts[first].as_str() {
        "materials" => next == "materials",
        _ => ["materials", "models", "sound", "particles"].contains(&next),
    };
    Some(if deeper { first + 1 } else { first })
}

/// Where a file that is not in a game folder goes, if TF2 has one place for it.
fn loose(name: &str) -> Option<String> {
    let lower = name.to_lowercase();
    match extension(&lower) {
        "bsp" | "nav" => Some(format!("maps/{name}")),
        _ if matches!(lower.as_str(), "hitsound.wav" | "killsound.wav") => Some(format!("sound/ui/{lower}")),
        _ => None,
    }
}

/// The folder an item's mod starts in, and its path from there.
fn spot(item: &Item) -> Option<(String, String)> {
    let start = item.vpk.map_or(0, |len| len + 1);
    let inner = item.path.get(start..)?;
    let parts: Vec<&str> = inner.split('/').collect();
    let (name, dirs) = parts.split_last()?;
    let lower: Vec<String> = dirs.iter().map(|part| part.to_lowercase()).collect();
    let outer = item.vpk.and_then(|len| item.path.get(..len));
    let root = |dirs: &[&str]| outer.into_iter().chain(dirs.iter().copied()).collect::<Vec<_>>().join("/");
    match game_dir(&lower) {
        Some(at) => {
            let mut path = vec![lower[at].as_str()];
            path.extend(&parts[at + 1..]);
            Some((root(&dirs[..at]), path.join("/")))
        }
        None if lower.iter().any(|part| part == "addons") => None,
        None => Some((root(dirs), loose(name)?)),
    }
}

/// `path` from inside `root`, ignoring case.
fn inside<'a>(path: &'a str, root: &str) -> Option<&'a str> {
    if root.is_empty() {
        return Some(path);
    }
    let head = path.get(..root.len())?;
    (head.to_lowercase() == root).then(|| path[root.len()..].strip_prefix('/')).flatten()
}

fn is_hud(part: &Part, info: &HashSet<String>) -> bool {
    let key = part.id.to_lowercase();
    let file = if key.is_empty() { "info.vdf".to_owned() } else { format!("{key}/info.vdf") };
    let resource = |p: &Placed| p.path.starts_with("resource/");
    part.files.iter().any(|p| {
        let lower = p.path.to_lowercase();
        lower == "resource/clientscheme.res" || lower == "scripts/hudlayout.res"
    }) || (info.contains(&file) && part.files.iter().any(resource))
}

/// All that can be installed from `items`, in the archive's order.
/// `archive`: the file's name, for a mod that is at its top.
pub fn parts(items: &[Item], archive: &str) -> Vec<Part> {
    let mut found: Vec<Part> = Vec::new();
    let mut index: HashMap<String, usize> = HashMap::new();
    for (i, item) in items.iter().enumerate() {
        let Some((root, path)) = spot(item) else { continue };
        let at = *index.entry(root.to_lowercase()).or_insert_with(|| {
            found.push(Part { id: root, name: String::new(), files: Vec::new() });
            found.len() - 1
        });
        found[at].files.push(Placed { config: is_config(&path), path, item: i });
    }
    let found = with_whole_huds(found, items);
    let mut out: Vec<Part> = Vec::new();
    let mut seen = HashSet::new();
    for mut part in found {
        part.files = tidy(part.files);
        // Often the same mod is in there as a folder and as a VPK.
        let mut same: Vec<(String, &str)> = part
            .files
            .iter()
            .map(|p| (p.path.to_lowercase(), items[p.item].sha256.as_str()))
            .collect();
        same.sort();
        if part.files.iter().any(is_content) && seen.insert(same) {
            out.push(part);
        }
    }
    name_parts(&mut out, archive);
    out
}

/// A HUD is its whole folder: the options and looks its author put below it
/// belong to it, also where they have game folders of their own.
fn with_whole_huds(found: Vec<Part>, items: &[Item]) -> Vec<Part> {
    let info: HashSet<String> = items
        .iter()
        .map(|item| item.path.to_lowercase())
        .filter(|path| path == "info.vdf" || path.ends_with("/info.vdf"))
        .collect();
    let vpk_of = |item: &Item| item.vpk.map(|len| item.path[..len].to_lowercase());
    let mut huds: Vec<(String, Option<String>)> = found
        .iter()
        .filter(|part| is_hud(part, &info))
        .filter_map(|part| Some((part.id.to_lowercase(), vpk_of(&items[part.files.first()?.item]))))
        .collect();
    huds.sort();
    // Only the outermost ones.
    let all = huds.clone();
    huds.retain(|(id, vpk)| !all.iter().any(|(other, v)| other != id && v == vpk && inside(id, other).is_some()));
    let owner = |item: &Item| {
        let vpk = vpk_of(item);
        huds.iter()
            .find(|(id, v)| *v == vpk && inside(&item.path, id).is_some())
            .map(|(id, _)| id.as_str())
    };
    let mut out = Vec::new();
    for mut part in found {
        let key = part.id.to_lowercase();
        if huds.iter().any(|(id, _)| *id == key) {
            part.files = items
                .iter()
                .enumerate()
                .filter(|(_, item)| owner(item) == Some(key.as_str()))
                .filter_map(|(i, item)| {
                    let path = lower_top(inside(&item.path, &key)?);
                    Some(Placed { config: is_config(&path), path, item: i })
                })
                .collect();
        } else {
            part.files.retain(|p| owner(&items[p.item]).is_none());
        }
        if !part.files.is_empty() {
            out.push(part);
        }
    }
    out
}

fn lower_top(path: &str) -> String {
    match path.split_once('/') {
        Some((top, rest)) if GAME_DIRS.contains(&top.to_lowercase().as_str()) => {
            format!("{}/{rest}", top.to_lowercase())
        }
        _ => path.to_owned(),
    }
}

/// Drops names that can't be written; of two with the same name the later
/// one counts, as when a person unpacks the archive.
fn tidy(files: Vec<Placed>) -> Vec<Placed> {
    let mut at: HashMap<String, usize> = HashMap::new();
    let mut out: Vec<Placed> = Vec::new();
    for file in files {
        if !is_safe(&file.path) {
            log::warn!("gamebanana: left out a file whose name can't be used: {:?}", file.path);
            continue;
        }
        match at.entry(file.path.to_lowercase()) {
            std::collections::hash_map::Entry::Occupied(slot) => out[*slot.get()] = file,
            std::collections::hash_map::Entry::Vacant(slot) => {
                slot.insert(out.len());
                out.push(file);
            }
        }
    }
    out
}

/// Whether the file changes something in the game.
pub fn is_content(file: &Placed) -> bool {
    let lower = file.path.to_lowercase();
    let read_as_text = ["resource/", "scripts/", "cfg/"].iter().any(|dir| lower.starts_with(dir));
    read_as_text || (lower.contains('/') && !TEXTS.contains(&extension(&lower)))
}

fn name_parts(parts: &mut [Part], archive: &str) {
    let stem = archive.rsplit_once('.').map_or(archive, |(stem, _)| stem).to_owned();
    let split: Vec<Vec<String>> = parts
        .iter()
        .map(|part| part.id.split('/').filter(|p| !p.is_empty()).map(str::to_owned).collect())
        .collect();
    // The folder all of them are in says nothing.
    let shared = if split.len() < 2 {
        0
    } else {
        (0..)
            .take_while(|&i| split[0].get(i).is_some() && split.iter().all(|p| p.get(i) == split[0].get(i)))
            .count()
    };
    for (part, dirs) in parts.iter_mut().zip(&split) {
        let name = dirs[shared..].join(" / ");
        let name = match name.len().checked_sub(4).and_then(|end| name.get(end..)) {
            Some(ext) if ext.eq_ignore_ascii_case(".vpk") => {
                let name = &name[..name.len() - 4];
                name.strip_suffix("_dir").unwrap_or(name).to_owned()
            }
            _ => name,
        };
        part.name = if name.is_empty() { stem.clone() } else { name };
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_that_a_mod_may_have_can_be_written() {
        let base = Path::new("files");
        for name in ["materials/It's (new) [v2].vtf", "sound/ui/hit+kill = 100%.wav", "maps/mvm_böse;karte@2.bsp"] {
            let path = join(base, name).expect(name);
            assert!(path.starts_with(base) && path.ends_with(name), "{}", path.display());
        }
        for name in ["../../evil.cfg", "/etc/evil.cfg", "C:/evil.cfg", "cfg\\evil.cfg", "cfg/con", "cfg//a.cfg", ""] {
            assert!(matches!(join(base, name), Err(AppError::UnsafePath(_))), "{name}");
        }
    }
}
