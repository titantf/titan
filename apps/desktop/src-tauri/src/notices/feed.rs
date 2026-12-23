//! What to show (#1532), free of Windows and the network: which items of
//! `GET /api/core/notifications/launcher` are new, one toast per group, the
//! words on it and the page a click opens.

use std::collections::{HashSet, VecDeque};
use std::time::{Duration, Instant};

use serde::Deserialize;

use super::toast::Toast;

/// Ids remembered as handled: the server sends at most 20 of the last ten
/// minutes, so an older id never comes back.
const MAX_HANDLED: usize = 200;
/// Ids the server takes in `shown`.
const MAX_SHOWN_IDS: usize = 50;
/// Windows may list a toast only once it leaves the screen, and a player can
/// have it stay there for up to five minutes.
const SETTLE: Duration = Duration::from_secs(5 * 60);

/// The page a notification without its own page opens.
const LIST_PAGE: &str = "/notifications";
/// The page of a grouped toast: it lists what is new.
const UNREAD_PAGE: &str = "/notifications?unread=1";
const GROUP_BODY: &str = "Click to see them.";

/// One notification, its text ready to show.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Item {
    pub id: String,
    #[serde(default)]
    pub category: String,
    pub title: String,
    #[serde(default)]
    pub body: String,
    #[serde(default)]
    pub href: Option<String>,
    #[serde(default)]
    pub group: String,
    #[serde(default)]
    pub group_label: String,
}

/// The answer of `GET /api/core/notifications/launcher`.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Answer {
    /// Settings > Notifications > Launcher.
    pub enabled: bool,
    /// "Quiet while a game runs".
    #[serde(default = "yes")]
    pub quiet_in_game: bool,
    /// Unread and new, oldest first.
    #[serde(default)]
    pub items: Vec<Item>,
    /// Of the ids asked about: read or deleted somewhere else.
    #[serde(default)]
    pub read: Vec<String>,
}

fn yes() -> bool {
    true
}

/// A toast on screen or in the Action Center.
#[derive(Debug, Clone)]
struct Shown {
    /// Names the toast to Windows, and in its link; random, never reused.
    key: String,
    /// What it stands for, oldest first.
    items: Vec<Item>,
    at: Instant,
}

/// What to do with the toasts now.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Step {
    /// Show it, in place of the one with the same key.
    Show(Toast),
    Remove(String),
}

/// What a click does: the page it opens and the notification it marks read.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Click {
    pub page: String,
    pub read: Option<String>,
}

/// The toasts of one signed-in account.
#[derive(Debug, Default)]
pub struct Feed {
    /// The first answer came: what was there before stays quiet.
    started: bool,
    handled: VecDeque<String>,
    shown: Vec<Shown>,
}

impl Feed {
    /// Ids of the toasts still up, newest first, for `?shown=`.
    pub fn shown_ids(&self) -> Vec<String> {
        let ids = self.shown.iter().rev().flat_map(|shown| shown.items.iter().rev());
        ids.take(MAX_SHOWN_IDS).map(|item| item.id.clone()).collect()
    }

    /// Forgets the toasts Windows no longer lists (`up` has the keys it does).
    pub fn keep(&mut self, up: &HashSet<String>, now: Instant) {
        self.shown.retain(|shown| up.contains(&shown.key) || now.duration_since(shown.at) < SETTLE);
    }

    pub fn has(&self, key: &str) -> bool {
        self.shown.iter().any(|shown| shown.key == key)
    }

    /// The player closed the toast, or it could not be shown.
    pub fn closed(&mut self, key: &str) {
        self.shown.retain(|shown| shown.key != key);
    }

    /// The player clicked the toast: it goes, and only once.
    pub fn clicked(&mut self, key: &str) -> Option<Click> {
        let at = self.shown.iter().position(|shown| shown.key == key)?;
        let shown = self.shown.remove(at);
        Some(match shown.items.as_slice() {
            [item] => Click {
                page: page_of(item.href.as_deref()),
                read: Some(item.id.clone()),
            },
            _ => Click {
                page: UNREAD_PAGE.to_owned(),
                read: None,
            },
        })
    }

    /// Takes an answer in. `playing`: a game runs now. `new_key` names a new
    /// toast.
    pub fn take(&mut self, answer: Answer, playing: bool, now: Instant, new_key: impl Fn() -> String) -> Vec<Step> {
        let mut steps = Vec::new();
        let mut smaller = self.drop_read(&answer.read, &mut steps);
        if !answer.enabled {
            // Switched off, here or on titan.tf: what is up goes too.
            smaller.clear();
            steps.extend(self.shown.drain(..).map(|shown| Step::Remove(shown.key)));
        }
        let mut fresh = Vec::new();
        for item in answer.items {
            // The ids go back in a query and a body.
            if crate::chat::is_object_id(&item.id) && !self.handled.contains(&item.id) {
                self.handled.push_back(item.id.clone());
                fresh.push(item);
            }
        }
        while self.handled.len() > MAX_HANDLED {
            self.handled.pop_front();
        }
        let first = !std::mem::replace(&mut self.started, true);
        if first || !answer.enabled || (playing && answer.quiet_in_game) {
            fresh.clear();
        }
        let mut changed: Vec<String> = Vec::new();
        for item in fresh {
            let key = self.add(item, now, &new_key);
            smaller.retain(|other| *other != key);
            changed.retain(|other| *other != key);
            changed.push(key);
        }
        // A toast that lost some of its items to another device: new words, no
        // new popup.
        steps.extend(smaller.iter().filter_map(|key| self.toast(key, true)).map(Step::Show));
        steps.extend(changed.iter().filter_map(|key| self.toast(key, false)).map(Step::Show));
        steps
    }

    /// Takes the items read elsewhere off their toasts. Returns the keys of
    /// the toasts that have others left.
    fn drop_read(&mut self, read: &[String], steps: &mut Vec<Step>) -> Vec<String> {
        let mut smaller = Vec::new();
        for shown in &mut self.shown {
            let before = shown.items.len();
            shown.items.retain(|item| !read.contains(&item.id));
            if shown.items.is_empty() {
                steps.push(Step::Remove(shown.key.clone()));
            } else if shown.items.len() < before {
                smaller.push(shown.key.clone());
            }
        }
        self.shown.retain(|shown| !shown.items.is_empty());
        smaller
    }

    /// Puts the item on the toast of its group that is still up, or on a new
    /// one. Returns the key; that toast is the newest now.
    fn add(&mut self, item: Item, now: Instant, new_key: impl Fn() -> String) -> String {
        let same = |shown: &Shown| !item.group.is_empty() && shown.items.iter().any(|other| other.group == item.group);
        let mut shown = match self.shown.iter().position(same) {
            Some(at) => self.shown.remove(at),
            None => Shown {
                key: new_key(),
                items: Vec::new(),
                at: now,
            },
        };
        shown.items.push(item);
        shown.at = now;
        let key = shown.key.clone();
        self.shown.push(shown);
        key
    }

    fn toast(&self, key: &str, silent: bool) -> Option<Toast> {
        let shown = self.shown.iter().find(|shown| shown.key == key)?;
        let newest = shown.items.last()?;
        let (title, body) = match shown.items.len() {
            1 => (newest.title.clone(), newest.body.clone()),
            count => (group_title(count, &newest.group_label), GROUP_BODY.to_owned()),
        };
        Some(Toast {
            key: shown.key.clone(),
            category: newest.category.clone(),
            title,
            body,
            silent,
        })
    }
}

/// "3 new Trading notifications".
fn group_title(count: usize, label: &str) -> String {
    let label = label.trim();
    if label.is_empty() {
        format!("{count} new notifications")
    } else {
        format!("{count} new {label} notifications")
    }
}

/// The titan.tf page a notification opens; the list for one without a page or
/// with anything that is not a page of the site.
fn page_of(href: Option<&str>) -> String {
    match href {
        Some(path) if crate::account::site_url("https://titan.tf", path).is_ok() => path.to_owned(),
        _ => LIST_PAGE.to_owned(),
    }
}

#[cfg(test)]
mod tests {
    use std::cell::Cell;

    use super::*;

    fn id(n: usize) -> String {
        format!("{n:024x}")
    }

    fn item(n: usize, group: &str) -> Item {
        Item {
            id: id(n),
            category: group.to_lowercase(),
            title: format!("Title {n}"),
            body: format!("Body {n}"),
            href: Some(format!("/{}/{n}", group.to_lowercase())),
            group: group.to_lowercase(),
            group_label: group.to_owned(),
        }
    }

    fn answer(items: Vec<Item>) -> Answer {
        Answer {
            enabled: true,
            quiet_in_game: true,
            items,
            read: Vec::new(),
        }
    }

    fn read(ids: &[usize]) -> Answer {
        Answer {
            read: ids.iter().map(|n| id(*n)).collect(),
            ..answer(Vec::new())
        }
    }

    /// A feed past its first answer, and names for its toasts: k1, k2, ...
    struct Rig {
        feed: Feed,
        keys: Cell<usize>,
        now: Instant,
    }

    impl Rig {
        fn started() -> Self {
            let mut rig = Self::new();
            assert!(rig.take(answer(Vec::new()), false).is_empty());
            rig
        }

        fn new() -> Self {
            Self {
                feed: Feed::default(),
                keys: Cell::new(0),
                now: Instant::now(),
            }
        }

        fn take(&mut self, answer: Answer, playing: bool) -> Vec<Step> {
            let keys = &self.keys;
            self.feed.take(answer, playing, self.now, || {
                keys.set(keys.get() + 1);
                format!("k{}", keys.get())
            })
        }
    }

    fn toast(key: &str, category: &str, title: &str, body: &str, silent: bool) -> Step {
        Step::Show(Toast {
            key: key.into(),
            category: category.into(),
            title: title.into(),
            body: body.into(),
            silent,
        })
    }

    #[test]
    fn reads_the_answer_of_the_server() {
        let body = r#"{
            "enabled": true,
            "quietInGame": false,
            "items": [{
                "id": "676900000000000000000001",
                "type": "trade.received",
                "category": "trading",
                "title": "Trade Offer #12",
                "body": "",
                "href": null,
                "createdAt": "2026-12-23T03:00:00.000Z",
                "group": "trading",
                "groupLabel": "Trading"
            }],
            "read": ["676900000000000000000002"]
        }"#;
        let answer: Answer = serde_json::from_str(body).expect("json");
        assert!(answer.enabled && !answer.quiet_in_game);
        assert_eq!(answer.items[0].group_label, "Trading");
        assert_eq!(answer.items[0].href, None);
        assert_eq!(answer.read, ["676900000000000000000002"]);
        let bare: Answer = serde_json::from_str(r#"{"enabled": false}"#).expect("json");
        assert!(bare.quiet_in_game && bare.items.is_empty());
    }

    #[test]
    fn the_first_answer_shows_nothing_and_later_ones_only_what_is_new() {
        let mut rig = Rig::new();
        assert!(rig.take(answer(vec![item(1, "Trading")]), false).is_empty());
        let steps = rig.take(answer(vec![item(1, "Trading"), item(2, "Forum")]), false);
        assert_eq!(steps, [toast("k1", "forum", "Title 2", "Body 2", false)]);
        assert!(rig.take(answer(vec![item(1, "Trading"), item(2, "Forum")]), false).is_empty());
    }

    #[test]
    fn one_toast_per_group_with_a_count() {
        let mut rig = Rig::started();
        let steps = rig.take(answer(vec![item(1, "Trading"), item(2, "Forum"), item(3, "Trading")]), false);
        assert_eq!(
            steps,
            [
                toast("k2", "forum", "Title 2", "Body 2", false),
                toast("k1", "trading", "2 new Trading notifications", "Click to see them.", false),
            ]
        );
        // The one that is still up is replaced, not joined by a second one.
        let steps = rig.take(answer(vec![item(4, "Trading")]), false);
        assert_eq!(steps, [toast("k1", "trading", "3 new Trading notifications", "Click to see them.", false)]);
        assert_eq!(rig.feed.shown_ids(), [id(4), id(3), id(1), id(2)]);
        // Closed by the player: the next one stands alone.
        rig.feed.closed("k1");
        let steps = rig.take(answer(vec![item(5, "Trading")]), false);
        assert_eq!(steps, [toast("k3", "trading", "Title 5", "Body 5", false)]);
    }

    #[test]
    fn items_without_a_group_stand_alone() {
        let mut rig = Rig::started();
        assert_eq!(rig.take(answer(vec![item(1, ""), item(2, "")]), false).len(), 2);
        assert_eq!(group_title(2, " "), "2 new notifications");
    }

    #[test]
    fn a_game_keeps_it_quiet_without_a_burst_afterwards() {
        let mut rig = Rig::started();
        assert!(rig.take(answer(vec![item(1, "Trading")]), true).is_empty());
        assert!(rig.take(answer(vec![item(1, "Trading")]), false).is_empty());
        // Turned off in Settings: it shows over the game.
        let loud = Answer {
            quiet_in_game: false,
            ..answer(vec![item(2, "Trading")])
        };
        assert_eq!(rig.take(loud, true).len(), 1);
    }

    #[test]
    fn nothing_shows_while_the_launcher_is_turned_off() {
        let mut rig = Rig::started();
        rig.take(answer(vec![item(1, "Forum")]), false);
        let off = Answer {
            enabled: false,
            ..answer(vec![item(2, "Trading")])
        };
        assert_eq!(rig.take(off.clone(), false), [Step::Remove("k1".into())]);
        assert!(rig.take(off, false).is_empty());
        assert!(rig.feed.shown_ids().is_empty());
    }

    #[test]
    fn read_elsewhere_takes_the_toast_away() {
        let mut rig = Rig::started();
        rig.take(answer(vec![item(1, "Trading"), item(2, "Trading"), item(3, "Forum")]), false);
        // One of two is left on it: new words, no new popup.
        assert_eq!(rig.take(read(&[1]), false), [toast("k1", "trading", "Title 2", "Body 2", true)]);
        // Also while a game runs.
        assert_eq!(rig.take(read(&[2, 3]), true), [Step::Remove("k1".into()), Step::Remove("k2".into())]);
        assert!(rig.feed.shown_ids().is_empty());
        assert!(!rig.feed.has("k1"));
    }

    #[test]
    fn a_click_opens_the_page_once_and_marks_a_single_item_read() {
        let mut rig = Rig::started();
        rig.take(answer(vec![item(1, "Trading"), item(2, "Forum"), item(3, "Forum")]), false);
        assert!(rig.feed.has("k1"));
        let single = Click {
            page: "/trading/1".into(),
            read: Some(id(1)),
        };
        assert_eq!(rig.feed.clicked("k1"), Some(single));
        assert_eq!(rig.feed.clicked("k1"), None);
        let group = Click {
            page: "/notifications?unread=1".into(),
            read: None,
        };
        assert_eq!(rig.feed.clicked("k2"), Some(group));
        assert_eq!(rig.feed.clicked("made-up"), None);
    }

    #[test]
    fn only_pages_of_the_site_open() {
        assert_eq!(page_of(Some("/u/76561198000000000?tab=a#b")), "/u/76561198000000000?tab=a#b");
        for href in [None, Some(""), Some("//evil.example"), Some("https://evil.example"), Some("/\\evil"), Some("/a\nb")] {
            assert_eq!(page_of(href), "/notifications", "{href:?}");
        }
    }

    #[test]
    fn toasts_windows_dropped_are_forgotten() {
        let mut rig = Rig::started();
        rig.take(answer(vec![item(1, "Trading"), item(2, "Forum")]), false);
        let up = HashSet::from(["k2".to_owned()]);
        rig.feed.keep(&up, rig.now);
        assert_eq!(rig.feed.shown_ids().len(), 2, "it may still be on the screen");
        rig.feed.keep(&up, rig.now + SETTLE);
        assert_eq!(rig.feed.shown_ids(), [id(2)]);
    }

    #[test]
    fn lists_stay_short_and_ids_are_checked() {
        let mut rig = Rig::started();
        for start in 0..20 {
            let items = (0..20).map(|n| item(start * 20 + n, "Trading")).collect();
            rig.take(answer(items), false);
        }
        assert_eq!(rig.feed.handled.len(), MAX_HANDLED);
        assert_eq!(rig.feed.shown_ids().len(), MAX_SHOWN_IDS);
        let odd = Item {
            id: "1&all=1".into(),
            ..item(1, "Forum")
        };
        assert!(rig.take(answer(vec![odd]), false).is_empty());
    }
}
