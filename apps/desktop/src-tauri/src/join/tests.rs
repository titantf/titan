use std::io::{Error, ErrorKind};

use super::*;

async fn found(ips: &[&str], port: u16) -> std::io::Result<Vec<SocketAddr>> {
    Ok(ips.iter().map(|ip| SocketAddr::new(ip.parse().expect("ip"), port)).collect())
}

async fn no_dns() -> std::io::Result<Vec<SocketAddr>> {
    Err(Error::new(ErrorKind::TimedOut, "no DNS"))
}

#[tokio::test]
async fn numbers_are_never_looked_up() {
    for address in ["203.0.113.7:27015", "203.0.113.7", "[2001:db8::1]:27015"] {
        let kept = numeric(address, |_, _| no_dns()).await;
        assert_eq!(kept.expect("kept"), address);
    }
}

#[tokio::test]
async fn a_name_becomes_its_ipv4_address() {
    let named = numeric("MvM.example.test:27016", |name, port| async move {
        assert_eq!(name, "mvm.example.test");
        found(&["2001:db8::1", "203.0.113.7"], port).await
    });
    assert_eq!(named.await.expect("address"), "203.0.113.7:27016");
    let no_port = numeric("x1000.example.test", |_, port| async move { found(&["203.0.113.8"], port).await });
    assert_eq!(no_port.await.expect("address"), "203.0.113.8:27015");
}

#[tokio::test]
async fn the_last_answer_serves_while_dns_is_down() {
    let first = numeric("kept.example.test:27015", |_, port| async move { found(&["203.0.113.9"], port).await });
    first.await.expect("address");
    let again = numeric("Kept.example.test:27020", |_, _| no_dns()).await;
    assert_eq!(again.expect("kept"), "203.0.113.9:27020");
}

#[tokio::test]
async fn an_unknown_name_is_an_error_never_a_link() {
    let failed = numeric("gone.example.test:27015", |_, _| no_dns()).await.expect_err("no address");
    assert_eq!(failed.friendly(), NOT_FOUND);
    let blocked = numeric("blocked.example.test", |_, port| async move { found(&["0.0.0.0"], port).await });
    assert!(blocked.await.is_err(), "a blocked name");
    let six = numeric("six.example.test", |_, port| async move { found(&["2001:db8::1"], port).await });
    assert!(six.await.is_err(), "TF2 has no IPv6");
}

#[test]
fn play_after_a_join_keeps_the_server() {
    assert_eq!(with_join("-novid", None), "-novid");
    assert_eq!(with_join(" -novid ", Some("203.0.113.7:27015")), "-novid +connect 203.0.113.7:27015");
    assert_eq!(with_join("", Some("203.0.113.7:27015")), "+connect 203.0.113.7:27015");
    assert_eq!(
        start(&with_join("", Some("203.0.113.7:27015"))).expect("start").steam_args(),
        ["-applaunch", "440", "+connect", "203.0.113.7:27015"]
    );
}

#[test]
fn only_the_players_own_click_ends_idle_mode_and_opens_tf2() {
    assert!(Place::Window.is_click() && Place::Tray.is_click());
    assert!(!Place::Auto.is_click() && !Place::Idle.is_click());
    assert!(reopens_for_auto(Place::Auto, Some(false)) && !reopens_for_auto(Place::Auto, Some(true)));
    assert!(!reopens_for_auto(Place::Auto, None) && !reopens_for_auto(Place::Window, Some(false)));
}

#[test]
fn an_open_quote_does_not_swallow_the_join() {
    let options = with_join(&close_quote("-novid +name \"My name".into()), Some("203.0.113.7:27015"));
    assert_eq!(
        start(&options).expect("start").steam_args(),
        ["-applaunch", "440", "-novid", "+name", "My name", "+connect", "203.0.113.7:27015"]
    );
}

#[test]
fn clicks_wait_until_idle_modes_start_is_stopped() {
    for from in [Place::Window, Place::Tray] {
        assert_eq!(check_idle(from, true).expect_err("refused").friendly(), STOP_IDLE);
        assert!(check_idle(from, false).is_ok());
    }
    assert!(check_idle(Place::Auto, true).is_ok() && check_idle(Place::Idle, true).is_ok());
}

#[test]
fn a_replaced_join_is_quiet_but_idle_mode_hears_of_it() {
    for from in [Place::Window, Place::Tray, Place::Auto] {
        assert!(replaced(from).is_ok(), "{}", from.name());
    }
    assert!(matches!(replaced(Place::Idle), Err(AppError::Cancelled)));
}

#[test]
fn a_later_play_takes_the_join_over() {
    *locked(&WAITING) = Some((1, "203.0.113.7:27015".into()));
    carry_join(2);
    end_join(1);
    assert_eq!(*locked(&WAITING), Some((2, "203.0.113.7:27015".into())), "the join's own end keeps it");
    end_join(2);
    assert_eq!(*locked(&WAITING), None);
    carry_join(3);
    assert_eq!(*locked(&WAITING), None);
}

#[test]
fn a_start_that_a_newer_click_replaced_is_over() {
    // Not `forget`: another test looks at the join it would clear.
    let click = next_click();
    assert!(still_newest(click).is_ok());
    next_click();
    assert!(matches!(still_newest(click), Err(AppError::Cancelled)));
}

#[test]
fn the_sites_join_link_names_the_address() {
    let link = |text: &str| asked_address(&Url::parse(text).expect("link"));
    assert_eq!(link("https://titan.tf/api/servers/join?address=mvm.titan.tf%3A27015"), "mvm.titan.tf:27015");
    assert_eq!(link("https://titan.tf/api/servers/join"), "");
}
