//! Several mods in one request: what GameBanana's lists leave out (downloads,
//! licence, whether a mod was withheld), and the files of installed mods to
//! see which have a newer one.

use std::collections::HashMap;

use serde::Serialize;
use serde_json::Value;

use super::api::{self, changed};
use super::parse::{self, Card, ModFile};
use super::record::Record;
use crate::error::AppResult;
use crate::state::AppState;

/// Mods in one request.
const BATCH: usize = 40;
const CARD_FIELDS: &str = "_idRow,_nDownloadCount,_sLicense,_aCategory,_bIsWithheld";
const FILE_FIELDS: &str = "_idRow,_bIsWithheld,_aFiles";
/// Files added within this many seconds are one release: `style_1.7z` and
/// `style_2.7z` are two looks then, not a version and the next one.
const RELEASE: i64 = 60 * 60;

async fn ask(state: &AppState, ids: &[u64], fields: &str) -> AppResult<HashMap<u64, Value>> {
    let mut out = HashMap::new();
    for ids in ids.chunks(BATCH) {
        let found = match api::get(state, &api::multi_url(ids, fields)).await? {
            Some(Value::Array(found)) => found,
            Some(_) => return Err(changed("several mods are not a list")),
            None => continue,
        };
        out.extend(found.into_iter().map(|v| (parse::id(&v), v)));
    }
    Ok(out)
}

/// Adds what a list leaves out. A failure only leaves it out: the list is
/// still good without it.
pub async fn complete(state: &AppState, cards: &mut Vec<Card>) {
    let ids: Vec<u64> = cards.iter().map(|card| card.id).collect();
    match ask(state, &ids, CARD_FIELDS).await {
        Ok(found) => merge(cards, &found),
        Err(e) => log::warn!("gamebanana: no downloads and licences: {e}"),
    }
}

fn merge(cards: &mut Vec<Card>, found: &HashMap<u64, Value>) {
    cards.retain_mut(|card| {
        let Some(v) = found.get(&card.id) else { return true };
        parse::add_details(card, v);
        !parse::is_hidden(v)
    });
}

/// A newer file for an installed mod.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Update {
    pub id: u64,
    /// The file that takes the place of the installed one; without it the
    /// author added something else, and the player picks on the mod's page.
    pub file_id: Option<u64>,
}

/// `MyHud_v1.2.zip` and `myhud-1.3.7z` are one thing in two versions.
fn letters(name: &str) -> String {
    let stem = name.rsplit_once('.').map_or(name, |(stem, _)| stem);
    let letters: String = stem
        .to_lowercase()
        .chars()
        .filter(|c| c.is_alphabetic())
        .collect();
    match letters.strip_suffix('v') {
        Some(rest) => rest.to_owned(),
        None => letters,
    }
}

/// The one of `same`, the newer files with the letters of the `installed` one,
/// that takes its place. With several looks in the newest release that is the
/// one with its whole name; without that, only the player knows.
fn successor(installed: &str, same: &[&ModFile]) -> Option<u64> {
    let last = same.iter().map(|file| file.added).max()?;
    let release: Vec<&ModFile> = same
        .iter()
        .filter(|file| last - file.added < RELEASE)
        .copied()
        .collect();
    match release.as_slice() {
        [file] => Some(file.id),
        looks => looks
            .iter()
            .find(|file| file.name.eq_ignore_ascii_case(installed))
            .map(|file| file.id),
    }
}

fn update(record: &Record, files: &[ModFile]) -> Option<Update> {
    let clean: Vec<&ModFile> = files.iter().filter(|file| file.clean).collect();
    let newer = || clean.iter().filter(|file| file.added > record.newest);
    newer().next()?;
    let name = letters(&record.file_name);
    let same: Vec<&ModFile> = newer()
        .filter(|file| letters(&file.name) == name)
        .copied()
        .collect();
    let replaced = || match clean.as_slice() {
        [file] if file.id != record.file_id => Some(file.id),
        _ => None,
    };
    Some(Update {
        id: record.id,
        file_id: successor(&record.file_name, &same).or_else(replaced),
    })
}

/// The installed mods that have a newer file.
pub async fn updates(state: &AppState, records: &[Record]) -> AppResult<Vec<Update>> {
    if records.is_empty() {
        return Ok(Vec::new());
    }
    let ids: Vec<u64> = records.iter().map(|record| record.id).collect();
    let found = ask(state, &ids, FILE_FIELDS).await?;
    Ok(records
        .iter()
        .filter_map(|record| {
            let v = found.get(&record.id).filter(|v| !parse::is_hidden(v))?;
            update(record, &parse::files(v))
        })
        .collect())
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    fn file(id: u64, name: &str, added: i64) -> ModFile {
        ModFile {
            id,
            name: name.into(),
            size: 1,
            added,
            downloads: 0,
            md5: String::new(),
            clean: true,
        }
    }

    fn installed(file_id: u64, file_name: &str, newest: i64) -> Record {
        Record {
            id: 5,
            file_id,
            file_name: file_name.into(),
            newest,
            ..Record::default()
        }
    }

    #[test]
    fn a_newer_file_of_the_same_name_is_the_update() {
        let installed = installed(1, "My_Hud v1.0.zip", 10);
        let of = |files: &[ModFile]| update(&installed, files).map(|u| u.file_id);
        let first = file(1, "My_Hud v1.0.zip", 10);
        assert_eq!(of(std::slice::from_ref(&first)), None);
        assert_eq!(
            of(&[first.clone(), file(2, "myhud-1.1.7z", 20), file(3, "extras.zip", 30)]),
            Some(Some(2))
        );
        // Something else was added: the player looks for himself.
        assert_eq!(of(&[first, file(3, "extras.zip", 30)]), Some(None));
        // The old file is gone and one new file took its place.
        let mut renamed = file(9, "renamed.zip", 30);
        assert_eq!(of(&[renamed.clone()]), Some(Some(9)));
        renamed.clean = false;
        assert_eq!(of(&[renamed]), None);
    }

    #[test]
    fn a_release_in_several_looks_never_changes_the_look() {
        let of = |name: &str, files: &[ModFile]| {
            update(&installed(1, name, 10), files).map(|u| u.file_id)
        };
        // As a real mod added them: three minutes apart, the other look last.
        let style_2 = "s_tc_pack_all_in_one_casual_x__sniper_style_2.7z";
        let looks = [
            file(2, style_2, 1000),
            file(3, "s_tc_pack_all_in_one_casual_x_sniper_style_1.7z", 1181),
        ];
        assert_eq!(of(style_2, &looks), Some(Some(2)));
        // Neither has the whole name: the player picks.
        let looks = [file(2, "look_1080_v2.zip", 1000), file(3, "look_1440_v2.zip", 1100)];
        assert_eq!(of("look_1080_v1.zip", &looks), Some(None));
        // Versions after each other: the last one, also past a missed one.
        let versions = [
            file(2, "vanillahudredone-v2a.zip", 1000),
            file(3, "vanillahudredone-v3a.zip", 1000 + 5 * 24 * RELEASE),
        ];
        assert_eq!(of("vanillahudredone-v1a.zip", &versions), Some(Some(3)));
    }

    #[test]
    fn lists_get_downloads_and_licences_and_lose_withheld_mods() {
        let records = [1, 2, 3].map(|id| json!({ "_idRow": id, "_sName": "Mod", "_aRootCategory": { "_sName": "Skins" } }));
        let list = json!({ "_aRecords": records });
        let mut cards = parse::page(Some(&list), 1).expect("page").mods;
        let found = HashMap::from([
            (
                1,
                json!({ "_idRow": 1, "_nDownloadCount": 42, "_aCategory": { "_sName": "HUDs" },
                    "_sLicense": "<a href=\"http://creativecommons.org/licenses/by-nc-nd/4.0/\">x</a>" }),
            ),
            (2, json!({ "_idRow": 2, "_bIsWithheld": true })),
        ]);
        merge(&mut cards, &found);
        let ids: Vec<u64> = cards.iter().map(|c| c.id).collect();
        assert_eq!(ids, [1, 3]);
        assert_eq!((cards[0].downloads, cards[0].licence.as_str()), (Some(42), "CC BY-NC-ND 4.0"));
        assert_eq!((cards[0].category.as_str(), cards[1].category.as_str()), ("HUDs", "Skins"));
        assert_eq!(cards[1].downloads, None);
    }
}
