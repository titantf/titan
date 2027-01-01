use super::pending::{is_late, waits_for, SIGN_IN_TTL};
use super::restore::rebind_moved;
use super::*;

#[test]
fn extracts_session_cookies_from_set_cookie() {
    let header = "hype.session_token=abc.def%3D; Max-Age=604800; Path=/; HttpOnly; SameSite=Lax, hype.session_data=xyz; Expires=Wed, 21 Oct 2026 07:28:00 GMT; Path=/, other=1";
    assert_eq!(
        parse_session_cookies(header).as_deref(),
        Some("hype.session_token=abc.def%3D; hype.session_data=xyz")
    );
    let secure = "__Secure-hype.session_token=t0k; Path=/; Secure";
    assert_eq!(
        parse_session_cookies(secure).as_deref(),
        Some("__Secure-hype.session_token=t0k")
    );
    assert_eq!(parse_session_cookies("foo=bar; Path=/"), None);
    assert_eq!(parse_session_cookies("hype.session_data=only"), None);
}

const STATE: &str = "0123456789abcdef0123456789abcdef";
const CODE: &str = "AbCdEfGhIjKlMnOpQrStUvWxYz012345";

#[test]
fn interprets_deep_links() {
    assert_eq!(
        parse_auth_deep_link(&format!("titan-desktop://auth?state={STATE}&code={CODE}")),
        DeepLinkAuth::Code {
            state: STATE.into(),
            code: CODE.into()
        }
    );
    assert_eq!(
        parse_auth_deep_link(&format!("titan-desktop://auth?state={STATE}&error=STEAM_STATE_MISMATCH")),
        DeepLinkAuth::Error {
            state: STATE.into(),
            code: "steam_state_mismatch".into()
        }
    );
    assert_eq!(
        parse_auth_deep_link(&format!("titan-desktop://auth?state={STATE}&error=%3Cb%3Ephish%3C%2Fb%3E")),
        DeepLinkAuth::Error {
            state: STATE.into(),
            code: "unknown".into()
        },
        "attacker-chosen text is never shown"
    );
    assert_eq!(
        parse_auth_deep_link(&format!("titan-desktop://auth?state={STATE}")),
        DeepLinkAuth::Error {
            state: STATE.into(),
            code: "missing_code".into()
        }
    );
    // No state: can't be ours. Old cookie hand-off links are ignored.
    assert_eq!(
        parse_auth_deep_link("titan-desktop://auth?cookie=hype.session_token%3Dabc"),
        DeepLinkAuth::Ignored
    );
    assert_eq!(parse_auth_deep_link(&format!("titan-desktop://auth?code={CODE}")), DeepLinkAuth::Ignored);
    assert_eq!(parse_auth_deep_link("https://evil/auth?state=x&code=y"), DeepLinkAuth::Ignored);
    assert_eq!(parse_auth_deep_link("titan-desktop://other"), DeepLinkAuth::Ignored);
}

#[test]
fn a_session_from_the_old_site_address_moves_with_it() {
    let old = Session {
        origin: "https://hype.titan.tf".into(),
        cookie: "__Secure-hype.session_token=abc".into(),
    };
    let moved = rebind_moved(&old).expect("moved");
    assert_eq!(moved.origin, "https://titan.tf");
    assert_eq!(moved.cookie, old.cookie);
    assert!(rebind_moved(&moved).is_none(), "already on titan.tf");
    let local = Session { origin: "http://localhost:3001".into(), ..old };
    assert!(rebind_moved(&local).is_none());
}

#[tokio::test]
async fn a_late_answer_only_drops_the_session_it_was_about() {
    let dir = tempfile::tempdir().expect("temp dir");
    let state = AppState::new(crate::settings::Settings::default(), dir.path().join("settings.json")).expect("state");
    let session = |cookie: &str| Session {
        origin: "https://titan.tf".into(),
        cookie: cookie.into(),
    };
    let (old, new) = (session("hype.session_token=old"), session("hype.session_token=new"));
    *state.session.write().await = Some(new.clone());
    assert!(!drop_session(&state, &old).await, "a sign-in finished meanwhile");
    assert_eq!(*state.session.read().await, Some(new.clone()));

    assert!(drop_session(&state, &new).await);
    assert_eq!(*state.session.read().await, None);
    assert!(!drop_session(&state, &new).await, "already signed out");
}

fn pending(started: Instant) -> PendingSignIn {
    PendingSignIn {
        state: STATE.into(),
        verifier: "v".into(),
        origin: "https://titan.tf".into(),
        url: url::Url::parse("https://titan.tf/api/auth/steam/sign-in").expect("url"),
        started,
        over: false,
    }
}

/// A slot whose sign-in was opened `age` ago; none on a PC that is up for less.
fn opened(age: Duration) -> Option<std::sync::Mutex<Option<PendingSignIn>>> {
    let started = Instant::now().checked_sub(age)?;
    Some(std::sync::Mutex::new(Some(pending(started))))
}

const OTHER_STATE: &str = "ffffffffffffffffffffffffffffffff";
const TOO_LONG: Duration = Duration::from_secs(SIGN_IN_TTL.as_secs() + 1);

#[test]
fn opening_the_browser_again_keeps_the_same_sign_in() {
    let slot = std::sync::Mutex::new(Some(pending(Instant::now())));
    let again = waiting_url(&slot, "https://titan.tf").expect("still waits");
    assert_eq!(again, pending(Instant::now()).url);
    assert!(take_pending(&slot, STATE).is_some(), "the first tab still counts");
    assert!(waiting_url(&slot, "https://titan.tf").is_none(), "used: a new one starts");

    let slot = std::sync::Mutex::new(Some(pending(Instant::now())));
    assert!(waiting_url(&slot, "http://localhost:3001").is_none(), "another site");
    if let Some(slot) = opened(TOO_LONG) {
        assert!(waiting_url(&slot, "https://titan.tf").is_none(), "out of time: a new one starts");
    }
}

#[test]
fn opening_the_browser_again_late_keeps_the_first_tab_and_starts_the_time_again() {
    let Some(slot) = opened(SIGN_IN_TTL - Duration::from_secs(30)) else { return };
    assert!(waits_for(&slot, STATE));
    assert!(waiting_url(&slot, "https://titan.tf").is_some(), "the same sign-in");
    let started = slot.lock().expect("lock").as_ref().expect("waits").started;
    assert!(started.elapsed() < Duration::from_secs(60), "its full time again");
    assert!(take_pending(&slot, STATE).is_some(), "the first tab still counts");
    assert!(!waits_for(&slot, STATE), "used");
}

#[test]
fn a_link_that_comes_too_late_is_told_from_one_to_ignore() {
    let restarted = std::sync::Mutex::new(None);
    assert!(is_late(&restarted, STATE), "the launcher restarted since");

    let waiting = std::sync::Mutex::new(Some(pending(Instant::now())));
    assert!(!is_late(&waiting, OTHER_STATE), "a forged link says nothing while one waits");
    assert!(take_pending(&waiting, STATE).is_some());
    assert!(!is_late(&waiting, STATE), "used, maybe still being finished");

    let cancelled = std::sync::Mutex::new(Some(pending(Instant::now())));
    cancel(&cancelled);
    assert!(!is_late(&cancelled, STATE), "the player gave it up");

    if let Some(expired) = opened(TOO_LONG) {
        assert!(take_pending(&expired, STATE).is_none());
        assert!(is_late(&expired, STATE), "out of time");
        assert!(is_late(&expired, OTHER_STATE), "from a sign-in before it");
        cancel(&expired);
        assert!(!is_late(&expired, STATE), "given up later");
    }
}

#[test]
fn pending_sign_in_is_single_use_and_bound_to_state() {
    let slot = std::sync::Mutex::new(Some(pending(Instant::now())));
    assert!(take_pending(&slot, OTHER_STATE).is_none(), "wrong state");
    assert!(waits_for(&slot, STATE), "a forged link doesn't cancel the sign-in");
    assert!(take_pending(&slot, STATE).is_some());
    assert!(take_pending(&slot, STATE).is_none(), "single use");

    let empty = std::sync::Mutex::new(None);
    assert!(take_pending(&empty, STATE).is_none(), "no sign-in started");

    if let Some(expired) = opened(TOO_LONG) {
        assert!(take_pending(&expired, STATE).is_none(), "expired");
    }
}

#[test]
fn cancel_also_counts_for_a_sign_in_that_is_being_finished() {
    let slot = std::sync::Mutex::new(Some(pending(Instant::now())));
    assert!(take_pending(&slot, STATE).is_some(), "its link came back");
    let before = cancels();
    cancel(&slot);
    assert_ne!(cancels(), before, "the exchange sees it");

    let waiting = std::sync::Mutex::new(Some(pending(Instant::now())));
    cancel(&waiting);
    assert!(take_pending(&waiting, STATE).is_none(), "a link that comes later is ignored");
}

#[test]
fn cancel_right_after_sign_in_starts_nothing() {
    let slot = std::sync::Mutex::new(None);
    let before = cancels();
    cancel(&slot);
    assert!(!begin(&slot, pending(Instant::now()), before), "cancelled before the browser opened");
    assert!(!waits_for(&slot, STATE));
}

#[test]
fn pkce_challenge_matches_rfc7636() {
    // RFC 7636 appendix B.
    assert_eq!(
        code_challenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"),
        "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"
    );
    let verifier = b64(&random_bytes::<32>().expect("random"));
    assert_eq!(verifier.len(), 43);
}

#[test]
fn the_account_carries_its_ban() {
    let me = |ban: &str| -> Account {
        let body = format!(r#"{{"user":{{"id":"u1","name":"Scout","image":null,"role":"user","steamId":null}}{ban}}}"#);
        serde_json::from_str(&body).expect("API body parses")
    };
    let banned = me(
        r#","ban":{"createdAt":"2026-12-01T00:00:00.000Z","expiresAt":null,"id":"20417","permanent":true,"reason":"Cheating"}"#,
    );
    // The UI receives it as the API sent it.
    let ui = serde_json::to_value(&banned).expect("serialize");
    assert_eq!(ui["ban"]["reason"], "Cheating");
    assert_eq!(ui["ban"]["permanent"], true);
    assert_eq!(ui["ban"]["createdAt"], "2026-12-01T00:00:00.000Z");
    assert!(ui["ban"]["expiresAt"].is_null());

    assert!(me(r#","ban":null"#).ban.is_none());
    assert!(me("").ban.is_none(), "an older server");
}

#[test]
fn the_account_carries_its_worn_flair() {
    let me = |flair: &str| -> serde_json::Value {
        let body = format!(r#"{{"user":{{"id":"u1","name":"Scout","image":null,"role":"user","steamId":null}}{flair}}}"#);
        let account: Account = serde_json::from_str(&body).expect("API body parses");
        serde_json::to_value(&account).expect("serialize")
    };
    let worn = me(r#","flair":{"hat":"hat-party","frame":"frame-ring"}"#);
    assert_eq!(worn["flair"]["hat"], "hat-party");
    assert_eq!(worn["flair"]["frame"], "frame-ring");

    // The window tells "not sent" from "sent" by the field itself.
    assert!(me(r#","flair":null"#).get("flair").is_none());
    assert!(me("").get("flair").is_none(), "an older server");
}

#[test]
fn the_account_carries_its_marks() {
    let me = |marks: &str| -> serde_json::Value {
        let body = format!(r#"{{"user":{{"id":"u1","name":"Scout","image":null,"role":"admin","steamId":null}}{marks}}}"#);
        let account: Account = serde_json::from_str(&body).expect("API body parses");
        serde_json::to_value(&account).expect("serialize")
    };
    let marked = me(
        r#","contributor":{"repos":[{"commits":3,"repo":"titantf/titan"}]},"profile":{"name":"Scout","plusUntil":"2099-01-01T00:00:00.000Z"}"#,
    );
    assert_eq!(marked["contributor"]["repos"][0]["commits"], 3);
    assert_eq!(marked["profile"]["plusUntil"], "2099-01-01T00:00:00.000Z");

    assert!(me(r#","contributor":null,"profile":{"plusUntil":null}"#)["profile"]["plusUntil"].is_null());
    let older = me("");
    assert!(older.get("contributor").is_none() && older.get("profile").is_none());
}

#[test]
fn staff_keep_their_role_behind_the_second_step() {
    let me = |two_step: &str| -> Account {
        let body = format!(r#"{{"user":{{"id":"u1","name":"Scout","image":null,"role":"user","steamId":null}}{two_step}}}"#);
        serde_json::from_str(&body).expect("API body parses")
    };
    let staff = me(r#","twoStep":{"enforceAt":null,"role":"mod","state":"setup"}"#);
    let ui = serde_json::to_value(&staff).expect("serialize");
    assert_eq!(ui["twoStep"]["role"], "mod");
    assert_eq!(ui["user"]["role"], "user");

    assert!(me(r#","twoStep":null"#).two_step.is_none());
    assert!(me("").two_step.is_none(), "an older server");
}
