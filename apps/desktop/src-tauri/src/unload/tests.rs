use super::*;

const SHOWN: Seen = Seen { visible: true, minimized: false, focused: true };

#[test]
fn only_routes_are_kept() {
    assert_eq!(View::checked("#/content", 120.5).map(|v| v.scroll), Some(120.5));
    assert_eq!(View::checked("#/x", f64::NAN).map(|v| v.scroll), Some(0.0));
    assert_eq!(View::checked("#/x", -4.0).map(|v| v.scroll), Some(0.0));
    assert!(View::checked("/content", 0.0).is_none());
    assert!(View::checked(&format!("#{}", "a".repeat(600)), 0.0).is_none());
    assert!(View::checked("#/a\nb", 0.0).is_none());
}

#[test]
fn the_route_shown_wins_over_an_old_save() {
    let saved = View::checked("#/content", 300.0).unwrap_or_default();
    assert_eq!(saved.clone().settled(Some("/content")), saved);
    assert_eq!(saved.clone().settled(None), saved);
    let moved = saved.settled(Some("/servers"));
    assert_eq!((moved.hash.as_str(), moved.scroll), ("#/servers", 0.0));
}

#[test]
fn the_script_hands_the_view_to_the_page() {
    let view = View::checked("#/a\"b", 2.0).unwrap_or_default();
    assert_eq!(view.script(), r##"window.__TITAN_VIEW__ = {"hash":"#/a\"b","scroll":2.0};"##);
}

#[test]
fn a_maximized_or_minimized_window_keeps_its_restore_frame() {
    let rect = Some((PhysicalSize::new(1180, 760), PhysicalPosition::new(10, 20)));
    let other = Some((PhysicalSize::new(900, 600), PhysicalPosition::new(0, 0)));
    let frame = Frame::default().seen(rect, false, false);
    assert_eq!(frame, Frame { rect, maximized: false });
    assert_eq!(frame.seen(other, true, false), Frame { rect, maximized: true });
    assert_eq!(frame.seen(other, false, true), frame);
    assert_eq!(frame.seen(other, false, false).rect, other);
}

#[test]
fn the_stub_of_a_minimized_window_is_never_its_size() {
    let rect = Some((PhysicalSize::new(1180, 760), PhysicalPosition::new(10, 20)));
    let frame = Frame::default().seen(rect, false, false);
    // At 100% and at 500% display scale, with Windows saying "not minimized".
    for (width, height) in [(144, 19), (800, 140)] {
        let stub = Some((PhysicalSize::new(width, height), PhysicalPosition::new(-32000, -32000)));
        assert_eq!(frame.seen(stub, false, false), frame);
        assert_eq!(Frame::default().seen(stub, false, false).rect, None, "the size of tauri.conf.json");
    }
}

#[test]
fn a_place_on_no_monitor_is_not_used() {
    let screen = |x, y, width, height| (PhysicalPosition::new(x, y), PhysicalSize::new(width, height));
    let at = |x, y| Frame {
        rect: Some((PhysicalSize::new(1180, 760), PhysicalPosition::new(x, y))),
        maximized: false,
    };
    let laptop = screen(0, 0, 1920, 1080);
    let right = screen(1920, 0, 2560, 1440);
    let left = screen(-1920, 200, 1920, 1080);

    let second = at(2400, 300);
    assert_eq!(second.reachable(&[laptop, right]), second.rect);
    assert_eq!(second.reachable(&[laptop]), None, "unplugged");
    assert_eq!(at(-1500, 400).reachable(&[laptop, left]), at(-1500, 400).rect);
    assert_eq!(at(-1500, 400).reachable(&[laptop]), None);

    for (x, y) in [(-7, -7), (1700, 100), (-900, 100), (100, 1000)] {
        assert_eq!(at(x, y).reachable(&[laptop]), at(x, y).rect, "{x}, {y}: partly off the edge");
    }
    for (x, y) in [(1900, 100), (-1170, 100), (100, 1075), (100, -700)] {
        assert_eq!(at(x, y).reachable(&[laptop]), None, "{x}, {y}: no title bar to move it by");
    }
    assert_eq!(second.reachable(&[]), second.rect, "no answer about the monitors");
    assert_eq!(Frame::default().reachable(&[laptop]), None);
}

#[test]
fn the_window_goes_once_the_game_has_the_focus() {
    let mut game = Game::default();
    assert!(!game.tick(Some(true), false, Some(SHOWN)), "the player just pressed Play");
    let behind = Seen { focused: false, ..SHOWN };
    assert!(game.tick(Some(true), false, Some(behind)));
    assert!(!game.tick(Some(true), false, Some(behind)), "opened again during the match: it stays");
    assert!(game.tick(Some(true), false, Some(Seen { minimized: true, ..SHOWN })), "minimized while playing");
    assert!(!game.tick(Some(false), false, Some(behind)));
    assert!(!game.playing);
}

#[test]
fn the_game_watch_leaves_a_hidden_or_gone_window_and_unknown_states() {
    let mut game = Game::default();
    assert!(!game.tick(Some(true), false, None));
    assert!(!game.tick(Some(true), false, Some(Seen { focused: false, ..SHOWN })), "the start was seen without a window");
    let mut game = Game::default();
    assert!(!game.tick(None, false, Some(Seen { focused: false, ..SHOWN })));
    assert!(!game.playing);
    assert!(!game.tick(Some(true), false, Some(Seen { visible: false, minimized: true, focused: false })));
}

#[test]
fn the_window_stays_open_in_idle_mode() {
    let mut game = Game::default();
    let behind = Seen { focused: false, ..SHOWN };
    for window in [SHOWN, behind, Seen { minimized: true, ..behind }] {
        assert!(!game.tick(Some(true), true, Some(window)));
    }
    assert!(!game.playing, "minimizing it keeps it in the taskbar");
    // Closed, then PLAY: as always.
    assert!(!game.tick(Some(false), false, Some(behind)));
    assert!(game.tick(Some(true), false, Some(behind)));
}

#[test]
fn a_page_with_a_party_keeps_its_window() {
    let unload = Unload::default();
    let ticket = unload.bump();
    assert!(unload.may_go(ticket));
    unload.kept.store(true, Ordering::SeqCst);
    assert!(!unload.may_go(ticket));
    unload.kept.store(false, Ordering::SeqCst);
    assert!(unload.may_go(ticket));
    assert!(!unload.may_go(ticket + 1), "a later hide decides");
}

#[test]
fn only_the_latest_hide_lets_go() {
    let unload = Unload::default();
    let first = unload.bump();
    assert!(unload.current(first));
    let second = unload.bump();
    assert!(!unload.current(first));
    assert!(unload.current(second));
    assert!(!unload.keeps_running());
    unload.building.store(true, Ordering::SeqCst);
    assert!(unload.keeps_running());
}
