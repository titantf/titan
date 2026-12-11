// biome-ignore-all lint/complexity/noExcessiveCognitiveComplexity: mirrors titan-api's lane functions one to one
// biome-ignore-all lint/style/noParameterProperties: compact model constructor
// biome-ignore-all lint/suspicious/noNestedPromises: fire-and-forget HTTP calls with their own handlers, like ripext callbacks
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

import { randomUUID } from "node:crypto";
import { sleep } from "bun";
import { realNow } from "./clock";

export type NetFault = "none" | "lb503" | "hang" | "lost" | "dup";
export type ApiState = "Online" | "Degraded" | "Misconfigured";

const FLUSH_READY_ROWS = 25;
const FLUSH_OLDEST_SECONDS = 5;
const MAX_BATCH_EVENTS = 100;
const MAX_BATCH_BYTES = 61_440;
const ROW_OVERHEAD_BYTES = 256;
const BACKOFF_CAP_SECONDS = 60;
const IMMEDIATE_DEADLINE_SECONDS = 60;
const BREAKER_FAILURES = 5;
const BREAKER_TIMEOUT_WEIGHT = 3;
const BREAKER_COOLDOWN_MIN = 15;
const BREAKER_COOLDOWN_MAX = 60;
const LANE_STALL_SECONDS = 5;
const RECOVERY_REFRESH_SPREAD = 30;
const MAX_BATCH_RECOVER_AFTER = 10;
const SEQ_FLOOR_MARGIN = 1000;
const BENIGN_RETRY = new Set([
	"BATCH_TIME_BUDGET",
	"BLOCKED_BY_PREVIOUS",
	"BATCH_IN_PROGRESS",
]);
const REQUEST_TIMEOUT_MS = 10_000;
const REV_POLL_SECONDS = 20;
const BOOTSTRAP_SECONDS = 300;
const REVALIDATE_SECONDS = 600;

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

interface Chain {
	attempts: number;
	nextTryAt: number;
}

interface Player {
	etag: string | null;
	revs: Record<string, string>;
	sessionId: string;
	snapshotInFlight: boolean;
}

const nowS = () => Math.floor(Date.now() / 1000);

export class PluginBox {
	bootId = randomUUID();
	readonly installId = randomUUID();
	readonly chains = new Map<string, Chain>();
	readonly lastSeq = new Map<string, number>();
	readonly players = new Map<string, Player>();
	readonly terminal = new Map<number, Terminal>();
	outbox = new Map<number, Row>();
	nextSeq = 1;
	map = "pl_upward";

	state: ApiState = "Online";
	private failures = 0;
	private cooldown = BREAKER_COOLDOWN_MIN;
	private cooldownUntil = 0;
	private probing = false;
	private inFlight = false;
	private inFlightSeqs: number[] = [];
	private flushRequested = false;
	private urgent = false;
	private maxBatch = MAX_BATCH_EVENTS;
	private batchOkStreak = 0;
	private inFlightSince = 0;
	private readonly noticeSeen = new Set<string>();
	private nextHousekeeping = 0;
	private nextRevPoll = 0;
	private nextBootstrap = 0;
	private nextRevalidate = 0;
	private revsInFlight = false;
	private degradedSince = 0;
	private timer: ReturnType<typeof setInterval> | null = null;
	private wake: ReturnType<typeof setTimeout> | null = null;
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
	) {}

	eventId(seq: number) {
		return `${this.installId}:${seq}`;
	}

	get depth() {
		return this.outbox.size;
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
		if (this.wake) {
			clearTimeout(this.wake);
		}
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
			realNow() - this.inFlightSince >= LANE_STALL_SECONDS * 1000;
		if (opts.failIfOffline && (this.state !== "Online" || stalled)) {
			this.stats.failFast += 1;
			return null;
		}
		const seq = this.nextSeq;
		this.nextSeq += 1;
		const chain = steamId ?? `#${type}`;
		const occurredAt = opts.occurredAt ?? nowS();
		const row: Row = {
			attempts: 0,
			chain,
			deadlineAt: opts.immediate ? occurredAt + IMMEDIATE_DEADLINE_SECONDS : 0,
			immediate: Boolean(opts.immediate),
			occurredAt,
			payload,
			payloadLen: JSON.stringify(payload).length,
			prevSeq: this.lastSeq.get(chain) ?? null,
			seq,
			sessionId: steamId
				? (this.players.get(steamId)?.sessionId ?? null)
				: null,
			steamId,
			type,
		};
		this.lastSeq.set(chain, seq);
		this.outbox.set(seq, row);
		if (this.outbox.size > this.stats.maxDepth) {
			this.stats.maxDepth = this.outbox.size;
			this.stats.maxDepthAt = Date.now();
		}
		if (row.immediate) {
			this.scheduleWake();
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
		this.fetchSnapshot(steamId, "").catch(() => undefined);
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

	private scheduleWake() {
		if (this.wake) {
			return;
		}
		this.wake = setTimeout(
			() => {
				this.wake = null;
				this.tryFlush(false);
			},
			Math.max(5, Math.round(100 / this.opts.speed))
		);
	}

	/* --------------------------------- tick ---------------------------------- */

	private async tick() {
		if (this.stopped) {
			return;
		}
		const wall = nowS();
		if (
			this.state === "Degraded" &&
			!this.probing &&
			wall >= this.cooldownUntil
		) {
			this.probe();
		}
		if (wall >= this.nextHousekeeping) {
			this.nextHousekeeping = wall + 10;
			this.expireUnsent();
		}
		this.tryFlush(false);
		if (this.state !== "Online") {
			return;
		}
		if (wall >= this.nextRevPoll) {
			this.nextRevPoll = wall + REV_POLL_SECONDS;
			this.pollRevs();
		}
		if (wall >= this.nextRevalidate) {
			this.nextRevalidate = wall + REVALIDATE_SECONDS;
			this.refreshAll();
		}
		if (wall >= this.nextBootstrap) {
			this.nextBootstrap = wall + BOOTSTRAP_SECONDS;
			this.request("bootstrap", "GET", "/bootstrap").catch(() => undefined);
		}
	}

	private expireUnsent() {
		const now = nowS();
		for (const row of [...this.outbox.values()]) {
			if (row.attempts === 0 && row.deadlineAt > 0 && row.deadlineAt < now) {
				// Outbox_DropUnsent: relink the chain, dead_letter, TitanEvent_Expired.
				for (const r of this.outbox.values()) {
					if (r.chain === row.chain && r.prevSeq === row.seq) {
						r.prevSeq = row.prevSeq;
					}
				}
				if (this.lastSeq.get(row.chain) === row.seq) {
					this.lastSeq.set(row.chain, row.prevSeq ?? 0);
				}
				this.outbox.delete(row.seq);
				this.stats.expiredLocally += 1;
				const t = { code: "DEADLINE_LOCAL", status: "expired" };
				this.terminal.set(row.seq, t);
				this.opts.hooks?.onResult?.(this, row, t);
			}
		}
	}

	/* -------------------------------- breaker -------------------------------- */

	private setState(next: ApiState) {
		if (next === this.state) {
			return;
		}
		if (this.state === "Degraded") {
			this.stats.degradedMs += realNow() - this.degradedSince;
		}
		if (next === "Degraded") {
			this.degradedSince = realNow();
			this.stats.breakerOpens += 1;
		}
		this.state = next;
	}

	private success() {
		this.failures = 0;
		this.cooldown = BREAKER_COOLDOWN_MIN;
		if (this.state !== "Online") {
			this.setState("Online");
			this.flushRequested = true;
			this.refreshAllSpread(RECOVERY_REFRESH_SPREAD);
			this.nextBootstrap = nowS() + Math.floor(this.opts.rand() * 11);
		}
	}

	/** Sync_CooldownDeadline: jitter in the upper half of the cool-down. */
	private cooldownDeadline() {
		const half = Math.floor(this.cooldown / 2);
		return (
			nowS() + half + Math.floor(this.opts.rand() * (this.cooldown - half + 1))
		);
	}

	private failure(weight = 1) {
		this.failures += weight;
		if (this.state === "Online" && this.failures >= BREAKER_FAILURES) {
			this.cooldownUntil = this.cooldownDeadline();
			this.setState("Degraded");
		}
	}

	/** Store_RaiseSeqFloor: only a floor strictly above the last used seq is a rewind. */
	applySeqFloor(floor: unknown) {
		if (typeof floor !== "number") {
			return;
		}
		const current = this.nextSeq - 1;
		if (floor <= current) {
			return;
		}
		this.stats.seqRaises += 1;
		this.nextSeq = floor + SEQ_FLOOR_MARGIN + 1;
	}

	private probe() {
		this.probing = true;
		this.stats.probes += 1;
		this.request("ping", "GET", `/ping?installId=${this.installId}`)
			.then(async (res) => {
				this.probing = false;
				if (res.status === 200) {
					const body = (await res.json().catch(() => null)) as {
						seqFloor?: number;
					} | null;
					this.applySeqFloor(body?.seqFloor);
					this.success();
					return;
				}
				await res.text().catch(() => "");
				const ra = Number(res.headers.get("retry-after") ?? "0");
				this.probeFailed(Number.isFinite(ra) && ra > 0 ? ra : 0);
			})
			.catch(() => {
				this.probing = false;
				this.probeFailed();
			});
	}

	private probeFailed(retryAfter = 0) {
		if (this.state === "Degraded") {
			this.cooldown = Math.min(BREAKER_COOLDOWN_MAX, this.cooldown * 2);
		}
		this.cooldownUntil = this.cooldownDeadline();
		if (retryAfter > 0 && nowS() + retryAfter > this.cooldownUntil) {
			this.cooldownUntil =
				nowS() + Math.min(retryAfter, BREAKER_COOLDOWN_MAX * 5);
		}
		this.setState("Degraded");
	}

	/** Close the degraded accounting at the end of the run. */
	finish() {
		if (this.state === "Degraded") {
			this.stats.degradedMs += realNow() - this.degradedSince;
			this.degradedSince = realNow();
		}
	}

	/* --------------------------------- network ------------------------------- */

	private async request(
		kind: string,
		method: string,
		path: string,
		body?: unknown,
		headers: Record<string, string> = {}
	): Promise<Response> {
		this.stats.requests[kind] = (this.stats.requests[kind] ?? 0) + 1;
		const fault = this.net;
		if (fault === "lb503") {
			return new Response(
				JSON.stringify({ error: { code: "UPSTREAM", message: "503" } }),
				{ headers: { "content-type": "application/json" }, status: 503 }
			);
		}
		if (fault === "hang") {
			await sleep(REQUEST_TIMEOUT_MS);
			this.stats.timeouts += 1;
			throw new Error("timeout (hang)");
		}
		const init: RequestInit = {
			body: body === undefined ? undefined : JSON.stringify(body),
			headers: {
				authorization: `Bearer ${this.token}`,
				"x-forwarded-proto": "https",
				...(body === undefined ? {} : { "content-type": "application/json" }),
				...headers,
			},
			method,
			signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
		};
		const url = `${this.baseUrl()}/api/game/v1${path}`;
		const began = realNow();
		try {
			if (fault === "dup") {
				const [a, b] = await Promise.allSettled([
					fetch(url, init),
					fetch(url, {
						...init,
						signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
					}),
				]);
				if (b.status === "fulfilled") {
					b.value.text().catch(() => "");
				}
				if (a.status === "rejected") {
					throw a.reason;
				}
				return a.value;
			}
			const res = await fetch(url, init);
			if (fault === "lost") {
				await res.text().catch(() => "");
				// The client gives up after its timeout; the server already applied.
				await sleep(Math.max(0, REQUEST_TIMEOUT_MS - (realNow() - began)));
				throw new Error("timeout (response lost)");
			}
			return res;
		} catch (error) {
			if (
				String(error).includes("timeout") ||
				String(error).includes("Timeout")
			) {
				this.stats.timeouts += 1;
			}
			throw error;
		}
	}

	/* --------------------------------- batches ------------------------------- */

	private isReady(row: Row, now: number, immChains: Set<string>) {
		const c = this.chains.get(row.chain);
		return !c || c.nextTryAt <= now || immChains.has(row.chain);
	}

	private readyRows(): Row[] {
		const now = nowS();
		const immChains = new Set<string>();
		for (const r of this.outbox.values()) {
			if (r.immediate && r.attempts === 0) {
				immChains.add(r.chain);
			}
		}
		const ready: Row[] = [];
		for (const r of this.outbox.values()) {
			if (this.isReady(r, now, immChains)) {
				ready.push(r);
			}
		}
		ready.sort((a, z) => {
			const ai = immChains.has(a.chain) ? 1 : 0;
			const zi = immChains.has(z.chain) ? 1 : 0;
			return zi - ai || a.seq - z.seq;
		});
		return ready;
	}

	tryFlush(force: boolean) {
		if (this.inFlight || this.state !== "Online" || this.stopped) {
			return;
		}
		const ready = this.readyRows();
		if (ready.length === 0) {
			this.flushRequested = false;
			this.urgent = false;
			return;
		}
		const now = nowS();
		const oldest = Math.min(...ready.map((r) => r.occurredAt));
		const immediate = ready.some((r) => r.immediate && r.attempts === 0);
		if (
			force ||
			this.urgent ||
			this.flushRequested ||
			immediate ||
			ready.length >= FLUSH_READY_ROWS ||
			now - oldest >= FLUSH_OLDEST_SECONDS
		) {
			this.flushRequested = false;
			this.urgent = false;
			this.sendBatch(ready).catch((err: unknown) =>
				console.error(`[${this.name}] send`, err)
			);
		}
	}

	private async sendBatch(ready: Row[]) {
		const rows: Row[] = [];
		let bytes = 0;
		let cut = false;
		for (const r of ready) {
			if (rows.length >= this.maxBatch) {
				cut = true;
				break;
			}
			const size = r.payloadLen + ROW_OVERHEAD_BYTES;
			if (rows.length > 0 && bytes + size > MAX_BATCH_BYTES) {
				cut = true;
				break;
			}
			rows.push(r);
			bytes += size;
		}
		if (rows.length === 0) {
			return;
		}
		for (const r of rows) {
			r.attempts += 1;
		}
		this.inFlight = true;
		this.inFlightSince = realNow();
		this.inFlightSeqs = rows.map((r) => r.seq);
		this.stats.batches += 1;
		this.stats.batchEvents += rows.length;
		this.stats.batchSizes.push(rows.length);
		const body = {
			events: rows.map((r) => ({
				id: this.eventId(r.seq),
				occurredAt: r.occurredAt,
				payload: r.payload,
				prevSeq: r.prevSeq,
				seq: r.seq,
				sessionId: r.sessionId,
				steamId: r.steamId,
				type: r.type,
				v: 1,
			})),
			server: {
				bootId: this.bootId,
				installId: this.installId,
				map: this.map,
				pluginVersion: "3.1.0.1",
			},
		};
		const full = cut || rows.length >= this.maxBatch;
		let res: Response;
		try {
			res = await this.request("batch", "POST", "/events:batch", body);
		} catch {
			const timedOut =
				realNow() - this.inFlightSince >= REQUEST_TIMEOUT_MS - 1000;
			this.inFlight = false;
			this.stats.netErrors += 1;
			this.backoffBatch(0);
			this.failure(timedOut ? BREAKER_TIMEOUT_WEIGHT : 1);
			return;
		}
		this.inFlight = false;
		const { status } = res;
		this.stats.httpStatus[status] = (this.stats.httpStatus[status] ?? 0) + 1;
		if (status === 200) {
			let data: Record<string, unknown> | null = null;
			try {
				data = (await res.json()) as Record<string, unknown>;
			} catch {
				data = null;
			}
			if (!data) {
				this.backoffBatch(0);
				this.failure();
				return;
			}
			this.success();
			if (this.maxBatch < MAX_BATCH_EVENTS) {
				this.batchOkStreak += 1;
				if (this.batchOkStreak >= MAX_BATCH_RECOVER_AFTER) {
					this.batchOkStreak = 0;
					this.maxBatch = Math.min(MAX_BATCH_EVENTS, this.maxBatch * 2);
				}
			}
			this.handleBatch(data, full);
			return;
		}
		await res.text().catch(() => "");
		if (status === 401 || status === 409) {
			this.backoffBatch(0);
			this.setState("Misconfigured");
			return;
		}
		if (status === 413) {
			this.maxBatch = Math.max(1, Math.floor(this.maxBatch / 2));
			this.batchOkStreak = 0;
			this.backoffBatch(0);
			return;
		}
		const ra = Number(res.headers.get("retry-after") ?? "0");
		this.backoffBatch(Number.isFinite(ra) && ra > 0 ? ra : 0);
		this.failure();
	}

	private backoffChain(chain: string, retryAfter: number) {
		const c = this.chains.get(chain) ?? { attempts: 0, nextTryAt: 0 };
		let ceiling = 1;
		for (let i = 0; i < c.attempts && ceiling < BACKOFF_CAP_SECONDS; i += 1) {
			ceiling *= 2;
		}
		ceiling = Math.min(ceiling, BACKOFF_CAP_SECONDS);
		let delay = Math.floor(this.opts.rand() * (ceiling + 1));
		if (retryAfter > delay) {
			delay = retryAfter;
		}
		c.attempts += 1;
		c.nextTryAt = nowS() + delay;
		this.chains.set(chain, c);
	}

	private backoffBatch(retryAfter: number) {
		const done = new Set<string>();
		for (const seq of this.inFlightSeqs) {
			const row = this.outbox.get(seq);
			if (row && !done.has(row.chain)) {
				done.add(row.chain);
				this.backoffChain(row.chain, retryAfter);
			}
		}
		this.inFlightSeqs = [];
	}

	private handleBatch(data: Record<string, unknown>, full: boolean) {
		const results = (data.results ?? []) as {
			code?: string;
			id: string;
			original?: string;
			result?: unknown;
			retryAfterMs?: number;
			status: string;
		}[];
		const backedOff = new Set<string>();
		for (const r of results) {
			const seq = Number(r.id.split(":").at(-1));
			const row = this.outbox.get(seq);
			this.stats.statuses[r.status] = (this.stats.statuses[r.status] ?? 0) + 1;
			if (r.status === "retry") {
				const code = r.code ?? "?";
				this.stats.retries[code] = (this.stats.retries[code] ?? 0) + 1;
			}
			if (!row) {
				continue;
			}
			let { status } = r;
			if (status === "duplicate") {
				this.stats.duplicates += 1;
				if (r.original === "rejected" || r.original === "expired") {
					status = r.original;
				}
			}
			if (status === "retry") {
				const retryAfter = Math.ceil((r.retryAfterMs ?? 0) / 1000);
				if (BENIGN_RETRY.has(r.code ?? "")) {
					// Sync_DeferChain: wait, never escalate the chain's backoff.
					const c = this.chains.get(row.chain) ?? { attempts: 0, nextTryAt: 0 };
					c.nextTryAt = Math.max(c.nextTryAt, nowS() + retryAfter);
					this.chains.set(row.chain, c);
				} else if (!backedOff.has(row.chain)) {
					backedOff.add(row.chain);
					this.backoffChain(row.chain, retryAfter);
				}
				continue;
			}
			this.outbox.delete(seq);
			if (status === "applied" || status === "duplicate") {
				const c = this.chains.get(row.chain);
				if (c && c.attempts > 0) {
					c.attempts = 0;
					c.nextTryAt = 0;
				}
			}
			if (!this.terminal.has(seq)) {
				const t: Terminal = { code: r.code, result: r.result, status };
				if (status === "duplicate") {
					t.status = r.original ?? "applied";
				}
				this.terminal.set(seq, t);
				this.opts.hooks?.onResult?.(this, row, t);
			}
		}
		this.inFlightSeqs = [];
		this.applySeqFloor(data.seqFloor);
		const notices = (data.notices ?? []) as {
			data: unknown;
			eventId?: string;
			kind: string;
			steamId: string;
		}[];
		for (const n of notices) {
			// Sync_FirstNotice: a duplicate's replayed notice is shown once.
			if (n.eventId) {
				const key = `${n.eventId}|${n.kind}|${n.steamId}`;
				if (this.noticeSeen.has(key)) {
					this.stats.noticeReplays += 1;
					continue;
				}
				this.noticeSeen.add(key);
			}
			this.stats.noticesSeen += 1;
			this.opts.hooks?.onNotice?.(this, n.steamId, n.kind, n.data);
		}
		const revs = (data.revs ?? {}) as Record<string, Record<string, string>>;
		for (const [steamId, sections] of Object.entries(revs)) {
			this.applyRevs(steamId, sections);
		}
		// Sync_HandleBatch: only a batch cut by the size limits leaves rows known
		// to wait ("legacy": the old rule, after every 200).
		if (this.opts.lane === "legacy" || full) {
			this.flushRequested = true;
		}
	}

	/* ------------------------------ snapshots/revs --------------------------- */

	private applyRevs(steamId: string, sections: Record<string, string>) {
		const p = this.players.get(steamId);
		if (!p) {
			return;
		}
		const wanted: string[] = [];
		for (const [s, rev] of Object.entries(sections)) {
			if (rev > (p.revs[s] ?? "")) {
				wanted.push(s);
			}
		}
		if (wanted.length > 0) {
			this.fetchSnapshot(steamId, wanted.join(",")).catch(() => undefined);
		}
	}

	async fetchSnapshot(steamId: string, sections: string) {
		const p = this.players.get(steamId);
		if (!p || p.snapshotInFlight || this.state === "Misconfigured") {
			return;
		}
		p.snapshotInFlight = true;
		this.stats.snapshotFetches += 1;
		const why = sections || "(full)";
		this.stats.snapshotSections[why] =
			(this.stats.snapshotSections[why] ?? 0) + 1;
		try {
			const headers: Record<string, string> = {};
			if (!sections && p.etag) {
				headers["if-none-match"] = p.etag;
			}
			const q = sections ? `?sections=${sections}` : "";
			const res = await this.request(
				"snapshot",
				"GET",
				`/players/${steamId}/snapshot${q}`,
				undefined,
				headers
			);
			if (res.status === 304) {
				this.stats.snapshot304 += 1;
				return;
			}
			const text = await res.text();
			if (res.status !== 200) {
				return;
			}
			const body = JSON.parse(text) as { revs?: Record<string, string> };
			if (!sections) {
				p.etag = res.headers.get("etag");
			}
			for (const [s, rev] of Object.entries(body.revs ?? {})) {
				if (rev > (p.revs[s] ?? "")) {
					p.revs[s] = rev;
				}
			}
		} finally {
			p.snapshotInFlight = false;
		}
	}

	/** Players_RefreshAllSpread: each connected player at a random moment within `spread` s. */
	private refreshAllSpread(spread: number) {
		for (const steamId of this.players.keys()) {
			const delay = Math.floor(this.opts.rand() * (spread + 1)) * 1000;
			setTimeout(
				() => {
					if (!this.stopped && this.state === "Online") {
						this.fetchSnapshot(steamId, "").catch(() => undefined);
					}
				},
				Math.round(delay / this.opts.speed)
			);
		}
	}

	private refreshAll() {
		for (const steamId of this.players.keys()) {
			this.fetchSnapshot(steamId, "").catch(() => undefined);
		}
	}

	private pollRevs() {
		if (this.revsInFlight || this.players.size === 0) {
			return;
		}
		this.revsInFlight = true;
		this.request("revs", "POST", "/players:revs", {
			steamIds: [...this.players.keys()].slice(0, 101),
		})
			.then(async (res) => {
				if (res.status !== 200) {
					await res.text().catch(() => "");
					return;
				}
				const body = (await res.json()) as {
					revs?: Record<string, Record<string, string>>;
				};
				for (const [steamId, sections] of Object.entries(body.revs ?? {})) {
					this.applyRevs(steamId, sections);
				}
			})
			.catch(() => undefined)
			.finally(() => {
				this.revsInFlight = false;
			});
	}

	/** Force-drain (map end / plugin end): flush until the outbox is empty. */
	async drain(timeoutMs: number): Promise<boolean> {
		const until = realNow() + timeoutMs;
		while (this.outbox.size > 0 && realNow() < until) {
			this.flushRequested = true;
			// biome-ignore lint/performance/noAwaitInLoops: polling the lane
			await sleep(200);
		}
		return this.outbox.size === 0;
	}
}
