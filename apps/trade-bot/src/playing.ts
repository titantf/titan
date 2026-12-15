// Shows the bot as in-game (PLAYING_APP_ID) and never kicks another session
// of the account. Steam forgets the game on every logon; it also tells each
// session (`playingState`) whether another one is in a game. Sending a game
// while another session plays gets THIS session kicked (LoggedInElsewhere),
// so after a logon the bot waits for Steam's first playingState, and only
// falls back to sending the game if none arrives in time. While another
// session plays the bot sends nothing and takes over when it stops; the
// watchdog covers anything Steam drops silently.
import type { Logger } from "pino";

/** Re-send the game played this often (no-op while another session plays). */
export const PLAYING_WATCHDOG_MS = 10 * 60_000;
/** After a logon, wait this long for Steam's first playingState. */
export const PLAYING_STATE_GRACE_MS = 5000;
/** Our own game change echoes back as playingState: ignore it this long. */
const ECHO_THROTTLE_MS = 30_000;

export class PlayingStatus {
	private readonly appId: number;
	private readonly graceMs: number;
	private readonly canPlay: () => boolean;
	private readonly send: (apps: number[]) => void;
	private readonly log: Logger;
	/** Another session of the account (e.g. a desktop client) is playing. */
	private blocked = false;
	/** Logged on, Steam's first playingState not seen yet: send nothing. */
	private awaiting = false;
	private lastSent = 0;
	private graceTimer: ReturnType<typeof setTimeout> | null = null;
	private watchdog: ReturnType<typeof setInterval> | null = null;

	constructor(options: {
		appId: number;
		/** Logged on and not stopped. */
		canPlay: () => boolean;
		graceMs?: number;
		log: Logger;
		send: (apps: number[]) => void;
	}) {
		this.appId = options.appId;
		this.canPlay = options.canPlay;
		this.graceMs = options.graceMs ?? PLAYING_STATE_GRACE_MS;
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
		this.clearGrace();
	}

	/** steam-user `loggedOn`: the game is gone; ask Steam before sending it. */
	loggedOn(): void {
		this.blocked = false;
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
			if (!was) {
				this.log.info(
					{ playingApp },
					"another session of the account is in-game; not kicking it"
				);
			}
			return;
		}
		if (was) {
			this.log.info("the other session stopped playing; taking over");
		}
		if (first) {
			this.assert("logged-on");
		} else if (playingApp !== this.appId) {
			this.assert(was ? "unblocked" : "playing-state");
		}
	}

	/** Never forced: `send` must not kick another session. */
	private assert(reason: string): void {
		if (
			this.appId === 0 ||
			!this.canPlay() ||
			this.isAwaiting() ||
			this.isBlocked()
		) {
			return;
		}
		const now = Date.now();
		if (reason === "playing-state" && now - this.lastSent < ECHO_THROTTLE_MS) {
			return;
		}
		this.lastSent = now;
		try {
			this.send([this.appId]);
			this.log.info({ appId: this.appId, reason }, "showing as in-game");
		} catch (error) {
			this.log.warn({ err: error, reason }, "could not set the game played");
		}
	}

	private clearGrace(): void {
		if (this.graceTimer) {
			clearTimeout(this.graceTimer);
			this.graceTimer = null;
		}
	}
}
