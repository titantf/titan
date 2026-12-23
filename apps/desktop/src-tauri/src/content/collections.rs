//! Collections: the packs of one game mode on one card (#1542). titan.tf
//! sends them with the pack list, so a new one needs no launcher release.

use std::collections::HashSet;

use serde::{Deserialize, Serialize};

use super::manifest::is_valid_key;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct CollectionPart {
    /// The pack's key.
    pub key: String,
    /// `maps` or `assets`; plain text, so a new kind can't break the list.
    #[serde(default)]
    pub kind: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct Collection {
    pub key: String,
    pub name: String,
    #[serde(default)]
    pub description: String,
    pub parts: Vec<CollectionPart>,
}

/// The collections a page can show: usable keys, each once, and at least two
/// parts.
pub(super) fn valid(list: Vec<Collection>) -> Vec<Collection> {
    let mut seen = HashSet::new();
    list.into_iter()
        .filter(|c| is_valid_key(&c.key) && !c.name.trim().is_empty() && seen.insert(c.key.clone()))
        .filter_map(|mut c| {
            let mut parts = HashSet::new();
            c.parts.retain(|p| is_valid_key(&p.key) && parts.insert(p.key.clone()));
            (c.parts.len() > 1).then_some(c)
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::super::PacksResponse;
    use super::*;

    fn list(value: serde_json::Value) -> Vec<Collection> {
        valid(serde_json::from_value(value).expect("collections"))
    }

    #[test]
    fn a_server_without_collections_still_lists_packs() {
        let old: PacksResponse = serde_json::from_str(r#"{ "packs": [] }"#).expect("old server");
        assert!(old.collections.is_empty());
    }

    #[test]
    fn keeps_what_a_page_can_show() {
        let part = |key: &str| serde_json::json!({ "key": key, "kind": "maps" });
        let kept = list(serde_json::json!([
            { "key": "mvm", "name": "MvM", "parts": [part("mode-mvm"), part("maps-mvm"), part("maps-mvm")] },
            { "key": "mvm", "name": "Twice", "parts": [part("a"), part("b")] },
            { "key": "one", "name": "One part", "parts": [part("a"), part("../b")] },
            { "key": "No Key", "name": "Bad key", "parts": [part("a"), part("b")] },
        ]));
        assert_eq!(kept.len(), 1);
        assert_eq!(kept[0].name, "MvM");
        assert_eq!(kept[0].parts.iter().map(|p| p.key.as_str()).collect::<Vec<_>>(), ["mode-mvm", "maps-mvm"]);
    }

    #[test]
    fn a_new_kind_of_part_is_not_an_error() {
        let kept = list(serde_json::json!([
            { "key": "x", "name": "X", "parts": [{ "key": "a", "kind": "voices" }, { "key": "b" }] },
        ]));
        assert_eq!(kept[0].parts[0].kind, "voices");
    }
}
