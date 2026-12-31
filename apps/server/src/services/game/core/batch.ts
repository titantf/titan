// `POST /events:batch` (ARCHITECTURE.md §5.3): shell validation, install
// binding, per-player groups (sequential inside a group, 4 groups at a time),
// per-event outcomes in request order, plus hot values, revs and notices.

import { randomUUID } from "node:crypto";
import { DomainError } from "@hype/contracts/errors";
import { GameInstallModel } from "@hype/db";
import {
	type BatchLane,
	type BatchRequestShell,
	BatchRequestShellSchema,
	type BatchResponse,
	DEFAULT_TUNING,
	EventEnvelopeSchema,
	type EventResult,
	LIMITS,
	makeEventId,
} from "@hype/game-contract";

import { shortLivedWrite } from "../../../lib/short-lived-write";
import { flushBatchRevs } from "./after-commit";
import { applyEvent } from "./apply";
import { batchLeaves } from "./batch-leaves";
import type { BatchState } from "./batch-state";
import { teamReports } from "./batch-teams";
import { type BatchTimes, createEventParts } from "./batch-times";
import { countDevRefusedStarts, flagDevServerStrangers } from "./dev-guard";
import { formatIssues } from "./event-checks";
import { storeInvalidEnvelope } from "./event-rows";
import { bindInstall, raiseSeqFloor } from "./install";
import { logGameError } from "./log";
import { touchPresence } from "./presence";
import { bumpMinuteCount, MINUTE_MS, windowStart } from "./rate-windows";
import { loadStoredRows } from "./stored-answers";
import type { GameServerCtx } from "./types";

/**
 * Too many events from one server this minute → HTTP 429 RATE_LIMITED with
 * `Retry-After` (rendered by the global `onError`; retries count too).
 */
export class BatchRateLimited extends DomainError {
	readonly retryAfterSeconds: number;
	constructor(retryAfterSeconds: number) {
		super(429, "RATE_LIMITED", "Too many events this minute");
		this.name = "BatchRateLimited";
		this.retryAfterSeconds = retryAfterSeconds;
	}
}

/** Count `n` received events against the server's minute; throws above the limit. */
async function meterEvents(
	server: GameServerCtx,
	n: number,
	now: Date
): Promise<void> {
	const window = windowStart(now, MINUTE_MS);
	const count = await bumpMinuteCount(`ev:${String(server._id)}`, now, {
		amount: n,
	});
	if (count > LIMITS.eventsPerServerPerMinute) {
		throw new BatchRateLimited(
			Math.max(
				1,
				Math.ceil((window.getTime() + MINUTE_MS - now.getTime()) / 1000)
			)
		);
	}
}

/** Malformed batch shell → HTTP 400 INVALID_BATCH (only case without per-event answers). */
export class InvalidBatch extends DomainError {
	constructor(message: string, issues?: unknown) {
		super(400, "INVALID_BATCH", message, issues);
		this.name = "InvalidBatch";
	}
}

async function pool<T>(
	items: readonly T[],
	concurrency: number,
	fn: (item: T) => Promise<void>
): Promise<void> {
	let next = 0;
	const workers = Array.from(
		{ length: Math.min(concurrency, items.length) },
		async () => {
			while (next < items.length) {
				const item = items[next] as T;
				next += 1;
				// biome-ignore lint/performance/noAwaitInLoops: a worker processes its items in order
				await fn(item);
			}
		}
	);
	await Promise.all(workers);
}

/** Highest `players` of the server heartbeats in a batch (corroboration of its backlog). */
function heartbeatPlayers(events: readonly Record<string, unknown>[]): number {
	let max = 0;
	for (const e of events) {
		const players = (e.payload as { players?: unknown } | undefined)?.players;
		if (
			e.type === "server.heartbeat" &&
			typeof players === "number" &&
			Number.isInteger(players) &&
			players >= 0 &&
			players <= 1000
		) {
			max = Math.max(max, players);
		}
	}
	return max;
}

/**
 * Wall-clock budget for applying one batch. titan-api waits 10 s (config.sp
 * `g_iTimeout`) and re-sends a batch it got no answer for; events not
 * started within the budget answer `retry BATCH_TIME_BUDGET` instead, so a
 * large backlog drains over several fast requests rather than timing out.
 */
export const BATCH_TIME_BUDGET_MS = 5000;

/**
 * Tunables read per request. Tests lower the budget, and turn `singleFlight`
 * off to race concurrent copies against the GameEvent unique index (the
 * guard that still holds for a copy arriving after a lease expired).
 */
export const batchTuning: { singleFlight: boolean; timeBudgetMs: number } = {
	singleFlight: true,
	timeBudgetMs: BATCH_TIME_BUDGET_MS,
};

/**
 * Lease of the one batch in flight per install and lane. Longer than any bounded batch
 * (budget + one event transaction's grace + the after-batch writes); a
 * crashed request's lease simply expires.
 */
export const BATCH_LEASE_MS = 30_000;

/** Where the lease of each lane is kept on the install. */
const LEASE_FIELDS = {
	main: { id: "batchLeaseId", until: "batchLeaseUntil" },
	press: { id: "pressLeaseId", until: "pressLeaseUntil" },
} as const satisfies Record<BatchLane, { id: string; until: string }>;

/** The lease token ("" when single-flight is off for tests), null when another request holds it. */
async function acquireBatchLease(
	installId: string,
	lane: BatchLane
): Promise<string | null> {
	if (!batchTuning.singleFlight) {
		return "";
	}
	const token = randomUUID();
	const now = new Date();
	const { id, until } = LEASE_FIELDS[lane];
	const res = await GameInstallModel.updateOne(
		{
			$or: [{ [until]: null }, { [until]: { $lt: now } }],
			installId,
		},
		{
			$set: {
				[id]: token,
				[until]: new Date(now.getTime() + BATCH_LEASE_MS),
			},
		},
		shortLivedWrite()
	);
	return res.modifiedCount === 1 ? token : null;
}

async function releaseBatchLease(
	installId: string,
	lane: BatchLane,
	token: string
) {
	const { id, until } = LEASE_FIELDS[lane];
	await GameInstallModel.updateOne(
		{ [id]: token, installId },
		{ $set: { [id]: null, [until]: null } },
		shortLivedWrite()
	);
}

/** Every event answers `retry <code>`: nothing of this request was applied. */
function retryAll(
	events: readonly Record<string, unknown>[],
	code: string,
	message: string,
	retryAfterMs: number,
	receivedAt: Date
): BatchResponse {
	return {
		config: DEFAULT_TUNING,
		hot: {},
		notices: [],
		results: events.map((e) => ({
			code,
			id: typeof e.id === "string" ? e.id.slice(0, 80) : "",
			message,
			retryAfterMs,
			status: "retry" as const,
		})),
		revs: {},
		serverTime: Math.floor(receivedAt.getTime() / 1000),
	};
}

/** Per-batch outcome tally (wide-event log fields, §13). */
export interface BatchTally {
	applied: number;
	duplicate: number;
	events: number;
	expired: number;
	rejected: number;
	retry: number;
}

export function tallyResults(results: readonly EventResult[]): BatchTally {
	const t: BatchTally = {
		applied: 0,
		duplicate: 0,
		events: results.length,
		expired: 0,
		rejected: 0,
		retry: 0,
	};
	for (const r of results) {
		if (r && r.status in t) {
			t[r.status as keyof Omit<BatchTally, "events">] += 1;
		}
	}
	return t;
}

export interface ProcessBatchOptions {
	log?: (message: string, error?: unknown) => void;
	now?: Date;
	/** The request's abort signal: no new event starts once the client is gone. */
	signal?: AbortSignal;
	/** Override BATCH_TIME_BUDGET_MS (tests). */
	timeBudgetMs?: number;
	/** Told how long each step took (the request's log line). */
	times?: BatchTimes;
}

export async function processBatch(
	server: GameServerCtx,
	body: unknown,
	options: ProcessBatchOptions = {}
): Promise<BatchResponse> {
	const receivedAt = options.now ?? new Date();
	const shell = BatchRequestShellSchema.safeParse(body);
	if (!shell.success) {
		throw new InvalidBatch("Malformed batch", shell.error.issues.slice(0, 5));
	}
	const install = await bindInstall(server, shell.data.server, receivedAt);
	// One batch in flight per install and lane: an overlapping copy (a re-send after a
	// client timeout while the first is still running, a duplicated delivery)
	// applies nothing and is not metered.
	const { lane } = shell.data;
	const lease = await acquireBatchLease(install.installId, lane);
	if (lease === null) {
		return retryAll(
			shell.data.events,
			"BATCH_IN_PROGRESS",
			"Another batch of this install is still being applied",
			1000,
			receivedAt
		);
	}
	options.times?.step("bind");
	try {
		return await applyBatch(server, shell.data, install, receivedAt, options);
	} finally {
		if (lease) {
			await releaseBatchLease(install.installId, lane, lease).catch(
				(err: unknown) =>
					(options.log ?? logGameError)(
						"[game] batch lease release failed",
						err
					)
			);
		}
	}
}

/**
 * The seqs of a batch as sent, with their chain predecessors: what
 * `loadStoredRows` must know about every event that can still be applied.
 */
function sentSeqs(events: readonly Record<string, unknown>[]): number[] {
	return events
		.flatMap((event) => [event.seq, event.prevSeq])
		.filter((seq): seq is number => Number.isSafeInteger(seq));
}

async function applyBatch(
	server: GameServerCtx,
	shellData: BatchRequestShell,
	install: Awaited<ReturnType<typeof bindInstall>>,
	receivedAt: Date,
	options: ProcessBatchOptions
): Promise<BatchResponse> {
	const shell = { data: shellData };
	const seqs = sentSeqs(shell.data.events);
	// Already-stored events of this batch (duplicates, re-sends) and their
	// chain predecessors, in one read next to the meter (#1459). The lease is
	// held and the other lane has other players' events, so no batch adds one
	// of these rows meanwhile (a late copy meets the unique index); a batch
	// over the limit still stops here, before anything is stored.
	const [stored] = await Promise.all([
		loadStoredRows(install.installId, seqs),
		meterEvents(server, shell.data.events.length, receivedAt),
	]);
	options.times?.step("read");
	const deadline =
		performance.now() + (options.timeBudgetMs ?? batchTuning.timeBudgetMs);
	const b: BatchState = {
		batchPlayers: heartbeatPlayers(shell.data.events),
		deadline,
		batchStarts: new Set(
			shell.data.events
				.filter((e) => e.type === "session.start")
				.map((e) => String(e.steamId))
		),
		hot: new Map(),
		install,
		leaves: batchLeaves(shell.data.events),
		log: options.log ?? logGameError,
		notices: [],
		receivedAt,
		revs: new Map(),
		server,
		sessionIds: new Set(),
		stored,
		teamReports: teamReports(shell.data.events),
		terminal: new Set(),
	};
	const raw = shell.data.events;
	const results: EventResult[] = new Array(raw.length);

	// Validate each event individually; a bad one never fails the batch.
	interface Item {
		env: ReturnType<typeof EventEnvelopeSchema.parse>;
		index: number;
	}
	const groups = new Map<string, Item[]>();
	const invalid: Promise<void>[] = [];
	raw.forEach((event, index) => {
		const parsed = EventEnvelopeSchema.safeParse(event);
		const rawId = typeof event.id === "string" ? event.id.slice(0, 80) : "";
		const rawSeq = event.seq;
		const idOk =
			typeof rawSeq === "number" &&
			Number.isSafeInteger(rawSeq) &&
			rawSeq > 0 &&
			rawId === makeEventId(install.installId, rawSeq);
		let problem: string | null = null;
		if (!parsed.success) {
			problem = formatIssues(parsed.error);
		} else if (!idOk) {
			problem = "id must be '<installId>:<seq>' of this install";
		} else if (
			parsed.data.sessionId !== null &&
			!parsed.data.sessionId.startsWith(`${install.installId}:`)
		) {
			problem = "sessionId must belong to this install";
		}
		if (problem !== null || !parsed.success) {
			const message = problem ?? "Invalid envelope";
			invalid.push(
				(idOk
					? storeInvalidEnvelope(b, event, rawSeq as number, rawId, message)
					: Promise.resolve<EventResult>({
							code: "INVALID_ENVELOPE",
							id: rawId,
							message,
							status: "rejected",
						})
				).then((r) => {
					results[index] = r;
				})
			);
			return;
		}
		const key = parsed.data.steamId ?? "";
		const list = groups.get(key) ?? [];
		list.push({ env: parsed.data, index });
		groups.set(key, list);
	});
	if (invalid.length > 0) {
		// The rows of the bad events are new: a valid event may follow one.
		await Promise.all(invalid);
		b.stored = await loadStoredRows(install.installId, seqs);
	}
	b.deferRevs = true;

	const runGroup = async (items: Item[]) => {
		items.sort((a, z) => a.env.seq - z.env.seq);
		// Only an event that chains on a retrying (or blocked) one waits: the
		// server-scoped group holds several independent chains (§5.3).
		const blocked = new Map<number, string>();
		for (const { env, index } of items) {
			const cause = env.prevSeq === null ? undefined : blocked.get(env.prevSeq);
			if (cause) {
				blocked.set(env.seq, cause);
				results[index] = {
					code: "BLOCKED_BY_PREVIOUS",
					id: env.id,
					message: `Blocked by ${cause}`,
					retryAfterMs: 1000,
					status: "retry",
				};
				continue;
			}
			if (performance.now() > deadline || options.signal?.aborted) {
				// Out of time (or the client gave up): answer retry (not stored);
				// its chain waits with it.
				blocked.set(env.seq, env.id);
				results[index] = {
					code: "BATCH_TIME_BUDGET",
					id: env.id,
					message: "Not processed in this request; send it again",
					retryAfterMs: 0,
					status: "retry",
				};
				continue;
			}
			const began = performance.now();
			const parts = createEventParts();
			// biome-ignore lint/performance/noAwaitInLoops: a player's events apply in seq order
			const result = await applyEvent(b, env, parts);
			options.times?.event(env.type, began, parts);
			results[index] = result;
			if (result.status === "retry") {
				blocked.set(env.seq, env.id);
			}
		}
	};
	// Player groups first: server-scoped events (wave/mission rewards) name
	// players whose session.start may be in the same batch.
	const serverScoped = groups.get("");
	groups.delete("");
	await pool([...groups.values()], LIMITS.groupConcurrency, runGroup);
	if (serverScoped) {
		await runGroup(serverScoped);
	}
	options.times?.step("events");

	let maxStored = 0;
	raw.forEach((event, index) => {
		const r = results[index];
		if (r && r.status !== "retry" && typeof event.seq === "number") {
			maxStored = Math.max(maxStored, event.seq);
		}
	});
	const [seqFloor] = await Promise.all([
		raiseSeqFloor(install.installId, maxStored).catch((err: unknown) => {
			b.log("[game] seq floor update failed", err);
		}),
		touchPresence(install.installId, [...b.sessionIds], receivedAt).catch(
			(err: unknown) => b.log("[game] presence refresh failed", err)
		),
		// Revs of every applied event, one bulkWrite (the response carries
		// them too, and the rev watcher raises them from the same commits).
		flushBatchRevs(b).catch((err: unknown) =>
			b.log("[game] rev bump failed", err)
		),
		flagDevServerStrangers(
			server,
			countDevRefusedStarts(raw, results),
			receivedAt,
			b.log
		).catch((err: unknown) => b.log("[game] dev server alert failed", err)),
	]);
	options.times?.step("finish");

	return {
		config: DEFAULT_TUNING,
		hot: Object.fromEntries(b.hot),
		notices: b.notices,
		results,
		revs: Object.fromEntries(b.revs),
		...(seqFloor === undefined ? {} : { seqFloor }),
		serverTime: Math.floor(receivedAt.getTime() / 1000),
	};
}
