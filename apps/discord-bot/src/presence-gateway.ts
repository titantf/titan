// A minimal Discord Gateway client that keeps the bot online: it identifies
// with a presence, heartbeats, and resumes or reconnects when Discord asks or
// the connection dies. It asks for no intents unless told to (the DM help card
// asks for DIRECT_MESSAGES) and hands other events to `onEvent`. When Discord
// refuses privileged intents (4014) it drops them and connects again without
// them, once. Everything it touches from the outside (socket,
// timers, randomness, logging, the fatal stop) is passed in, so the tests
// drive it with a fake socket and fake timers. Same client as Renown's
// presence service (renown apps/discord/src/presence-gateway.ts).
//
// The token is only ever put into the IDENTIFY and RESUME frames. It is never
// logged, never part of an error and never in the health answer.

import { field, type GatewayPayload, parsePayload } from "./gateway-payload";
import { privilegedIn } from "./intents";

export { Intent } from "./intents";

export const GATEWAY_URL = "wss://gateway.discord.gg/?v=10&encoding=json";
const GATEWAY_QUERY = "v=10&encoding=json";
const TRAILING_SLASHES = /\/+$/;

/** Gateway opcodes this client sends or reads. */
export const Op = {
	Dispatch: 0,
	Heartbeat: 1,
	HeartbeatAck: 11,
	Hello: 10,
	Identify: 2,
	InvalidSession: 9,
	Reconnect: 7,
	Resume: 6,
} as const;

/**
 * Close codes after which reconnecting cannot help: a bad token (4004), a bad
 * shard (4010, 4011), a bad API version (4012) or bad intents (4013, 4014).
 */
export const FATAL_CLOSE_CODES: ReadonlyMap<number, string> = new Map([
	[4004, "authentication failed: DISCORD_BOT_TOKEN is wrong or was reset"],
	[4010, "invalid shard"],
	[4011, "sharding required"],
	[4012, "invalid API version"],
	[4013, "invalid intents"],
	[4014, "disallowed intents"],
]);

/** Close codes after which the old session cannot be resumed. */
const FRESH_SESSION_CLOSE_CODES = new Set([4007, 4009]);

/**
 * Tries to resume before a new session is made on the main address (about half
 * a minute): the old session's own server may be the one that is away.
 */
const MAX_RESUME_TRIES = 5;

/**
 * How long a new connection may take to say HELLO, and to answer the login
 * after it. Without a limit one that stays silent keeps the bot offline: the
 * heartbeats start with HELLO, and work on without a READY.
 */
export const HELLO_TIMEOUT_MS = 30_000;

/** The close code this client uses when it drops a socket on purpose and wants to resume. */
export const RESUME_CLOSE_CODE = 4000;

export const BACKOFF_BASE_MS = 1000;
export const BACKOFF_MAX_MS = 60_000;

/** The parts of a WebSocket the client uses (Bun's global WebSocket fits). */
export interface SocketLike {
	close: (code?: number, reason?: string) => void;
	onclose: ((event: { code: number; reason: string }) => void) | null;
	onerror: ((event: unknown) => void) | null;
	onmessage: ((event: { data: unknown }) => void) | null;
	onopen: ((event: unknown) => void) | null;
	send: (data: string) => void;
}

export type TimerHandle = ReturnType<typeof setTimeout>;

export interface GatewayDeps {
	clearTimeout: (handle: TimerHandle) => void;
	createSocket: (url: string) => SocketLike;
	/** Called once on a fatal close code. The entry point stops and reports it on /health. */
	fatal: (code: number, reason: string) => void;
	log: (line: string) => void;
	/** A number in [0, 1), like Math.random. */
	random: () => number;
	setTimeout: (fn: () => void, ms: number) => TimerHandle;
}

export interface Activity {
	name: string;
	/** 0 Playing, 2 Listening, 3 Watching, 5 Competing. */
	type: number;
}

export interface GatewayOptions {
	activity: Activity;
	gatewayUrl?: string;
	/** Gateway intents (Intent); default 0, no events. */
	intents?: number;
	/**
	 * Every dispatch event, READY included, after the client handled it. A
	 * throw is caught and logged without its text.
	 */
	onEvent?: (type: string, data: unknown) => void;
	/**
	 * Called when Discord refused the privileged intents (4014) and the client
	 * reconnects without them; `dropped` holds their bits.
	 */
	onIntentsRefused?: (dropped: number[]) => void;
	token: string;
}

/** Backoff before reconnect attempt `attempt` (0 first): doubling, capped, with up to 25% jitter added. */
export function backoffDelay(attempt: number, random: () => number): number {
	const base = Math.min(BACKOFF_BASE_MS * 2 ** attempt, BACKOFF_MAX_MS);
	return Math.round(base + base * 0.25 * random());
}

/** Discord's resume_gateway_url comes without the version query. */
export function withGatewayQuery(url: string): string {
	if (url.includes("?")) {
		return url;
	}
	return `${url.replace(TRAILING_SLASHES, "")}/?${GATEWAY_QUERY}`;
}

export class GatewayClient {
	private readonly deps: GatewayDeps;
	private readonly options: GatewayOptions;
	private socket: SocketLike | null = null;
	private heartbeatTimer: TimerHandle | null = null;
	private helloTimer: TimerHandle | null = null;
	private reconnectTimer: TimerHandle | null = null;
	private heartbeatInterval = 0;
	private acked: boolean;
	private seq: number | null = null;
	private sessionId: string | null = null;
	private resumeUrl: string | null = null;
	private attempts = 0;
	private ready = false;
	private stopped: boolean;
	private intentSum: number;

	constructor(options: GatewayOptions, deps: GatewayDeps) {
		this.options = options;
		this.deps = deps;
		this.acked = true;
		this.stopped = false;
		this.intentSum = options.intents ?? 0;
	}

	/** The intents the next IDENTIFY asks for (fewer after a 4014). */
	get intents(): number {
		return this.intentSum;
	}

	/** True between READY (or RESUMED) and the next drop. */
	get connected(): boolean {
		return this.ready;
	}

	/** The reconnect attempt the next backoff is based on (0 after a READY). */
	get reconnectAttempts(): number {
		return this.attempts;
	}

	start(): void {
		this.stopped = false;
		this.connect();
	}

	/** Closes the connection for good (SIGTERM). Discord shows the bot offline at once. */
	stop(): void {
		this.stopped = true;
		this.clearTimers();
		const socket = this.detach();
		this.ready = false;
		socket?.close(1000, "shutting down");
	}

	private connect(): void {
		this.reconnectTimer = null;
		if (this.stopped) {
			return;
		}
		const resuming = this.canResume();
		const url = resuming
			? withGatewayQuery(this.resumeUrl as string)
			: (this.options.gatewayUrl ?? GATEWAY_URL);
		this.deps.log(
			`presence: connecting to the gateway (${resuming ? "resume" : "new session"})`
		);
		const socket = this.deps.createSocket(url);
		this.socket = socket;
		socket.onmessage = (event) => {
			if (this.socket === socket) {
				this.onPayload(parsePayload(event.data));
			}
		};
		socket.onclose = (event) => {
			if (this.socket === socket) {
				this.onClose(event.code, event.reason);
			}
		};
		socket.onerror = () => {
			if (this.socket === socket) {
				this.deps.log("presence: socket error (a close follows)");
			}
		};
		this.expect("HELLO");
	}

	/** Gives the new connection up when `what` does not come in time. */
	private expect(what: string): void {
		this.clearHelloTimer();
		const late = () => this.onSilence(what);
		this.helloTimer = this.deps.setTimeout(late, HELLO_TIMEOUT_MS);
	}

	private onSilence(what: string): void {
		this.helloTimer = null;
		this.forgetAfterTries();
		const delay = this.nextBackoff();
		this.deps.log(
			`presence: no ${what} from the gateway; reconnecting in ${delay} ms`
		);
		this.dropAndReconnect(delay);
	}

	private canResume(): boolean {
		return Boolean(this.sessionId && this.resumeUrl && this.seq !== null);
	}

	private onPayload(payload: GatewayPayload | null): void {
		if (!payload) {
			return;
		}
		if (typeof payload.s === "number") {
			this.seq = payload.s;
		}
		switch (payload.op) {
			case Op.Hello:
				this.onHello(payload.d);
				break;
			case Op.HeartbeatAck:
				this.acked = true;
				break;
			case Op.Heartbeat:
				this.sendHeartbeat();
				break;
			case Op.Dispatch:
				this.onDispatch(payload.t ?? null, payload.d);
				break;
			case Op.Reconnect:
				this.deps.log("presence: Discord asked for a reconnect (op 7)");
				this.dropAndReconnect(0);
				break;
			case Op.InvalidSession:
				this.onInvalidSession(payload.d === true);
				break;
			default:
				break;
		}
	}

	private onHello(data: unknown): void {
		this.expect("READY");
		const interval = field(data, "heartbeat_interval");
		if (typeof interval !== "number" || interval <= 0) {
			this.deps.log(
				"presence: HELLO without a heartbeat interval; reconnecting"
			);
			this.dropAndReconnect(this.nextBackoff());
			return;
		}
		this.heartbeatInterval = interval;
		this.acked = true;
		// The first beat waits a random part of the interval, as Discord asks,
		// so many clients restarting together do not beat in step.
		this.scheduleHeartbeat(Math.round(interval * this.deps.random()));
		if (this.canResume()) {
			this.send({
				d: {
					seq: this.seq,
					session_id: this.sessionId,
					token: this.options.token,
				},
				op: Op.Resume,
			});
		} else {
			this.send(identifyPayload({ ...this.options, intents: this.intentSum }));
		}
	}

	private onDispatch(type: string | null, data: unknown): void {
		if (type === "READY") {
			const sessionId = field(data, "session_id");
			const resumeUrl = field(data, "resume_gateway_url");
			this.sessionId = typeof sessionId === "string" ? sessionId : null;
			this.resumeUrl = typeof resumeUrl === "string" ? resumeUrl : null;
			this.markReady("presence: online (READY)");
		} else if (type === "RESUMED") {
			this.markReady("presence: online again (RESUMED)");
		}
		if (type && this.options.onEvent) {
			try {
				this.options.onEvent(type, data);
			} catch {
				this.deps.log(`presence: handling ${type.slice(0, 40)} failed`);
			}
		}
	}

	private markReady(line: string): void {
		this.clearHelloTimer();
		this.ready = true;
		this.attempts = 0;
		this.deps.log(line);
	}

	private onInvalidSession(resumable: boolean): void {
		this.deps.log(
			`presence: invalid session (op 9, ${resumable ? "resumable" : "not resumable"})`
		);
		if (!resumable) {
			this.forgetSession();
		}
		// Discord asks for a wait of 1 to 5 seconds before the next IDENTIFY.
		this.dropAndReconnect(1000 + Math.round(4000 * this.deps.random()));
	}

	private onClose(code: number, reason: string): void {
		this.detach();
		this.clearTimers();
		this.ready = false;
		if (this.stopped) {
			return;
		}
		if (code === 4014 && this.dropPrivileged()) {
			return;
		}
		const fatal = FATAL_CLOSE_CODES.get(code);
		if (fatal) {
			this.stopped = true;
			this.deps.log(
				`presence: FATAL gateway close ${code}: ${fatal}. Not reconnecting.`
			);
			this.deps.fatal(code, fatal);
			return;
		}
		if (FRESH_SESSION_CLOSE_CODES.has(code)) {
			this.forgetSession();
		}
		this.forgetAfterTries();
		const delay = this.nextBackoff();
		this.deps.log(
			`presence: gateway closed ${code}${reason ? ` (${reason.slice(0, 120)})` : ""}; reconnecting in ${delay} ms`
		);
		this.scheduleReconnect(delay);
	}

	/** After a 4014: identifies again without the privileged intents, if it asked for any. */
	private dropPrivileged(): boolean {
		const dropped = privilegedIn(this.intentSum);
		if (!dropped.length) {
			return false;
		}
		this.intentSum -= dropped.reduce((sum, bit) => sum + bit, 0);
		this.forgetSession();
		this.deps.log(
			"presence: Discord refused the privileged intents (4014); connecting again without them"
		);
		this.options.onIntentsRefused?.(dropped);
		this.scheduleReconnect(this.nextBackoff());
		return true;
	}

	/** Drops the current socket on purpose (keeping the session) and reconnects after `delay`. */
	private dropAndReconnect(delay: number): void {
		const socket = this.detach();
		this.clearTimers();
		this.ready = false;
		socket?.close(RESUME_CLOSE_CODE, "reconnecting");
		this.scheduleReconnect(delay);
	}

	private nextBackoff(): number {
		const delay = backoffDelay(this.attempts, this.deps.random);
		this.attempts += 1;
		return delay;
	}

	private scheduleReconnect(delay: number): void {
		if (this.stopped) {
			return;
		}
		this.reconnectTimer = this.deps.setTimeout(() => this.connect(), delay);
	}

	private scheduleHeartbeat(delay: number): void {
		this.heartbeatTimer = this.deps.setTimeout(() => this.beat(), delay);
	}

	private beat(): void {
		this.heartbeatTimer = null;
		if (!this.acked) {
			// No ACK since the last beat: the connection is a zombie.
			this.deps.log(
				"presence: no heartbeat ACK; dropping the connection to resume"
			);
			this.dropAndReconnect(this.nextBackoff());
			return;
		}
		this.sendHeartbeat();
		this.scheduleHeartbeat(this.heartbeatInterval);
	}

	private sendHeartbeat(): void {
		this.acked = false;
		this.send({ d: this.seq, op: Op.Heartbeat });
	}

	/** After enough failed tries the next connection is a new session. */
	private forgetAfterTries(): void {
		if (this.attempts >= MAX_RESUME_TRIES) {
			this.forgetSession();
		}
	}

	private forgetSession(): void {
		this.sessionId = null;
		this.resumeUrl = null;
		this.seq = null;
	}

	private send(payload: GatewayPayload): void {
		try {
			this.socket?.send(JSON.stringify(payload));
		} catch {
			// A send on a closing socket: its close event reconnects. The frame
			// may hold the token, so the error is not logged.
			this.deps.log(`presence: could not send op ${payload.op}`);
		}
	}

	private detach(): SocketLike | null {
		const { socket } = this;
		this.socket = null;
		return socket;
	}

	private clearHelloTimer(): void {
		if (this.helloTimer) {
			this.deps.clearTimeout(this.helloTimer);
			this.helloTimer = null;
		}
	}

	private clearTimers(): void {
		this.clearHelloTimer();
		if (this.heartbeatTimer) {
			this.deps.clearTimeout(this.heartbeatTimer);
			this.heartbeatTimer = null;
		}
		if (this.reconnectTimer) {
			this.deps.clearTimeout(this.reconnectTimer);
			this.reconnectTimer = null;
		}
	}
}

/** The IDENTIFY frame: the intents asked for (none by default), and the bot's presence. */
export function identifyPayload(options: GatewayOptions): GatewayPayload {
	return {
		d: {
			intents: options.intents ?? 0,
			presence: {
				activities: [
					{ name: options.activity.name, type: options.activity.type },
				],
				afk: false,
				since: null,
				status: "online",
			},
			properties: {
				browser: "titan-presence",
				device: "titan-presence",
				os: "linux",
			},
			token: options.token,
		},
		op: Op.Identify,
	};
}
