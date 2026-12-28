// biome-ignore-all lint/style/noParameterProperties: compact model constructor
// biome-ignore-all lint/suspicious/noUnnecessaryConditions: flags flip across awaits and timer callbacks
// biome-ignore-all lint/suspicious/useAwait: the tick is async to match setInterval's error handler
// A model of one titan-api instance (game/tf/addons/sourcemod/scripting/
// titan-api/{sync,outbox,counters,players}.sp) close enough to measure the
// sync protocol under faults:
//
// - outbox rows with per-player chains (`prevSeq`; server-scoped rows chain
//   per type '#<type>'), `attempts` marked before each send, ack-delete;
// - one lane, one request in flight, 1 s tick; flush when an immediate
//   never-sent row is ready, >= 25 rows are ready, the oldest ready row is
//   >= 5 s old, or `g_bFlushRequested` (set only when the last batch was cut by
//   the size limits, as in Sync_HandleBatch); `lane: "legacy"` reproduces the
//   old rule (set after EVERY 200 response) for A/B runs;
// - batches <= 100 events and <= 60 KB; request timeout 10 s (REAL time);
// - per-chain full-jitter backoff random(0, min(60, 2^attempts)) s, server
//   retryAfterMs / Retry-After wins; one step per chain and batch; benign
//   retries (BATCH_TIME_BUDGET, BLOCKED_BY_PREVIOUS, BATCH_IN_PROGRESS) only
//   wait their retryAfterMs (Sync_IsBenignRetry);
// - 413 halves the max batch, 10 good batches double it again (to 100);
// - breaker: 5 failures (a timeout counts 3) -> Degraded, cool-down 15 s
//   doubling to 60 s with jitter in its upper half, half-open GET /ping
//   (Retry-After wins); success -> Online + flush + refresh players spread
//   over 30 s;
// - seqFloor of ping / batch responses raises the sequence only when it is
//   strictly above the last used seq (Store_RaiseSeqFloor);
// - FailIfOffline immediates fail fast while not Online or while the lane
//   request hung >= 5 s; unsent immediates past their 60 s deadline expire
//   locally (housekeeping every 10 s); notices are shown once per eventId;
// - revs from batch responses and the 20 s `players:revs` poll refetch the
//   sections whose rev is newer (Players_ApplyRevs); snapshot on join;
//   bootstrap every 300 s; refresh of every player on recovery.
//
// Faults of the network between this box and the API (`net`):
//   lb503       an edge answers 503 without reaching the API
//   hang        nothing answers: the request times out after 10 s
//   lost        the API processes the request, the response is lost (timeout)
//   dup         every request is delivered twice concurrently (one answer used)
//
// The parts, each with its own state: plugin-store.ts (outbox, chains, seq),
// plugin-lane.ts (batches), plugin-breaker.ts, plugin-players.ts (snapshots,
// revs) and plugin-http.ts (requests, `net` faults). This file has the box
// itself: its lifecycle, emit and the tick.

import { randomUUID } from "node:crypto";
import { sleep } from "bun";
import { realNow } from "./clock";
import { PluginBreaker } from "./plugin-breaker";
import { PluginHttp } from "./plugin-http";
import { PluginLane } from "./plugin-lane";
import { PluginPlayers } from "./plugin-players";
import { nowS, PluginStore } from "./plugin-store";

export type NetFault = "none" | "lb503" | "hang" | "lost" | "dup";
export type ApiState = "Online" | "Degraded" | "Misconfigured";

const LANE_STALL_SECONDS = 5;
const RECOVERY_REFRESH_SPREAD = 30;
const REV_POLL_SECONDS = 20;
const BOOTSTRAP_SECONDS = 300;
const REVALIDATE_SECONDS = 600;
const REVALIDATE_SPREAD = 120;

export interface Row {
	attempts: number;
	chain: string;
	deadlineAt: number;
	immediate: boolean;
	occurredAt: number;
	payload: Record<string, unknown>;
	payloadLen: number;
	prevSeq: number | null;
	seq: number;
	sessionId: string | null;
	steamId: string | null;
	type: string;
}

export interface Terminal {
	code?: string;
	result?: unknown;
	status: string;
}

export interface BoxStats {
	batchEvents: number;
	batches: number;
	batchSizes: number[];
	breakerOpens: number;
	degradedMs: number;
	duplicates: number;
	expiredLocally: number;
	failFast: number;
	httpStatus: Record<string, number>;
	maxDepth: number;
	maxDepthAt: number;
	netErrors: number;
	noticeReplays: number;
	noticesSeen: number;
	probes: number;
	requests: Record<string, number>;
	retries: Record<string, number>;
	/** Store_RaiseSeqFloor raised the sequence (must stay 0 without a rewind). */
	seqRaises: number;
	snapshot304: number;
	snapshotFetches: number;
	snapshotSections: Record<string, number>;
	statuses: Record<string, number>;
	timeouts: number;
}

export interface PluginHooks {
	onNotice?: (
		box: PluginBox,
		steamId: string,
		kind: string,
		data: unknown
	) => void;
	/** Terminal result of an event (first terminal answer, the effective one). */
	onResult?: (box: PluginBox, row: Row, t: Terminal) => void;
}

export class PluginBox {
	bootId = randomUUID();
	readonly installId = randomUUID();
	map = "pl_upward";

	private nextHousekeeping = 0;
	private nextRevPoll = 0;
	private nextBootstrap = 0;
	private nextRevalidate = 0;
	private timer: ReturnType<typeof setInterval> | null = null;
	stopped = false;

	net: NetFault = "none";
	readonly stats: BoxStats = {
		batchEvents: 0,
		batches: 0,
		batchSizes: [],
		breakerOpens: 0,
		degradedMs: 0,
		duplicates: 0,
		expiredLocally: 0,
		failFast: 0,
		httpStatus: {},
		maxDepth: 0,
		maxDepthAt: 0,
		netErrors: 0,
		noticeReplays: 0,
		noticesSeen: 0,
		probes: 0,
		requests: {},
		retries: {},
		seqRaises: 0,
		snapshot304: 0,
		snapshotFetches: 0,
		snapshotSections: {},
		statuses: {},
		timeouts: 0,
	};

	private readonly breaker: PluginBreaker;
	private readonly http: PluginHttp;
	private readonly lane: PluginLane;
	private readonly roster: PluginPlayers;
	private readonly store: PluginStore;

	constructor(
		readonly name: string,
		readonly token: string,
		readonly baseUrl: () => string,
		readonly opts: {
			hooks?: PluginHooks;
			lane: "faithful" | "legacy";
			rand: () => number;
			speed: number;
		}
	) {
		this.http = new PluginHttp(this);
		this.store = new PluginStore(this);
		this.breaker = new PluginBreaker(this, this.http, this.store, () => {
			this.recovered();
		});
		this.roster = new PluginPlayers(this, this.http);
		this.lane = new PluginLane(
			this,
			this.store,
			this.http,
			this.breaker,
			this.roster
		);
	}

	eventId(seq: number) {
		return `${this.installId}:${seq}`;
	}

	get depth() {
		return this.store.outbox.size;
	}

	get nextSeq() {
		return this.store.nextSeq;
	}

	get players() {
		return this.roster.players;
	}

	get state() {
		return this.breaker.state;
	}

	get terminal() {
		return this.store.terminal;
	}

	/** Also read by scenario.ts, to kill the API in the middle of a batch. */
	private get inFlight() {
		return this.lane.inFlight;
	}

	/* ------------------------------- lifecycle ------------------------------- */

	start() {
		const now = nowS();
		this.nextRevPoll = now + REV_POLL_SECONDS;
		this.nextRevalidate = now + REVALIDATE_SECONDS;
		this.timer = setInterval(
			() => {
				this.tick().catch((err: unknown) =>
					console.error(`[${this.name}] tick`, err)
				);
			},
			Math.max(20, Math.round(1000 / this.opts.speed))
		);
	}

	stop() {
		this.stopped = true;
		if (this.timer) {
			clearInterval(this.timer);
		}
		this.lane.cancelWake();
	}

	/** Plugin reload: new boot id; the outbox (SQLite) and sessions survive. */
	reboot() {
		this.bootId = randomUUID();
	}

	/* --------------------------------- emit ---------------------------------- */

	emit(
		type: string,
		steamId: string | null,
		payload: Record<string, unknown>,
		opts: {
			failIfOffline?: boolean;
			immediate?: boolean;
			occurredAt?: number;
		} = {}
	): Row | null {
		const stalled =
			this.inFlight &&
			realNow() - this.lane.inFlightSince >= LANE_STALL_SECONDS * 1000;
		if (opts.failIfOffline && (this.state !== "Online" || stalled)) {
			this.stats.failFast += 1;
			return null;
		}
		const row = this.store.insert(type, steamId, payload, opts);
		if (row.immediate) {
			this.lane.scheduleWake();
		}
		return row;
	}

	connect(steamId: string, name: string, team: number) {
		const sessionId = this.eventId(this.nextSeq);
		this.players.set(steamId, {
			etag: null,
			revs: {},
			sessionId,
			snapshotInFlight: false,
		});
		this.emit(
			"session.start",
			steamId,
			{ country: "SG", ip: "127.0.0.1", map: this.map, name, sessionId, team },
			// sessions.sp: Outbox_Insert(..., immediate = false) — no deadline.
			{}
		);
		this.roster.fetchSnapshot(steamId, "").catch(() => undefined);
	}

	disconnect(steamId: string, sessionSeconds: number) {
		const p = this.players.get(steamId);
		if (!p) {
			return;
		}
		this.emit("session.end", steamId, {
			map: this.map,
			reason: "Disconnect by user.",
			sessionId: p.sessionId,
			sessionSeconds,
		});
		this.players.delete(steamId);
	}

	/* --------------------------------- tick ---------------------------------- */

	private async tick() {
		if (this.stopped) {
			return;
		}
		const wall = nowS();
		this.breaker.probeIfDue(wall);
		if (wall >= this.nextHousekeeping) {
			this.nextHousekeeping = wall + 10;
			this.store.expireUnsent();
		}
		this.tryFlush(false);
		if (this.state !== "Online") {
			return;
		}
		if (wall >= this.nextRevPoll) {
			this.nextRevPoll = wall + REV_POLL_SECONDS;
			this.roster.pollRevs();
		}
		if (wall >= this.nextRevalidate) {
			this.nextRevalidate = wall + REVALIDATE_SECONDS;
			this.roster.refreshAllSpread(REVALIDATE_SPREAD);
		}
		if (wall >= this.nextBootstrap) {
			this.nextBootstrap = wall + BOOTSTRAP_SECONDS;
			this.http
				.request("bootstrap", "GET", "/bootstrap")
				.catch(() => undefined);
		}
	}

	/** Back Online: flush, refresh every player and bootstrap again. */
	private recovered() {
		this.lane.flushRequested = true;
		this.roster.refreshAllSpread(RECOVERY_REFRESH_SPREAD);
		this.nextBootstrap = nowS() + Math.floor(this.opts.rand() * 11);
	}

	tryFlush(force: boolean) {
		this.lane.tryFlush(force);
	}

	/** Close the degraded accounting at the end of the run. */
	finish() {
		this.breaker.finish();
	}

	/** Force-drain (map end / plugin end): flush until the outbox is empty. */
	async drain(timeoutMs: number): Promise<boolean> {
		const until = realNow() + timeoutMs;
		while (this.store.outbox.size > 0 && realNow() < until) {
			this.lane.flushRequested = true;
			// biome-ignore lint/performance/noAwaitInLoops: polling the lane
			await sleep(200);
		}
		return this.store.outbox.size === 0;
	}
}
