//! Tests of [`super`]: which links the page may follow, its cookies and sign-in.

use super::*;

fn url(link: &str) -> Url {
    Url::parse(link).expect("test link")
}

fn at(link: &str) -> Step {
    step(&url("https://titan.tf"), &url(link), false)
}

#[test]
fn site_pages_stay_and_other_sites_leave() {
    assert_eq!(at("https://titan.tf/activity"), Step::Stay);
    assert_eq!(at("https://titan.tf/u/76561198000000000?tab=x#y"), Step::Stay);
    assert_eq!(at("about:blank"), Step::Stay);
    for other in [
        "https://example.com/",
        "http://titan.tf/",
        "https://titan.tf:8443/",
        "https://titan.tf.evil.example/",
        "https://media.titan.tf/a.png",
        "mailto:help@example.com",
    ] {
        assert_eq!(at(other), Step::Outside(url(other)), "{other}");
    }
}

#[test]
fn the_sites_steam_sign_in_becomes_the_launchers() {
    assert_eq!(at("https://titan.tf/api/auth/steam/sign-in?callbackURL=%2F"), Step::SignIn);
    assert_eq!(at("https://titan.tf/login?callbackURL=%2F"), Step::Stay);
}

#[test]
fn only_checked_steam_links_pass() {
    assert_eq!(at("steam://connect/20.205.106.123:27015"), Step::Connect("20.205.106.123:27015".into()));
    assert_eq!(at("steam://connect/eu1.titan.tf"), Step::Connect("eu1.titan.tf".into()));
    let friend = "steam://friends/add/76561198000000000";
    assert_eq!(at(friend), Step::Outside(url(friend)));
    for bad in [
        "steam://run/440",
        "steam://rungameid/440//-novid",
        "steam://connect/1.2.3.4/+exec",
        "steam://connect/1.2.3.4%20+quit",
        "steam://friends/add/1",
        "steam://friends/add/7656119800000000x",
    ] {
        assert_eq!(at(bad), Step::Refuse, "{bad}");
    }
}

#[test]
fn the_sites_join_link_joins_like_a_steam_link() {
    let join = |address: &str| at(&format!("https://titan.tf/api/servers/join?address={address}"));
    assert_eq!(join("mvm.titan.tf%3A27015"), Step::Connect("mvm.titan.tf:27015".into()));
    assert_eq!(join("mvm.titan.tf:27015"), Step::Connect("mvm.titan.tf:27015".into()));
    for bad in ["", "1.2.3.4%20%2Bquit", "a/b"] {
        assert_eq!(join(bad), Step::Refuse, "{bad}");
    }
    assert_eq!(at("https://titan.tf/api/servers/join"), Step::Refuse);
}

#[test]
fn files_scripts_and_unknown_links_are_refused() {
    for bad in ["file:///C:/Windows/system32/calc.exe", "javascript:alert(1)", "data:text/html,x", "tf.titan.desktop://auth", "blob:https://titan.tf/1"] {
        assert_eq!(at(bad), Step::Refuse, "{bad}");
    }
}

#[test]
fn video_frames_load_only_where_the_system_asks_about_frames() {
    let origin = url("https://titan.tf");
    let video = url("https://www.youtube-nocookie.com/embed/x");
    assert_eq!(step(&origin, &video, true), Step::Stay);
    assert_eq!(step(&origin, &video, false), Step::Outside(video.clone()));
    let other = url("https://example.com/frame");
    assert_eq!(step(&origin, &other, true), Step::Outside(other.clone()));
}

#[test]
fn the_page_starts_with_the_shell_and_theme_cookies_only() {
    assert_eq!(
        start_cookies(&url("https://titan.tf"), true),
        [
            "titan_shell=launcher; Domain=titan.tf; Path=/; SameSite=Lax; Secure",
            "titan_theme=dark; Domain=titan.tf; Path=/; SameSite=Lax; Secure",
        ]
    );
    let local = start_cookies(&url("http://localhost:3001"), false);
    assert_eq!(local[1], "titan_theme=light; Domain=localhost; Path=/; SameSite=Lax");
}

#[test]
fn the_session_goes_only_to_the_site_that_issued_it() {
    let session = Session {
        origin: "https://titan.tf".into(),
        cookie: "__Secure-hype.session_token=abc.sig%3D; __Secure-hype.session_data=cached".into(),
    };
    assert_eq!(
        session_pair(&url("https://titan.tf"), Some(&session)).as_deref(),
        Some("__Secure-hype.session_token=abc.sig%3D")
    );
    assert_eq!(session_pair(&url("http://localhost:3001"), Some(&session)), None, "another site");
    assert_eq!(session_pair(&url("https://titan.tf"), None), None, "signed out");
    let cached_only = Session { cookie: "__Secure-hype.session_data=cached".into(), ..session };
    assert_eq!(session_pair(&url("https://titan.tf"), Some(&cached_only)), None);
}

#[test]
fn the_page_is_signed_in_once_per_session() {
    assert!(needs_hand_off(Some("s=1"), None), "a new page");
    assert!(needs_hand_off(Some("s=2"), Some("s=1")), "signed in again as someone else");
    assert!(!needs_hand_off(Some("s=1"), Some("s=1")), "already signed in");
    assert!(!needs_hand_off(None, Some("s=1")), "signed out");
    assert!(!needs_hand_off(None, None));
}

#[test]
fn the_sign_in_link_carries_a_one_time_code_and_the_page_only() {
    let origin = url("https://titan.tf");
    let code = "a".repeat(24) + &"Z9".repeat(12);
    let link = hand_off_url(&origin, &code, &url("https://titan.tf/play?mode=mvm&x=a%26b#lobby")).expect("link");
    assert_eq!(link.origin(), origin.origin());
    assert_eq!(link.path(), "/api/auth/launcher/web");
    let pairs: Vec<(String, String)> = link.query_pairs().map(|(k, v)| (k.into_owned(), v.into_owned())).collect();
    assert_eq!(
        pairs,
        [("code".to_owned(), code.clone()), ("next".to_owned(), "/play?mode=mvm&x=a%26b".to_owned())]
    );
    assert_eq!(link.fragment(), Some("lobby"));
    assert!(!link.as_str().contains("session_token"));
    // The link stays a page of the site, so the webview follows it.
    assert_eq!(step(&origin, &link, false), Step::Stay);
    let home = hand_off_url(&origin, &code, &url("https://titan.tf/")).expect("home");
    assert_eq!(home.query(), Some(format!("code={code}&next=%2F").as_str()));
}

#[test]
fn a_bad_code_or_another_sites_page_makes_no_link() {
    let origin = url("https://titan.tf");
    let page = url("https://titan.tf/play");
    let long = "a".repeat(49);
    let sneaky = format!("{}&next=//x", "a".repeat(38));
    for bad in ["", "short", long.as_str(), sneaky.as_str(), &"é".repeat(24)[..]] {
        assert!(hand_off_url(&origin, bad, &page).is_err(), "{bad}");
    }
    assert!(hand_off_url(&origin, &"a".repeat(48), &url("https://evil.example/play")).is_err());
}

#[test]
fn the_page_area_must_be_on_screen() {
    let area = Area { x: 232.0, y: 48.0, width: 900.5, height: 600.0 };
    assert!(area.check().is_ok());
    assert!(Area { width: 0.0, ..area }.check().is_err());
    assert!(Area { x: -1.0, ..area }.check().is_err());
    assert!(Area { height: f64::NAN, ..area }.check().is_err());
    assert!(Area { width: f64::INFINITY, ..area }.check().is_err());
}

#[test]
fn a_site_page_has_a_route_in_the_launcher() {
    let titan = url("https://titan.tf");
    let route = |page: &str| route_of(&titan, &url(page));
    assert_eq!(route("https://titan.tf/").as_deref(), Some("#site/"));
    assert_eq!(route("https://titan.tf/forum/t/12?page=2#post-3").as_deref(), Some("#site/forum/t/12?page=2#post-3"));
    for other in ["about:blank", "https://example.com/a", "https://titan.tf/api/auth/launcher/web?code=x&next=%2F"] {
        assert_eq!(route(other), None, "{other}");
    }
}
