use super::*;

fn fav(id: &str, address: &str) -> FavoriteServer {
    FavoriteServer {
        address: address.into(),
        name: format!("Server {id}"),
        server_id: id.into(),
    }
}

fn item(id: &str, address: &str) -> AccountFavorite {
    AccountFavorite {
        server_id: id.into(),
        address: address.into(),
        name: format!("Server {id}"),
    }
}

fn change(id: &str, favorited: bool) -> FavoriteChange {
    FavoriteChange {
        server_id: id.into(),
        favorited,
        left_behind: false,
    }
}

fn ids(list: &[FavoriteServer]) -> Vec<&str> {
    list.iter().map(|f| f.server_id.as_str()).collect()
}

fn settings(owner: Option<&str>, favorites: Vec<FavoriteServer>) -> Settings {
    Settings {
        favorites,
        favorites_account: owner.map(str::to_owned),
        ..Settings::default()
    }
}

#[test]
fn the_first_sign_in_adds_this_pcs_favourites_without_duplicates() {
    let mut s = settings(None, vec![fav("a", "1.1.1.1:1"), fav("b", "2.2.2.2:1"), fav("", "9.9.9.9:1")]);
    adopt(&mut s, "u1");
    assert_eq!(s.favorites_pending, vec![change("a", true), change("b", true)]);
    assert_eq!(s.favorites_account.as_deref(), Some("u1"));
    for c in s.favorites_pending.clone() {
        settle(&mut s, &c, false);
    }
    // The account had b and c; it is newest first.
    let account = [item("a", "1.1.1.1:1"), item("c", "3.3.3.3:1"), item("b", "2.2.2.2:1")];
    assert_eq!(ids(&merged(&account, &s)), vec!["a", "b", "", "c"]);
}

#[test]
fn a_change_on_the_website_shows_here() {
    let s = settings(Some("u1"), vec![fav("a", "1.1.1.1:1"), fav("b", "2.2.2.2:1")]);
    // b was removed and c added on titan.tf.
    assert_eq!(ids(&merged(&[item("c", "3.3.3.3:1"), item("a", "1.1.1.1:1")], &s)), vec!["a", "c"]);
    assert!(merged(&[], &s).is_empty());
}

#[test]
fn changes_the_account_has_not_saved_win() {
    let mut s = settings(Some("u1"), vec![fav("a", "1.1.1.1:1"), fav("n", "4.4.4.4:1")]);
    note_change(&mut s, "n", true);
    note_change(&mut s, "b", true);
    note_change(&mut s, "b", false);
    assert_eq!(s.favorites_pending, vec![change("n", true), change("b", false)]);
    let account = [item("a", "1.1.1.1:1"), item("b", "2.2.2.2:1")];
    assert_eq!(ids(&merged(&account, &s)), vec!["a", "n"]);
}

#[test]
fn another_account_does_not_get_the_last_ones_favourites() {
    let mut s = settings(Some("u1"), vec![fav("a", "1.1.1.1:1"), fav("n", "4.4.4.4:1")]);
    // Signed out, then: n starred, b unstarred.
    note_change(&mut s, "n", true);
    note_change(&mut s, "b", false);
    adopt(&mut s, "u2");
    assert_eq!(s.favorites_pending, vec![change("n", true)]);
    assert_eq!(ids(&s.favorites), vec!["n"]);
    assert_eq!(ids(&merged(&[item("z", "5.5.5.5:1")], &s)), vec!["n", "z"]);
}

#[test]
fn stars_an_account_could_not_save_wait_for_that_account() {
    let starred = || {
        let mut s = settings(Some("u1"), vec![fav("a", "1.1.1.1:1"), fav("n", "4.4.4.4:1")]);
        note_change(&mut s, "a", true);
        assert!(leave_behind(&mut s) && !leave_behind(&mut s));
        // After the sign-out.
        note_change(&mut s, "n", true);
        s
    };
    let mut other = starred();
    adopt(&mut other, "u2");
    assert_eq!(other.favorites_pending, vec![change("n", true)]);
    assert_eq!(ids(&other.favorites), vec!["n"]);

    let mut same = starred();
    adopt(&mut same, "u1");
    assert_eq!(ids(&merged(&[], &same)), vec!["a", "n"], "back in, nothing is lost");
}

#[test]
fn signed_out_changes_stay_on_this_pc() {
    let mut s = settings(None, vec![fav("a", "1.1.1.1:1")]);
    note_change(&mut s, "a", true);
    assert!(s.favorites_pending.is_empty());
}

#[test]
fn a_refused_favourite_leaves_but_a_newer_change_stays() {
    let mut s = settings(Some("u1"), vec![fav("a", "1.1.1.1:1")]);
    note_change(&mut s, "a", true);
    settle(&mut s, &change("a", true), true);
    assert!(s.favorites.is_empty() && s.favorites_pending.is_empty());

    // Taken off again while the first change was on its way.
    note_change(&mut s, "b", false);
    settle(&mut s, &change("b", true), false);
    assert_eq!(s.favorites_pending, vec![change("b", false)]);
}

#[test]
fn an_address_only_favourite_takes_the_accounts_id() {
    let s = settings(Some("u1"), vec![fav("", "1.1.1.1:1")]);
    assert_eq!(merged(&[item("a", "1.1.1.1:1")], &s), vec![FavoriteServer {
        server_id: "a".into(),
        ..fav("", "1.1.1.1:1")
    }]);
}

#[test]
fn only_a_final_no_is_a_refusal() {
    let api = |status| AppError::Api {
        status,
        code: "X".into(),
        message: String::new(),
    };
    for status in [400, 404, 409] {
        assert!(is_refusal(&api(status)), "{status}");
    }
    for status in [401, 408, 429, 500, 503] {
        assert!(!is_refusal(&api(status)), "{status}");
    }
    assert!(!is_refusal(&AppError::NotSignedIn));
    let refused = |code: &str| AppError::Api {
        status: 403,
        code: code.into(),
        message: String::new(),
    };
    for code in ["AGE_CONFIRMATION_REQUIRED", "BANNED"] {
        assert!(!is_refusal(&refused(code)), "{code} can change");
    }
    assert!(is_refusal(&refused("SETTING_LOCKED")));
}

/// The whole round trip with a running API: a first sign-in, a star set
/// here, one set on the website, one taken off on either side.
/// `TITAN_TEST_SITE=http://localhost:3100 TITAN_TEST_COOKIE=... cargo test -- --ignored live_api`
#[tokio::test]
#[ignore = "needs a running API (TITAN_TEST_SITE, TITAN_TEST_COOKIE)"]
async fn live_api_round_trip() {
    let env = |name: &str| std::env::var(name).expect(name);
    let dir = tempfile::tempdir().expect("dir");
    let site = Settings {
        site_url: env("TITAN_TEST_SITE"),
        ..Settings::default()
    };
    let origin = site.site_origin();
    let state = AppState::new(site, dir.path().join("settings.json")).expect("state");
    let servers = crate::launcher::fetch_servers(&state).await.expect("servers");
    let pick = |i: usize| {
        let s = &servers[i];
        FavoriteServer::new(s.connect_target(), &s.alias, &s.server_id).expect("favourite")
    };
    let (first, second) = (pick(0), pick(1));
    *state.session.write().await = Some(crate::state::Session {
        origin,
        cookie: env("TITAN_TEST_COOKIE"),
    });
    let on_site = |id: String, on: bool| {
        let state = &state;
        async move {
            let path = format!("/servers/{id}/favorite");
            let body = json!({ "favorited": on });
            api::send(state, Method::PUT, &path, Some(&body), &api::new_idempotency_key()).await.expect("site");
        }
    };
    let site_list = || async {
        let list: AccountFavorites = api::get_json(&state, PATH).await.expect("list");
        list.items.into_iter().map(|i| i.server_id).collect::<Vec<_>>()
    };
    let here = || async { state.settings.read().await.favorites.iter().map(|f| f.server_id.clone()).collect::<Vec<_>>() };
    for id in site_list().await {
        on_site(id, false).await;
    }

    // The first sign-in sends this PC's favourite; one saved by address only gets its id.
    state.settings.write().await.favorites = vec![FavoriteServer {
        server_id: String::new(),
        ..first.clone()
    }];
    sync_state(&state, true).await.expect("first sync");
    assert_eq!(site_list().await, vec![first.server_id.clone()]);

    // A star on the website shows here.
    on_site(second.server_id.clone(), true).await;
    sync_state(&state, true).await.expect("pull");
    assert_eq!(here().await, vec![first.server_id.clone(), second.server_id.clone()]);

    // A star taken off here leaves the website.
    {
        let mut settings = state.settings.write().await;
        let on = crate::favorites::toggle(&mut settings.favorites, first.clone());
        assert!(!on);
        note_change(&mut settings, &first.server_id, on);
    }
    sync_state(&state, true).await.expect("push");
    assert_eq!(site_list().await, vec![second.server_id.clone()]);

    // And one taken off there leaves here, also after a restart.
    on_site(second.server_id.clone(), false).await;
    sync_state(&state, true).await.expect("pull removal");
    assert!(here().await.is_empty());
    let saved = Settings::load(&state.settings_path).await;
    assert!(saved.favorites.is_empty() && saved.favorites_pending.is_empty() && saved.favorites_account.is_some());
}

#[test]
fn reads_the_api_body() {
    let body = r#"{"items":[{"address":"1.2.3.4:27015","createdAt":"2026-12-15T10:00:00.000Z","live":null,"name":"Titan EU","seedingAlerts":true,"serverId":"6ade8b36c2f1a0b1c2d3e4f5"}],"nextCursor":null}"#;
    let list: AccountFavorites = serde_json::from_str(body).expect("parse");
    assert_eq!(list.items[0].server_id, "6ade8b36c2f1a0b1c2d3e4f5");
    assert_eq!(list.items[0].address, "1.2.3.4:27015");
}
