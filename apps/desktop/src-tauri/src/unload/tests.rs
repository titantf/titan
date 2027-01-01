use std::cell::Cell;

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
fn the_titan_page_the_player_was_on_opens_again() {
    let saved = |hash: &str| View::checked(hash, 9.0).unwrap_or_default();
    for (shown, site, back) in [
        ("#site/forum", Some("#site/forum/t/12?page=2#post-3"), "#site/forum/t/12?page=2#post-3"),
        ("#servers", Some("#site/servers"), "#site/servers"),
        ("#site/forum", Some("#site/forum"), "#site/forum"),
        ("#site/forum", None, "#site/forum"),
        ("#home", Some("#site/forum"), "#home"),
    ] {
        assert_eq!(saved(shown).on_site(site).hash, back, "{shown} {site:?}");
    }
    let long = format!("#site/{}", "a".repeat(600));
    assert_eq!(saved("#site/forum").on_site(Some(&long)).hash, "#site/forum");
}

#[test]
fn typed_text_stays_with_the_view_on_any_route() {
    let typed = View { memory: Some("{}".into()), ..View::checked("#chat", 0.0).unwrap_or_default() };
    assert_eq!(typed.clone().settled(Some("home")).memory, typed.memory);
    assert_eq!(typed.clone().settled(Some("site/u/1")).on_site(Some("#site/u/2")).memory, typed.memory);
    assert!(typed.script().ends_with(r#","memory":"{}"};"#), "{}", typed.script());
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

/// #5653: it hid itself a few seconds after it was opened.
#[test]
fn a_launcher_opened_during_the_match_stays() {
    let behind = Seen { focused: false, ..SHOWN };
    let mut game = Game::found(Some(true));
    assert!(game.playing);
    for window in [SHOWN, behind, behind] {
        assert!(!game.tick(Some(true), false, Some(window)));
    }
    assert!(game.tick(Some(true), false, Some(Seen { minimized: true, ..behind })), "minimized while playing");
    // The next match is a start like any other.
    assert!(!game.tick(Some(false), false, Some(behind)));
    assert!(game.tick(Some(true), false, Some(behind)));
    for before in [Some(false), None] {
        assert!(Game::found(before).tick(Some(true), false, Some(behind)), "{before:?}: TF2 started after it");
    }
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

/// Two monitors side by side, and a window that Windows resizes when it gets
/// to a monitor with another scale: at once, or only when it is shown.
struct TwoScreens {
    /// The scale of the main monitor and of the one from x = 1920.
    scales: (f64, f64),
    at_once: bool,
    at: Cell<PhysicalPosition<i32>>,
    size: Cell<PhysicalSize<u32>>,
    scale: Cell<f64>,
}

impl TwoScreens {
    /// Built anew: hidden, on the main monitor, at the size of tauri.conf.json.
    fn built(scales: (f64, f64), at_once: bool) -> Self {
        Self {
            scales,
            at_once,
            at: Cell::new(PhysicalPosition::new(300, 100)),
            size: Cell::new(PhysicalSize::new(1180, 760)),
            scale: Cell::new(scales.0),
        }
    }

    /// Windows tells the window about the scale of its monitor.
    fn rescaled(&self) {
        let now = if self.at.get().x < 1920 { self.scales.0 } else { self.scales.1 };
        let factor = now / self.scale.replace(now);
        let size = self.size.get();
        let grown = |length: u32| (f64::from(length) * factor).round() as u32;
        self.size.set(PhysicalSize::new(grown(size.width), grown(size.height)));
    }
}

impl Placed for TwoScreens {
    fn place(&self, position: PhysicalPosition<i32>) {
        self.at.set(position);
        if self.at_once {
            self.rescaled();
        }
    }

    fn resize(&self, size: PhysicalSize<u32>) {
        self.size.set(size);
    }

    fn scale(&self) -> Option<f64> {
        Some(self.scale.get())
    }
}

/// #5119: it came back 1.5 times larger, and larger again each time.
#[test]
fn a_window_on_a_screen_with_another_scale_keeps_its_size() {
    let mine = PhysicalSize::new(1500, 900);
    for scales in [(1.0, 1.5), (1.5, 1.0), (1.0, 1.0)] {
        for at_once in [true, false] {
            for x in [40, 2400] {
                let place = PhysicalPosition::new(x, 200);
                let mut saved = mine;
                for time in 1..=3 {
                    let window = TwoScreens::built(scales, at_once);
                    put_back(&window, saved, place);
                    let hidden = window.scale();
                    window.rescaled(); // It is shown.
                    size_after_shown(&window, saved, hidden);
                    saved = window.size.get();
                    assert_eq!(saved, mine, "{scales:?}, at once {at_once}, x {x}, time {time}");
                    assert_eq!(window.at.get(), place);
                }
            }
        }
    }
}
