// Shows the bot as in-game (PLAYING_APP_ID) and never kicks another session
// of the account. Steam forgets the game on every logon; it also tells each
// session (`playingState`) whether another one is in a game. Sending a game
// while another session plays gets THIS session kicked (LoggedInElsewhere),
// so after a logon the bot waits for Steam's first playingState, and only
// falls back to sending the game if none arrives in time. While another
// session plays the bot sends nothing; once it stops, the bot waits
// PLAYING_YIELD_MS more before it takes over (a person or proof client that
// restarts the game must not find the bot in its way, #465). Being kicked
// (LoggedInElsewhere) starts the same wait. The watchdog covers anything
// Steam drops silently. The game is never forced (no kickPlayingSession).
//
// With an idle server the game carries that server's address, so Steam shows
// the bot in TF2 on it with Join Game for friends (#1332). `setAway` lets the
// idle seat (idle-seat.ts) take the game off while the bot works, and `moveTo`
// follows the server's live record (idle-record.ts).
import type { Logger } from "pino";

/** Re-send the game played this often (no-op while another session plays). */
export const PLAYING_WATCHDOG_MS = 10 * 60_000;
/** After a logon, wait this long for Steam's first playingState. */
export const PLAYING_STATE_GRACE_MS = 5000;
/** Our own game change echoes back as playingState: ignore it this long. */
const ECHO_THROTTLE_MS = 30_000;

/** One steam-user gamesPlayed entry: an app id, or the app on a game server. */
export type GamePlayed =
	number | { game_id: number; game_ip_address: number; game_port: number };

export interface PlayingOptions {
	appId: number;
	/** Logged on and not stopped. */
	canPlay: () => boolean;
	/** What to send instead of the bare app id (the idle server); null: nothing until `moveTo`. */
	game?: GamePlayed | null;
	graceMs?: number;
	/** Name of the idle server, for the log. */
	label?: string;
	log: Logger;
	send: (apps: GamePlayed[]) => void;
	/** No game this long after another session played or kicked the bot. */
	yieldMs?: number;
}

export class PlayingStatus {
	private readonly appId: number;
	private game: GamePlayed | null;
	private readonly graceMs: number;
	private readonly yieldMs: number;
	private readonly label: string | undefined;
	private readonly canPlay: () => boolean;
	private readonly send: (apps: GamePlayed[]) => void;
	private readonly log: Logger;
	/** Another session of the account (e.g. a desktop client) is playing. */
	private blocked = false;
	/** Logged on, Steam's first playingState not seen yet: send nothing. */
	private awaiting = false;
	/** The idle seat took the game off while the bot works. */
	private away = false;
	/** Our game is on: sent, and not taken off, taken over or lost at logon. */
	private showing = false;
	/** No game before this time (another session played or kicked the bot). */
	private yieldUntil = 0;
	private lastSent = 0;
	private graceTimer: ReturnType<typeof setTimeout> | null = null;
	private yieldTimer: ReturnType<typeof setTimeout> | null = null;
	private watchdog: ReturnType<typeof setInterval> | null = null;

	constructor(options: PlayingOptions) {
		this.appId = options.appId;
		this.game = options.game === undefined ? options.appId : options.game;
		this.canPlay = options.canPlay;
		this.graceMs = options.graceMs ?? PLAYING_STATE_GRACE_MS;
		this.yieldMs = options.yieldMs ?? 0;
		this.label = options.label;
		this.log = options.log;
		this.send = options.send;
	}

	/** Read through methods: these flags change from event handlers. */
	private isBlocked(): boolean {
		return this.blocked;
	}

	private isAwaiting(): boolean {
		return this.awaiting;
	}

	private isAway(): boolean {
		return this.away;
	}

	private isShowing(): boolean {
		return this.showing;
	}

	start(): void {
		if (this.appId > 0) {
			this.watchdog = setInterval(
				() => this.assert("watchdog"),
				PLAYING_WATCHDOG_MS
			);
		}
	}

	stop(): void {
		if (this.watchdog) {
			clearInterval(this.watchdog);
			this.watchdog = null;
		}
		if (this.yieldTimer) {
			clearTimeout(this.yieldTimer);
			this.yieldTimer = null;
		}
		this.clearGrace();
	}

	/** steam-user `loggedOn`: the game is gone; ask Steam before sending it. */
	loggedOn(): void {
		this.blocked = false;
		this.showing = false;
		this.clearGrace();
		if (this.appId === 0) {
			return;
		}
		this.awaiting = true;
		this.graceTimer = setTimeout(() => {
			this.graceTimer = null;
			if (!this.isAwaiting()) {
				return;
			}
			this.awaiting = false;
			this.assert("no-playing-state");
		}, this.graceMs);
	}

	/** steam-user `playingState`. */
	onPlayingState(blocked: boolean, playingApp: number): void {
		const first = this.isAwaiting();
		if (first) {
			this.awaiting = false;
			this.clearGrace();
		}
		const was = this.isBlocked();
		this.blocked = blocked;
		if (blocked) {
			this.showing = false;
			this.holdOff();
			if (!was) {
				this.log.info(
					{ playingApp },
					"another session of the account is in-game; not kicking it"
				);
			}
			return;
		}
		if (was) {
			this.holdOff();
			this.log.info(
				{ waitMs: this.yieldMs },
				"the other session stopped playing; taking over after the wait"
			);
		}
		if (first) {
			this.assert("logged-on");
		} else if (playingApp !== this.appId) {
			this.assert(was ? "unblocked" : "playing-state");
		}
	}

	/** steam-user error LoggedInElsewhere: another session took the account's game. */
	kicked(): void {
		this.showing = false;
		this.holdOff();
		this.log.info(
			{ waitMs: this.yieldMs },
			"kicked by another session of the account; no game until the wait is over"
		);
	}

	/** The idle seat: take the game off for work (true), or put it back (false). */
	setAway(away: boolean, reason: string): void {
		if (away === this.isAway()) {
			return;
		}
		this.away = away;
		if (!away) {
			this.assert(reason);
			return;
		}
		this.takeOff(reason, "left the game server for work");
	}

	/** The idle server has another address now; null: it is gone, so show no game. */
	moveTo(game: GamePlayed | null): void {
		this.game = game;
		if (game === null) {
			this.takeOff("server-gone", "the game server is gone: no game shown");
			return;
		}
		this.assert("server-address");
	}

	private takeOff(reason: string, message: string): void {
		if (!this.isShowing()) {
			return;
		}
		this.showing = false;
		if (!this.canPlay()) {
			return;
		}
		try {
			this.send([]);
			this.log.info({ reason, server: this.label }, message);
		} catch (error) {
			this.log.warn({ err: error, reason }, "could not clear the game played");
		}
	}

	private holdOff(): void {
		this.yieldUntil = Math.max(this.yieldUntil, Date.now() + this.yieldMs);
	}

	/** Never forced: `send` must not kick another session. */
	private assert(reason: string): void {
		const { game } = this;
		if (
			game === null ||
			this.appId === 0 ||
			!this.canPlay() ||
			this.isAwaiting() ||
			this.isBlocked() ||
			this.isAway()
		) {
			return;
		}
		const now = Date.now();
		if (now < this.yieldUntil) {
			this.waitOutYield(this.yieldUntil - now);
			return;
		}
		if (reason === "playing-state" && now - this.lastSent < ECHO_THROTTLE_MS) {
			return;
		}
		this.lastSent = now;
		try {
			// A copy: steam-user rewrites game_ip_address in the object it gets.
			const showing = this.isShowing();
			this.send([typeof game === "number" ? game : { ...game }]);
			this.showing = true;
			if (showing) {
				this.log.debug({ reason }, "game played sent again");
			} else if (this.label) {
				this.log.info(
					{ appId: this.appId, reason, server: this.label },
					"idling on the game server"
				);
			} else {
				this.log.info({ appId: this.appId, reason }, "showing as in-game");
			}
		} catch (error) {
			this.log.warn({ err: error, reason }, "could not set the game played");
		}
	}

	/** Try again when the wait is over (it is checked again then). */
	private waitOutYield(ms: number): void {
		if (this.yieldTimer) {
			return;
		}
		this.yieldTimer = setTimeout(() => {
			this.yieldTimer = null;
			this.assert("wait-over");
		}, ms + 1000);
	}

	private clearGrace(): void {
		if (this.graceTimer) {
			clearTimeout(this.graceTimer);
			this.graceTimer = null;
		}
	}
}
