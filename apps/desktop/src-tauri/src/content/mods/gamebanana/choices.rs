//! What the player decides before a mod goes in: which parts of the archive,
//! whether its settings files come too, and what it would get in the way of.

use std::collections::{HashMap, HashSet};

use serde::{Deserialize, Serialize};

use super::archive::Item;
use super::layout::{is_content, Part, Placed};
use super::record::Record;
use super::refused;
use crate::content::mods::catalog::Group;
use crate::content::mods::{clashes, group_of};
use crate::custom::detect::is_conflict_candidate;
use crate::custom::park::Enabled;
use crate::error::{AppError, AppResult};

/// More different mods than this in one file can't be picked from a list.
const MAX_PARTS: usize = 300;

/// What the player picked: ids of parts, a later one wins where they hold
/// the same file.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Choice {
    pub parts: Vec<String>,
    #[serde(default)]
    pub configs: bool,
}

/// Another entry of `tf/custom` that has the same files.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Clash {
    pub name: String,
    pub label: String,
    pub files: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PartView {
    pub id: String,
    pub name: String,
    pub files: u64,
    pub size: u64,
    /// How many of `files` can change the player's settings and keys.
    pub configs: u64,
    pub conflicts: Vec<Clash>,
    /// HUDs that are turned off for this one.
    pub turns_off: Vec<Clash>,
    /// Other parts with some of the same files.
    pub overlaps: Vec<String>,
}

/// The window the UI shows instead of installing right away.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Choices {
    pub key: String,
    pub id: u64,
    pub file_id: u64,
    pub parts: Vec<PartView>,
    /// Ticked at first: what is installed now, or the only part.
    pub picked: Vec<String>,
    pub configs: bool,
}

fn lower(part: &Part) -> Vec<String> {
    part.files.iter().map(|f| f.path.to_lowercase()).collect()
}

/// For each part, the other parts that hold some of its files.
fn overlaps(parts: &[Part]) -> Vec<Vec<usize>> {
    let mut holders: HashMap<String, Vec<usize>> = HashMap::new();
    for (i, part) in parts.iter().enumerate() {
        for path in lower(part).into_iter().filter(|path| is_conflict_candidate(path)) {
            holders.entry(path).or_default().push(i);
        }
    }
    let mut found = vec![HashSet::new(); parts.len()];
    for shared in holders.values().filter(|shared| shared.len() > 1) {
        for &i in shared {
            found[i].extend(shared.iter().copied().filter(|&j| j != i));
        }
    }
    found
        .into_iter()
        .map(|others| {
            let mut others: Vec<usize> = others.into_iter().collect();
            others.sort_unstable();
            others
        })
        .collect()
}

/// `own`: the folder of this mod, `on`: the kind of HUD it already is there.
pub fn views(parts: &[Part], items: &[Item], others: &[Enabled], own: &str, on: Option<Group>) -> Vec<PartView> {
    let others: Vec<(&Enabled, HashSet<&str>)> = others
        .iter()
        .filter(|entry| !entry.name.eq_ignore_ascii_case(own))
        .map(|entry| (entry, entry.paths.iter().map(String::as_str).collect()))
        .collect();
    let clash = |entry: &Enabled, files: usize| Clash {
        name: entry.name.clone(),
        label: entry.label.clone(),
        files: files as u64,
    };
    parts
        .iter()
        .zip(overlaps(parts))
        .map(|(part, overlaps)| {
            let paths = lower(part);
            let group = group_of(&paths).filter(|group| Some(*group) != on);
            let (mut conflicts, mut turns_off) = (Vec::new(), Vec::new());
            for (entry, theirs) in &others {
                let same = paths
                    .iter()
                    .filter(|path| is_conflict_candidate(path) && theirs.contains(path.as_str()))
                    .count();
                if clashes(group, own, &entry.name, &entry.paths) {
                    turns_off.push(clash(entry, same));
                } else if same > 0 {
                    conflicts.push(clash(entry, same));
                }
            }
            PartView {
                id: part.id.clone(),
                name: part.name.clone(),
                files: part.files.len() as u64,
                size: part.files.iter().map(|f| items[f.item].size).sum(),
                configs: part.files.iter().filter(|f| f.config).count() as u64,
                conflicts,
                turns_off,
                overlaps: overlaps.into_iter().map(|j| parts[j].id.clone()).collect(),
            }
        })
        .collect()
}

/// What goes in, or the choice to ask for first.
#[derive(Debug, PartialEq, Eq)]
pub enum Decision {
    Take(Choice),
    Ask,
}

/// Nothing is asked when there is only one way to install the mod, and an
/// update takes what the player took before.
pub fn decide(
    parts: &[Part],
    views: &[PartView],
    choice: Option<&Choice>,
    record: Option<&Record>,
    ask: bool,
) -> AppResult<Decision> {
    if parts.len() > MAX_PARTS {
        return Err(refused(
            "MOD_UNUSABLE",
            "This file holds too many different mods to pick from here. Download it from its page instead.",
        ));
    }
    let known = |id: &String| parts.iter().any(|part| part.id == *id);
    if let Some(choice) = choice {
        if choice.parts.is_empty() || !choice.parts.iter().all(known) {
            return Err(AppError::invalid("Pick what to install."));
        }
        return Ok(Decision::Take(choice.clone()));
    }
    if ask {
        return Ok(Decision::Ask);
    }
    let only = match parts {
        [part] => Some(vec![part.id.clone()]),
        _ => None,
    };
    if let Some(record) = record {
        let before = Some(record.parts.clone()).filter(|ids| !ids.is_empty() && ids.iter().all(known));
        let Some(ids) = only.or(before) else {
            return Ok(Decision::Ask);
        };
        let with = |configs| Choice { parts: ids.clone(), configs };
        let same = with(record.configs);
        // Only settings files are left of it, and the player had none: ask (#4157).
        let nothing = taken(parts, &same).is_err() && taken(parts, &with(true)).is_ok();
        return Ok(if nothing { Decision::Ask } else { Decision::Take(same) });
    }
    let simple = |view: &PartView| view.configs == 0 && view.conflicts.is_empty() && view.turns_off.is_empty();
    Ok(match only {
        Some(parts) if views.iter().all(simple) => Decision::Take(Choice { parts, configs: false }),
        _ => Decision::Ask,
    })
}

/// The files that go in, each path once.
pub fn taken<'a>(parts: &'a [Part], choice: &Choice) -> AppResult<Vec<&'a Placed>> {
    let mut at: HashMap<String, usize> = HashMap::new();
    let mut out: Vec<&Placed> = Vec::new();
    let mut left_out = false;
    for part in choice
        .parts
        .iter()
        .filter_map(|id| parts.iter().find(|part| part.id == *id))
    {
        for file in &part.files {
            if file.config && !choice.configs {
                left_out = true;
                continue;
            }
            match at.get(&file.path.to_lowercase()) {
                Some(&i) => out[i] = file,
                None => {
                    at.insert(file.path.to_lowercase(), out.len());
                    out.push(file);
                }
            }
        }
    }
    if !out.iter().any(|file| is_content(file)) {
        return Err(refused(
            "MOD_UNUSABLE",
            if left_out {
                "This mod is only settings files. Tick them to install it."
            } else {
                "There is nothing in this file that TF2 can use."
            },
        ));
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn part(id: &str, files: &[(&str, bool)]) -> Part {
        Part {
            id: id.into(),
            name: id.into(),
            files: files
                .iter()
                .map(|(path, config)| Placed {
                    path: (*path).into(),
                    item: 0,
                    config: *config,
                })
                .collect(),
        }
    }

    fn entry(name: &str, paths: &[&str]) -> Enabled {
        Enabled {
            name: name.into(),
            label: format!("The {name}"),
            paths: paths.iter().map(|p| (*p).to_owned()).collect(),
        }
    }

    fn seen(parts: &[Part], others: &[Enabled], on: Option<Group>) -> Vec<PartView> {
        let item = Item {
            path: "a".into(),
            vpk: None,
            size: 10,
            sha256: "x".into(),
            raw: "0".into(),
        };
        views(parts, &[item], others, "gamebanana-5", on)
    }

    fn asked(parts: &[Part], others: &[Enabled]) -> bool {
        decide(parts, &seen(parts, others, None), None, None, false).expect("decide") == Decision::Ask
    }

    fn pick(ids: &[&str], configs: bool) -> Choice {
        Choice {
            parts: ids.iter().map(|id| (*id).to_owned()).collect(),
            configs,
        }
    }

    #[test]
    fn one_plain_part_is_installed_without_a_question() {
        let parts = [part("", &[("materials/a.vtf", false)])];
        assert!(!asked(&parts, &[]));
        let forced = decide(&parts, &seen(&parts, &[], None), None, None, true);
        assert_eq!(forced.expect("decide"), Decision::Ask);

        // Files of another mod, settings files, or a second part ask first.
        let others = [
            entry("skins", &["materials/a.vtf", "materials/b.vtf"]),
            entry("gamebanana-5", &["materials/a.vtf"]),
        ];
        assert_eq!(
            seen(&parts, &others, None)[0].conflicts,
            [Clash {
                name: "skins".into(),
                label: "The skins".into(),
                files: 1
            }]
        );
        assert!(asked(&parts, &others));
        assert!(asked(&[part("", &[("materials/a.vtf", false), ("cfg/a.cfg", true)])], &[]));
        let two = [
            part("a", &[("materials/a.vtf", false)]),
            part("b", &[("materials/A.vtf", false)]),
        ];
        assert!(asked(&two, &[]));
        let views = seen(&two, &[], None);
        assert_eq!((&views[0].overlaps[..], &views[1].overlaps[..]), (&["b".to_owned()][..], &["a".to_owned()][..]));
    }

    #[test]
    fn a_hud_takes_the_place_of_the_hud_in_use() {
        let parts = [part("hud", &[("resource/clientscheme.res", false)])];
        let others = [entry("old-hud", &["resource/clientscheme.res", "scripts/hudlayout.res"])];
        let view = &seen(&parts, &others, None)[0];
        assert!(view.conflicts.is_empty());
        assert_eq!(view.turns_off[0].name, "old-hud");
        // It is already the HUD in use: nothing to turn off again.
        assert!(seen(&parts, &others, Some(Group::Hud))[0].turns_off.is_empty());
    }

    #[test]
    fn a_later_part_wins_and_settings_files_need_a_yes() {
        let parts = [
            part("base", &[("materials/a.vtf", false), ("materials/b.vtf", false), ("cfg/a.cfg", true)]),
            part("red", &[("materials/A.vtf", false)]),
        ];
        let paths = |choice: &Choice| -> Vec<String> {
            let files = taken(&parts, choice).expect("taken");
            files.into_iter().map(|f| f.path.clone()).collect()
        };
        assert_eq!(paths(&pick(&["base", "red"], false)), ["materials/A.vtf", "materials/b.vtf"]);
        assert_eq!(
            paths(&pick(&["red", "base"], true)),
            ["materials/a.vtf", "materials/b.vtf", "cfg/a.cfg"]
        );

        let only = [part("", &[("cfg/a.cfg", true)])];
        let error = taken(&only, &pick(&[""], false)).expect_err("no configs");
        assert_eq!(error.code(), "MOD_UNUSABLE");
        assert_eq!(taken(&only, &pick(&[""], true)).expect("configs").len(), 1);
        for wrong in [pick(&["blue"], false), pick(&[], false)] {
            assert!(decide(&parts, &[], Some(&wrong), None, false).is_err());
        }
    }
}
