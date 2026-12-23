//! TF2's bomb meter, moved off the payload bar (#1515). On payload maps with
//! robots TF2 draws the empty meter (`UpgradeLevelContainer`) over the bar.
//! It moves to the right edge and is never hidden: bomb missions need it.
//!
//! A HUD file replaces TF2's whole file, and Valve's files are not ours to
//! publish. So nothing is downloaded: the file is made on the player's PC from
//! their own TF2, with two numbers changed. After a TF2 update that changes
//! the original, the pack has an update too.
//!
//! It is only for TF2's own HUD. With another HUD on it is refused, and it
//! turns itself off when the player adds one later ([`step_aside`]).

#[cfg(test)]
mod tests;

use std::io::{Read, Seek, SeekFrom};
use std::ops::Range;
use std::path::Path;

use sha2::{Digest, Sha256};

use super::catalog::{Contents, Mod};
use super::{join, tree_hash, Offer};
use crate::content::manifest::{pack_dir_name, LocalFile, PACK_PREFIX};
use crate::content::{job_key, PackFile};
use crate::custom::detect::{read_tree, vpk_entries};
use crate::custom::{huds, park};
use crate::error::{AppError, AppResult};
use crate::state::AppState;
use crate::steam::running::Running;
use crate::tf2::Tf2Install;

const KEY: &str = "payload-bar";
/// How many files [`build`] makes.
pub const FILES: u64 = 2;

const STATUS_RES: &str = "resource/ui/hudmannvsmachinestatus.res";
/// TF2 ignores a HUD folder without it, or with an older version.
const INFO_VDF: &str = "\"titan-payload-bar\"\n{\n\t\"ui_version\"\t\"3\"\n}\n";
/// TF2's own file is about 5 KB.
const MAX_STATUS: u64 = 64 * 1024;

/// The meter and its icons, a panel at 0,0 in TF2's own file.
const METER: &str = "UpgradeLevelContainer";
/// Where that panel goes, on TF2's 480 high screen: the meter ends up at the
/// right edge, above the ammo and under the kill feed, on every screen shape.
const MOVED: [(&str, &str); 2] = [("xpos", "c-62"), ("ypos", "-148")];

/* ------------------------------- the file --------------------------------- */

#[derive(Debug, Clone, PartialEq, Eq)]
enum Token {
    Open,
    Close,
    /// A name or a value, without its quotes.
    Word(Range<usize>),
}

/// The words and braces of a `.res` file. Comments and `[$WIN32]` notes are
/// left out.
fn tokens(text: &str) -> Vec<Token> {
    let bytes = text.as_bytes();
    let end_at = |from: usize, stop: &dyn Fn(u8) -> bool| {
        bytes
            .get(from..)
            .and_then(|rest| rest.iter().position(|b| stop(*b)))
            .map_or(bytes.len(), |at| from + at)
    };
    let mut out = Vec::new();
    let mut at = 0;
    while let Some(&byte) = bytes.get(at) {
        at = match byte {
            b'"' => {
                let end = end_at(at + 1, &|b| b == b'"');
                out.push(Token::Word(at + 1..end));
                end + 1
            }
            b'/' if bytes.get(at + 1) == Some(&b'/') => end_at(at, &|b| b == b'\n'),
            b'[' => end_at(at, &|b| b == b']') + 1,
            b'{' => {
                out.push(Token::Open);
                at + 1
            }
            b'}' => {
                out.push(Token::Close);
                at + 1
            }
            _ if byte.is_ascii_whitespace() => at + 1,
            _ => {
                let end = end_at(at, &|b| b.is_ascii_whitespace() || matches!(b, b'"' | b'{' | b'}'));
                out.push(Token::Word(at..end));
                end
            }
        };
    }
    out
}

fn is_word(text: &str, word: &Range<usize>, name: &str) -> bool {
    text.get(word.clone())
        .is_some_and(|word| word.eq_ignore_ascii_case(name))
}

/// The values of `name` in a block, not in the blocks inside it. `block`
/// starts after its opening brace.
fn values(text: &str, block: &[Token], name: &str) -> Vec<Range<usize>> {
    let mut found = Vec::new();
    let mut depth = 0u32;
    let mut at = 0;
    while let Some(token) = block.get(at) {
        match token {
            Token::Open => depth += 1,
            Token::Close if depth == 0 => break,
            Token::Close => depth -= 1,
            Token::Word(key) => {
                if let Some(Token::Word(value)) = block.get(at + 1) {
                    if depth == 0 && is_word(text, key, name) {
                        found.push(value.clone());
                    }
                    at += 1;
                }
            }
        }
        at += 1;
    }
    found
}

/// TF2's own file with the meter moved. `None`: it is not the file we know.
fn with_meter_moved(text: &str) -> Option<String> {
    let tokens = tokens(text);
    let mut blocks = tokens.windows(2).enumerate().filter_map(|(at, pair)| match pair {
        [Token::Word(name), Token::Open] if is_word(text, name, METER) => tokens.get(at + 2..),
        _ => None,
    });
    let (Some(block), None) = (blocks.next(), blocks.next()) else {
        return None;
    };
    let mut edits = Vec::new();
    for (name, to) in MOVED {
        match values(text, block, name).as_slice() {
            [value] if text.get(value.clone()) == Some("0") => edits.push((value.clone(), to)),
            _ => return None,
        }
    }
    // From the end, so the places before it stay right.
    edits.sort_by_key(|(range, _)| std::cmp::Reverse(range.start));
    let mut out = text.to_owned();
    for (range, to) in edits {
        out.replace_range(range, to);
    }
    Some(out)
}

/// TF2's own file, from its `tf2_misc` VPK. The error is for the log.
fn stock(tf_dir: &Path) -> Result<String, String> {
    let path = tf_dir.join("tf2_misc_dir.vpk");
    let tree = read_tree(&path).map_err(|e| format!("tf2_misc_dir.vpk: {e:?}"))?;
    let entry = vpk_entries(&tree)
        .map_err(|e| format!("tf2_misc_dir.vpk: {e:?}"))?
        .into_iter()
        .find(|entry| entry.path == STATUS_RES)
        .ok_or("it isn't in tf2_misc_dir.vpk")?;
    if entry.size > MAX_STATUS {
        return Err(format!("it is {} bytes", entry.size));
    }
    let mut bytes = tree.get(entry.preload).ok_or("it is cut off")?.to_vec();
    let (from, range) = match (entry.chunk, entry.data) {
        (Some((number, range)), _) => (tf_dir.join(format!("tf2_misc_{number:03}.vpk")), range),
        (None, Some(range)) => (path, range.start as u64..range.end as u64),
        (None, None) => return Err("it has no place in the VPK".to_owned()),
    };
    if range.start < range.end {
        read_range(&from, &range, &mut bytes).map_err(|e| format!("{}: {e}", from.display()))?;
    }
    String::from_utf8(bytes).map_err(|_| "it isn't text".to_owned())
}

fn read_range(path: &Path, range: &Range<u64>, out: &mut Vec<u8>) -> std::io::Result<()> {
    let mut file = std::fs::File::open(path)?;
    file.seek(SeekFrom::Start(range.start))?;
    let size = range.end - range.start;
    if file.take(size).read_to_end(out)? as u64 == size {
        Ok(())
    } else {
        Err(std::io::ErrorKind::UnexpectedEof.into())
    }
}

/// One file of the pack.
#[derive(Debug)]
pub struct Built {
    path: &'static str,
    text: String,
}

impl From<&Built> for LocalFile {
    fn from(file: &Built) -> Self {
        Self {
            path: file.path.to_owned(),
            size: file.text.len() as u64,
            sha256: hex::encode(Sha256::digest(file.text.as_bytes())),
        }
    }
}

fn build(tf2: &Tf2Install) -> Result<Vec<Built>, String> {
    let status = with_meter_moved(&stock(&tf2.tf_dir)?).ok_or("TF2 changed the bomb meter")?;
    Ok(vec![
        Built {
            path: "info.vdf",
            text: INFO_VDF.to_owned(),
        },
        Built {
            path: STATUS_RES,
            text: status,
        },
    ])
}

fn build_or_say(tf2: &Tf2Install) -> AppResult<Vec<Built>> {
    build(tf2).map_err(|reason| {
        log::warn!("{KEY}: TF2's {STATUS_RES} can't be used: {reason}");
        AppError::invalid("TF2's own bomb meter file couldn't be read, or a TF2 update changed it. Nothing was changed.")
    })
}

/* ------------------------------ in Downloads ------------------------------ */

/// The version this PC's TF2 gives. `None`: its file can't be used.
pub async fn offer(state: &AppState, m: &Mod) -> Option<Offer> {
    let tf2 = state.tf2().await.ok()?;
    let built = tokio::task::spawn_blocking(move || build(&tf2)).await.ok()?;
    let files: Vec<LocalFile> = match built {
        Ok(built) => built.iter().map(LocalFile::from).collect(),
        Err(reason) => {
            log::debug!("{KEY}: TF2's {STATUS_RES} can't be used: {reason}");
            return None;
        }
    };
    Some(Offer {
        version: m.version.to_owned(),
        published_at: m.published_at.to_owned(),
        url: String::new(),
        size: files.iter().map(|file| file.size).sum(),
        sha256: String::new(),
        tree_hash: tree_hash(&files),
    })
}

/// The files it would install.
pub async fn list(state: &AppState) -> AppResult<Vec<PackFile>> {
    let tf2 = state.tf2().await?;
    let built = tokio::task::spawn_blocking(move || build_or_say(&tf2)).await??;
    Ok(built
        .iter()
        .map(|file| PackFile::from(LocalFile::from(file)))
        .collect())
}

/// Before an install of `m`: its files, or why they can't go in. `None` for
/// the mods that are downloaded. `off`: it is installed and turned off.
pub async fn prepare(tf2: &Tf2Install, m: &Mod, off: bool) -> AppResult<Option<Vec<Built>>> {
    if !matches!(m.contents, Contents::Built) {
        return Ok(None);
    }
    let tf2 = tf2.clone();
    tokio::task::spawn_blocking(move || -> AppResult<_> {
        if !off {
            check_own_hud(&tf2)?;
        }
        build_or_say(&tf2).map(Some)
    })
    .await?
}

/// Puts the files in the new folder `dest`.
pub fn write(dest: &Path, built: &[Built]) -> AppResult<Vec<LocalFile>> {
    for file in built {
        let to = join(dest, file.path)?;
        if let Some(parent) = to.parent() {
            std::fs::create_dir_all(parent)?;
        }
        std::fs::write(to, &file.text)?;
    }
    Ok(built.iter().map(LocalFile::from).collect())
}

/* -------------------------- only TF2's own HUD ---------------------------- */

/// Whether an entry of `tf/custom` with these lowercase paths is a HUD of the
/// player's. Titan's own packs and small HUD mods don't count, unless they
/// bring the same file.
fn is_other_hud(name: &str, paths: &[String]) -> bool {
    let name = name.to_ascii_lowercase();
    if name == pack_dir_name(KEY) || huds::is_server_pack(&name, paths) {
        return false;
    }
    if huds::is_full_hud(paths) || paths.iter().any(|p| p == STATUS_RES) {
        return true;
    }
    let from_downloads = name
        .strip_prefix(PACK_PREFIX)
        .is_some_and(|key| super::find(key).is_some());
    !from_downloads && paths.iter().any(|p| p == "info.vdf" || p.starts_with("resource/ui/"))
}

/// The HUD the player has on, by the name they know it as.
fn other_hud(tf2: &Tf2Install) -> Option<String> {
    park::enabled_entries(tf2)
        .into_iter()
        .find(|entry| is_other_hud(&entry.name, &entry.paths))
        .map(|entry| entry.label)
}

fn check_own_hud(tf2: &Tf2Install) -> AppResult<()> {
    match other_hud(tf2) {
        Some(hud) => {
            log::info!("{KEY}: not used, {hud} is on");
            Err(AppError::invalid(format!(
                "You use another HUD ({hud}), and it stays as it is. This is only for TF2's default HUD."
            )))
        }
        None => Ok(()),
    }
}

/// Before the entry `name` is turned on in `tf/custom`: this pack may only be
/// on with TF2's own HUD.
pub fn check_turn_on(tf2: &Tf2Install, name: &str) -> AppResult<()> {
    if name.eq_ignore_ascii_case(&pack_dir_name(KEY)) {
        check_own_hud(tf2)
    } else {
        Ok(())
    }
}

/// Turns the pack off when the player has another HUD on by now, so it never
/// changes that one. Not while TF2 runs. True when it did.
pub async fn step_aside(state: &AppState, running: Running) -> bool {
    match try_step_aside(state, running).await {
        Ok(moved) => moved,
        Err(e) => {
            log::warn!("{KEY}: could not be turned off for another HUD: {e}");
            false
        }
    }
}

async fn try_step_aside(state: &AppState, running: Running) -> AppResult<bool> {
    let tf2 = state.tf2().await?;
    let found = {
        let tf2 = tf2.clone();
        tokio::task::spawn_blocking(move || other_hud(&tf2).filter(|_| running() != Some(true))).await?
    };
    let Some(hud) = found else {
        return Ok(false);
    };
    let _guard = state.begin_job(&job_key(KEY))?;
    tokio::task::spawn_blocking(move || {
        park::move_entry(&tf2.custom_dir, &tf2.disabled_dir(), &pack_dir_name(KEY))
    })
    .await??;
    log::info!("{KEY}: turned off, {hud} is on");
    Ok(true)
}
