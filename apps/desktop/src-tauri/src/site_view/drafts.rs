//! What the player typed on a titan.tf page and has not sent (#6395). The site
//! keeps it in the page's `sessionStorage`, which is gone with the view: when
//! they go to another page of the launcher, or the window is let go in the
//! tray. So it is read before the view closes and put into the next one. It
//! stays in this process's memory, and is forgotten when the account changes.

use std::collections::BTreeMap;

use url::Url;

type Items = BTreeMap<String, String>;

/// Set once in each view: a page opened later in it must not get text back
/// that the player has sent or cleared since.
const MARK: &str = "titan:launcher-drafts";
/// The last reload for a new build (`STALE_RELOAD_KEY` in
/// `apps/web/src/lib/stale-build.ts`): the next view starts without one.
const RELOADED: &str = "titan:stale-build-reload";
/// The most text kept, in characters; above it nothing is.
const MOST: usize = 1_000_000;

#[derive(Default)]
pub struct Drafts {
    /// The site they belong to, and what its page held.
    kept: Option<(String, Items)>,
    /// Counts the changes of account.
    account: u64,
}

impl Drafts {
    pub const fn new() -> Self {
        Self { kept: None, account: 0 }
    }

    /// Taken before the page is asked, for [`Self::keep`].
    pub fn ticket(&self) -> u64 {
        self.account
    }

    /// Keeps what the page of `origin` answered. No answer (`None`) leaves
    /// nothing, since older text may have been sent by now; a page that is not
    /// the site's (still loading) never took the text, so it stays.
    pub fn keep(&mut self, ticket: u64, origin: &Url, answer: Option<&str>) {
        if ticket != self.account {
            return;
        }
        match answer.map(read) {
            None => self.kept = None,
            Some(Some(items)) => self.kept = Some((site(origin), items)),
            Some(None) => {}
        }
    }

    /// Another account, or none: the text was not theirs.
    pub fn forget(&mut self) {
        self.kept = None;
        self.account += 1;
    }

    /// The script a new view runs before the page's own. Text that is there
    /// already is newer, so it stays.
    pub fn start_script(&self, origin: &Url) -> Option<String> {
        let (from, items) = self.kept.as_ref()?;
        if *from != site(origin) || items.is_empty() {
            return None;
        }
        let (site, mark, items) = (json(from)?, json(MARK)?, json(items)?);
        Some(format!(
            r#"(() => {{
    try {{
        if (self !== top || location.origin !== {site} || sessionStorage.getItem({mark}) !== null) return;
        sessionStorage.setItem({mark}, "1");
        for (const [key, text] of Object.entries({items}))
            if (sessionStorage.getItem(key) === null) sessionStorage.setItem(key, text);
    }} catch {{}}
}})()"#
        ))
    }
}

/// Answers the page's `sessionStorage` as JSON, or null on any other page.
pub fn read_script(origin: &Url) -> String {
    let site = json(&site(origin)).unwrap_or_else(|| "null".into());
    format!(
        r#"(() => {{
    try {{
        if (location.origin !== {site}) return null;
        const items = Object.entries(sessionStorage).filter(([key]) => key !== "{MARK}" && key !== "{RELOADED}");
        const text = JSON.stringify(Object.fromEntries(items));
        return text.length > {MOST} ? "{{}}" : text;
    }} catch {{
        return null;
    }}
}})()"#
    )
}

/// The webview hands the script's text over as JSON once more.
fn read(answer: &str) -> Option<Items> {
    let text = serde_json::from_str::<Option<String>>(answer).ok()??;
    serde_json::from_str(&text).ok()
}

fn site(origin: &Url) -> String {
    origin.origin().ascii_serialization()
}

fn json<T: serde::Serialize + ?Sized>(value: &T) -> Option<String> {
    serde_json::to_string(value).ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn url(link: &str) -> Url {
        Url::parse(link).expect("test link")
    }

    /// What the webview answers for a page that holds `items`.
    fn answer(items: &str) -> String {
        serde_json::to_string(items).expect("json")
    }

    #[test]
    fn typed_text_goes_to_the_next_view_of_the_same_site() {
        let titan = url("https://titan.tf/forum");
        let mut drafts = Drafts::new();
        assert_eq!(drafts.start_script(&titan), None);
        drafts.keep(drafts.ticket(), &titan, Some(&answer(r#"{"draft:reply":"hi \"you\""}"#)));
        let script = drafts.start_script(&titan).expect("a script");
        assert!(script.contains(r#"Object.entries({"draft:reply":"hi \"you\""})"#), "{script}");
        assert!(script.contains(r#"location.origin !== "https://titan.tf""#), "{script}");
        assert_eq!(drafts.start_script(&url("https://staging.titan.tf")), None);
        // Sent or cleared there: nothing comes back.
        drafts.keep(drafts.ticket(), &titan, Some(&answer("{}")));
        assert_eq!(drafts.start_script(&titan), None);
    }

    #[test]
    fn a_page_that_never_loaded_keeps_the_text_and_a_silent_one_drops_it() {
        let titan = url("https://titan.tf");
        let mut drafts = Drafts::new();
        drafts.keep(drafts.ticket(), &titan, Some(&answer(r#"{"a":"b"}"#)));
        for blank in ["null", "", "undefined"] {
            drafts.keep(drafts.ticket(), &titan, Some(blank));
            assert!(drafts.start_script(&titan).is_some(), "{blank:?}");
        }
        drafts.keep(drafts.ticket(), &titan, None);
        assert_eq!(drafts.start_script(&titan), None);
    }

    #[test]
    fn another_account_never_gets_it() {
        let titan = url("https://titan.tf");
        let mut drafts = Drafts::default();
        let asked = drafts.ticket();
        drafts.keep(asked, &titan, Some(&answer(r#"{"a":"b"}"#)));
        drafts.forget();
        assert_eq!(drafts.start_script(&titan), None);
        // The page answers after the sign-out.
        drafts.keep(asked, &titan, Some(&answer(r#"{"a":"b"}"#)));
        assert_eq!(drafts.start_script(&titan), None);
    }

    #[test]
    fn the_page_is_asked_only_on_the_site() {
        let script = read_script(&url("https://titan.tf/u/1"));
        assert!(script.contains(r#"location.origin !== "https://titan.tf""#), "{script}");
        assert!(script.contains(MARK) && script.contains(RELOADED), "{script}");
        assert!(script.contains(r#"? "{}" : text"#), "{script}");
    }
}
