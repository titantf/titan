use super::phase::{check, BLINK, LATE_AFTER, START_WINDOW};
use super::*;
use std::time::Duration;

/// Everything Idle mode may start TF2 with.
const ALL: Lent = Lent { screen: true, log: true };

#[test]
fn options_are_valves_own_and_end_in_connect() {
    assert_eq!(
        idle_options("203.0.113.10:27015", ALL).expect("ok"),
        "-windowed -w 640 -h 480 -condebug -low -novid -nosound -nojoy -nostartupsound -nobrowser +fps_max 30 +connect 203.0.113.10:27015"
    );
    assert_eq!(
        idle_options(" sea3.titan.tf:27015 ", Lent::default()).expect("ok"),
        "-low -novid -nosound -nojoy -nostartupsound -nobrowser +fps_max 30 +connect sea3.titan.tf:27015"
    );
    assert!(idle_options("[2001:db8::1]:27015", ALL).is_ok());
}

#[test]
fn nothing_else_rides_along_with_the_address() {
    for bad in [
        "",
        "203.0.113.10:27015 -insecure",
        "203.0.113.10:27015 +exec evil",
        "203.0.113.10:27015;quit",
        "203.0.113.10:27015\n+rcon",
        "titan.tf HK | MvM",
        "+connect",
        "203.0.113.10:0",
    ] {
        assert!(idle_options(bad, ALL).is_err(), "{bad:?}");
    }
}

#[test]
fn goes_through_steams_applaunch() {
    let ask = launcher::start(&idle_options("203.0.113.10:27015", Lent::default()).expect("ok")).expect("start");
    assert_eq!(
        ask.steam_args().join(" "),
        "-applaunch 440 -low -novid -nosound -nojoy -nostartupsound -nobrowser +fps_max 30 +connect 203.0.113.10:27015"
    );
}

/// What TF2 saves as the player's own is only there when it is given back
/// afterwards (`borrow`); what VAC refuses, never.
#[test]
fn nothing_vac_refuses_and_a_size_only_when_it_is_given_back() {
    let has = |lent: Lent, option: &str| {
        idle_options("203.0.113.10:27015", lent).expect("ok").split(' ').any(|word| word == option)
    };
    for option in ["-insecure", "-textmode", "-fullscreen", "-dxlevel"] {
        assert!(!has(ALL, option), "{option}");
    }
    for option in ["-windowed", "-w", "-h"] {
        assert!(has(ALL, option), "{option}");
        assert!(!has(Lent { screen: false, log: true }, option), "{option}");
    }
    assert!(!has(Lent { screen: true, log: false }, "-condebug"));
}

#[test]
fn says_whether_the_server_arrived() {
    const AT: &str = "203.0.113.10:27015";
    let line = |options: &str| format!(r#""C:\Steam\steamapps\common\Team Fortress 2\tf_win64.exe" -steam {options}"#);
    assert_eq!(check(&line(&format!("-windowed -w 1280 -console -low -novid +connect {AT}")), AT), Got::Server);
    assert_eq!(check(&line(&format!("+Connect \"{AT}\" -console")), AT), Got::Server);
    for options in ["", "-windowed -console", "-low +connect", "-low +connect 203.0.113.11:27015", AT] {
        assert_eq!(check(&line(options), AT), Got::NoServer, "{options}");
    }
}

#[test]
fn a_full_server_is_known_by_its_seats() {
    let seats = |players: u32, slots: u32| -> Server {
        serde_json::from_value(serde_json::json!({
            "id": "#1", "serverId": "a", "alias": "", "address": "203.0.113.10:27015",
            "live": true, "state": { "players": players, "slots": slots },
        }))
        .expect("server")
    };
    for plus in [true, false] {
        assert!(is_full(&seats(24, 24), plus));
        assert!(!is_full(&seats(23, 24), plus));
        assert!(!is_full(&seats(0, 0), plus), "a server that doesn't say");
        assert!(!is_full(&server(true, None), plus));
    }
}

/// #4289: ten seats, the last one kept for Titan+ and staff.
#[test]
fn the_kept_seats_are_only_for_titan_plus_and_staff() {
    let seats = |players: u32, connecting: u32| -> Server {
        serde_json::from_value(serde_json::json!({
            "id": "#1", "serverId": "a", "alias": "", "address": "203.0.113.10:27015", "live": true,
            "state": { "players": players, "connecting": connecting, "reserved": 1, "slots": 10 },
        }))
        .expect("server")
    };
    // Players on it, still loading, full with Titan+, full without.
    for (players, connecting, member, other) in [
        (8, 0, false, false),
        (9, 0, false, true),
        (10, 0, true, true),
        (8, 1, false, true),
        (8, 2, true, true),
    ] {
        let server = seats(players, connecting);
        assert_eq!(is_full(&server, true), member, "Titan+: {players} and {connecting}");
        assert_eq!(is_full(&server, false), other, "without: {players} and {connecting}");
    }
}

/// Only a sure "not there" lets the seats count, so the player's own seat
/// never shuts them out (#4289).
#[test]
fn knows_when_titan_cannot_tell_where_tf2_is() {
    let server = server(true, None);
    let seen = |game: serde_json::Value| seen_on(&server, &serde_json::from_value(game).expect("game"));
    assert_eq!(seen(serde_json::json!({ "address": "203.0.113.10:27015", "state": "server" })), Some(true));
    assert_eq!(seen(serde_json::json!({ "address": "203.0.113.11:27015", "state": "server" })), Some(false));
    assert_eq!(seen(serde_json::json!({ "address": null, "state": "menu" })), Some(false));
    assert_eq!(seen(serde_json::json!({ "address": null, "state": "server" })), None);
    assert_eq!(seen(serde_json::json!({ "address": null, "state": "unknown" })), None);
}

#[test]
fn knows_the_server_tf2_is_on_by_any_of_its_addresses() {
    let server: Server = serde_json::from_value(serde_json::json!({
        "id": "#1", "serverId": "a", "alias": "", "address": "idle.example.test:27015",
        "connectUrl": "steam://connect/203.0.113.10:27015", "live": true, "state": null,
    }))
    .expect("server");
    assert!(is_at(&server, "idle.example.test:27015"));
    assert!(is_at(&server, "203.0.113.10:27015"));
    for other in ["", "203.0.113.10:27016", "203.0.113.11:27015"] {
        assert!(!is_at(&server, other), "{other}");
    }
}

fn server(live: bool, locked: Option<bool>) -> Server {
    let state = locked.map(|locked| serde_json::json!({ "locked": locked }));
    serde_json::from_value(serde_json::json!({
        "id": "#1", "serverId": "a", "alias": "", "address": "203.0.113.10:27015",
        "live": live, "state": state,
    }))
    .expect("server")
}

#[test]
fn every_live_unlocked_server_can_be_picked() {
    assert!(can_idle_on(&server(true, Some(false))));
    assert!(can_idle_on(&server(true, None)));
    assert!(!can_idle_on(&server(true, Some(true))));
    assert!(!can_idle_on(&server(false, Some(false))));
}

#[test]
fn the_idle_client_is_known_until_it_closes() {
    let now = Instant::now();
    let start = Some(Phase::Starting(now, "203.0.113.10:27015".into()));
    let idle = || Look::Line("tf_win64.exe -low +connect 203.0.113.10:27015".into());
    let lost = || Look::Line("tf_win64.exe -windowed -console".into());
    let never = || panic!("looked at without a start");
    let unasked = || panic!("asked for the process without a need");
    // Waiting for Steam, then for the process, then running, then closed.
    assert_eq!(next(start.clone(), false, now + Duration::from_secs(5), never, unasked), start);
    assert_eq!(next(start.clone(), true, now, || Look::NotYet, unasked), start);
    let open = |got| Some(Phase::Open(Open::started(got)));
    assert_eq!(next(start.clone(), true, now, idle, unasked), open(Got::Server));
    // No server, or nothing to read: said so, never "running".
    assert_eq!(next(start.clone(), true, now, lost, unasked), open(Got::NoServer));
    assert_eq!(next(start.clone(), true, now, || Look::Unknown, unasked), open(Got::Unknown));
    // Each stays so, without another look, until TF2 closes.
    for (got, name) in [(Got::Server, "running"), (Got::NoServer, "noServer"), (Got::Unknown, "unknown")] {
        let open = open(got);
        assert_eq!(next(open.clone(), true, now, never, unasked), open);
        assert_eq!(next(open.clone(), false, now, never, || Some(false)), None);
        assert_eq!(serde_json::to_value(shown(open.as_ref(), now)).expect("json"), name);
    }
    // A start that never ran is forgotten; a TF2 nobody started here is not idle.
    assert_eq!(next(start.clone(), false, now + START_WINDOW, never, unasked), None);
    assert_eq!(next(None, true, now, never, unasked), None);
    // Until then it says when Steam takes too long.
    assert_eq!(shown(start.as_ref(), now), Some(IdlePhase::Starting));
    assert_eq!(shown(start.as_ref(), now + LATE_AFTER), Some(IdlePhase::Late));
}

/// One wrong "not running" from Steam must not end it while TF2 runs.
#[test]
fn a_blink_in_steams_note_does_not_end_it() {
    let now = Instant::now();
    let at = |seconds: u64| now + Duration::from_secs(seconds);
    let never = || panic!("looked at without a start");
    let open = Open { seat: Seat::In, ..Open::started(Got::Server) };
    let look = |phase: &Option<Phase>, running: bool, seconds: u64, process: Option<bool>| {
        next(phase.clone(), running, at(seconds), never, || process)
    };
    let first = Some(Phase::Open(open));
    // Its process is there: it stays, for as long as Steam is wrong.
    let blinked = look(&first, false, 0, Some(true));
    assert_eq!(blinked, Some(Phase::Open(Open { gone: Some(now), ..open })));
    assert_eq!(look(&blinked, false, 60, Some(true)), blinked);
    assert_eq!(look(&blinked, true, 61, None), first, "Steam is right again");
    // Nobody can see the process: it stays for a few seconds.
    let blinked = look(&first, false, 0, None);
    assert_eq!(look(&blinked, false, BLINK.as_secs() - 1, None), blinked);
    assert_eq!(look(&blinked, false, BLINK.as_secs(), None), None);
}

#[test]
fn says_where_the_open_tf2_stands() {
    let at = |got, seat| shown(Some(&Phase::Open(Open { got, kept: false, seat, gone: None })), Instant::now());
    for got in [Got::Server, Got::Unknown] {
        for (seat, name) in [
            (Seat::Joining, "joining"),
            (Seat::In, "running"),
            (Seat::Out, "notJoined"),
            (Seat::Left, "left"),
        ] {
            assert_eq!(serde_json::to_value(at(got, seat)).expect("json"), name);
        }
        // An ordinary game may be on any server: it doesn't idle.
        assert_eq!(at(Got::NoServer, Seat::In), Some(IdlePhase::NoServer));
    }
}

#[test]
fn only_tf2s_executables_are_stopped() {
    for name in ["tf_win64.exe", "TF.EXE", "tf.exe"] {
        assert!(is_tf2_exe(name), "{name}");
    }
    for name in ["hl2.exe", "tf2.exe", "steam.exe", "tf_win64.exe.bak", ""] {
        assert!(!is_tf2_exe(name), "{name}");
    }
}

/// A fake game: each process has `windows` and closes when asked or not.
#[derive(Default)]
struct Fake {
    processes: Vec<(u32, usize, bool)>,
    denied: bool,
    log: Vec<String>,
}

impl Game for Fake {
    type Process = (u32, usize, bool);

    fn find(&mut self) -> AppResult<Vec<Self::Process>> {
        if self.denied {
            return Err(AppError::invalid("admin"));
        }
        Ok(self.processes.clone())
    }

    fn ask_to_close(&mut self, &(id, windows, _): &Self::Process) -> usize {
        self.log.push(format!("close {id}"));
        windows
    }

    fn exits_within(&mut self, &(id, _, closes): &Self::Process, ms: u32) -> bool {
        self.log.push(format!("wait {id} {ms}"));
        closes
    }

    fn end(&mut self, &(id, ..): &Self::Process) -> AppResult<()> {
        self.log.push(format!("end {id}"));
        Ok(())
    }
}

#[test]
fn stop_asks_first_and_ends_only_a_client_that_ignores_it() {
    let mut polite = Fake { processes: vec![(7, 2, true)], ..Fake::default() };
    assert_eq!(stop_with(&mut polite).expect("stop"), Stopped::Closed);
    assert_eq!(polite.log, ["close 7", "wait 7 10000"]);

    let mut stubborn = Fake { processes: vec![(7, 1, false)], ..Fake::default() };
    assert_eq!(stop_with(&mut stubborn).expect("stop"), Stopped::Ended);
    assert_eq!(stubborn.log, ["close 7", "wait 7 10000", "end 7"]);
}

#[test]
fn a_client_with_no_window_is_ended_without_waiting() {
    let mut headless = Fake { processes: vec![(9, 0, false)], ..Fake::default() };
    assert_eq!(stop_with(&mut headless).expect("stop"), Stopped::Ended);
    assert_eq!(headless.log, ["close 9", "end 9"]);
}

#[test]
fn stop_without_a_process_or_access_ends_nothing() {
    let mut none = Fake::default();
    assert_eq!(stop_with(&mut none).expect("stop"), Stopped::NotFound);
    assert!(none.log.is_empty());
    let mut admin = Fake { processes: vec![(7, 1, false)], denied: true, ..Fake::default() };
    assert!(stop_with(&mut admin).is_err());
    assert!(admin.log.is_empty());
}
