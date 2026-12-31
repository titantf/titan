//! When TF2 sends the launcher's window to the tray.

/// What the watch saw of the window.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Seen {
    pub visible: bool,
    pub minimized: bool,
    pub focused: bool,
}

/// TF2 as the watch knows it.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Game {
    /// TF2 runs and is played, so not Idle mode's.
    pub playing: bool,
    /// The game started and the window has not gone to the tray yet.
    hide_pending: bool,
}

impl Game {
    /// TF2 as it was when the launcher started. One that ran already has not
    /// just started: the player opened the launcher over it (#5653).
    pub fn found(running: Option<bool>) -> Self {
        Self { playing: running == Some(true), hide_pending: false }
    }

    /// One look at the game (`None`: Steam could not tell) and the window;
    /// true when the window should go to the tray now. `idle`: Idle mode
    /// started the TF2 that runs.
    pub fn tick(&mut self, running: Option<bool>, idle: bool, window: Option<Seen>) -> bool {
        let Some(running) = running.map(|running| running && !idle) else { return false };
        if running && !self.playing {
            self.hide_pending = true;
        }
        self.playing = running;
        if !running {
            self.hide_pending = false;
            return false;
        }
        let Some(seen) = window.filter(|seen| seen.visible) else {
            self.hide_pending = false;
            return false;
        };
        let hide = seen.minimized || (self.hide_pending && !seen.focused);
        if hide {
            self.hide_pending = false;
        }
        hide
    }
}
