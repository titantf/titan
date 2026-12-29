// Held value-flow events (#1134): an event whose value flow would go over its
// server's budget is not lost. It is stored as `rejected` with code
// `BUDGET_HELD` (so the plugin's chain moves on and a resend is answered from
// the row) and the envelope in `extra.held`, and the `game-budget-replay` job
// applies it once the budget has room.
//
// Why on the server and not a plugin retry: the plugin chains all events of
// a player, so a retry would stall the player's later events, and immediate
// (casino) events expire after `maxLatencyMs` while they wait.
//
// A replay runs only the event transaction again: every other check (clock,
// chain, presence, rate windows, plausibility) already passed when the event
// was first processed, since the budget is checked last, inside the handler.
// The row turns from held to applied inside the same transaction as the
// effect (`status: "rejected", code: "BUDGET_HELD"` filter), so an event is
// applied at most once, whoever replays it. On replay:
// - still over the cap: stays held. A full budget stops that server's queue
//   (events replay in the order they happened); an event bigger than the
//   whole cap is skipped, it only fits once staff raise the cap;
// - any other rejection (the bounty was claimed meanwhile, the player no
//   longer has the money): final, the row keeps that code and message;
// - an unexpected error: tried again next run, given up after
//   `MAX_REPLAY_ATTEMPTS`;
// - held longer than `BUDGET_HOLD_HOURS`: given up as `BUDGET_EXCEEDED`.
//
// The batch answer is long gone by then, so what it would have told the
// plugin goes out with the player's next revs answer (player-push.ts): the
// notices of the event ("contract complete"), then `counters.settled` with
// the final result of a counter batch. Without them the game took the held
// points for refused ones and told the player to keep going (#1945).
import { GameEventModel, GameServerModel } from "@hype/db";
import {
	COUNTERS_SETTLED_NOTICE,
	type CountersSettled,
	countersDelta,
	type EventEnvelope,
	type EventResult,
	type GameEventDef,
	type Notice,
	type Retention,
} from "@hype/game-contract";

import { runAfterCommit } from "./after-commit";
import type { BatchState } from "./batch-state";
import { BUDGET_HOLD_HOURS, HELD_CODE, heldMessage } from "./budget-text";
import { BudgetExceeded, currentUsage } from "./budgets";
import { toOutcome } from "./errors";
import { checkEnvelope, rejected } from "./event-checks";
import {
	type AttemptState,
	attemptRecord,
	makeCtx,
	newAttemptState,
} from "./event-ctx";
import { storeTerminal } from "./event-rows";
import { queuePlayerPush } from "./player-push";
import { findGameProfile } from "./players";
import { getEventHandler, storedPayload } from "./registry";
import { type GameServerDoc, toServerCtx } from "./trust";
import { runEventTransaction } from "./tx";
import type {
	BudgetField,
	ClientSession,
	GameServerCtx,
	ObjectId,
} from "./types";

/** Unexpected replay errors before a held event is given up (`INTERNAL`). */
export const MAX_REPLAY_ATTEMPTS = 10;
/** Held rows of one server a replay run looks at. */
const REPLAY_BATCH = 500;
/** Long enough for a map change: the plugin asks again once it is back. */
const PUSH_TTL_MS = 10 * 60_000;

/** What `extra.held` of a held row carries. */
export interface HeldRecord {
	attempts?: number;
	env: EventEnvelope;
	field: BudgetField;
	heldAt: Date;
	lastTriedAt?: Date;
}

interface HoldInfo {
	cls: string;
	gapSkipped: boolean;
	hash: string;
	retention: Retention;
	userId: ObjectId | null;
}

/** Store a value-flow event over its budget as held (answers `rejected BUDGET_HELD`). */
export function holdEvent(
	b: BatchState,
	env: EventEnvelope,
	error: BudgetExceeded,
	info: HoldInfo
): Promise<EventResult> {
	const held: HeldRecord = { env, field: error.field, heldAt: b.receivedAt };
	return storeTerminal(b, env, {
		class: info.cls,
		code: HELD_CODE,
		extra: { held },
		gapSkipped: info.gapSkipped,
		hash: info.hash,
		message: heldMessage(error.field),
		retention: info.retention,
		status: "rejected",
		userId: info.userId,
	});
}

/** A held row as the replay reads it. */
interface HeldRow {
	_id: ObjectId;
	bootId?: string | null;
	extra?: { held?: HeldRecord } | null;
	installId: string;
	receivedAt: Date;
	serverId: ObjectId;
}

/** Outcome of one replay. `full` stops the server's queue for this run. */
export type ReplayOutcome =
	| "applied"
	| "full"
	| "gaveUp"
	| "oversize"
	| "rejected"
	| "retry"
	| "taken";

/** Thrown inside the transaction when the row is no longer held (replayed elsewhere). */
class NoLongerHeld extends Error {}

/**
 * Queue what a batch answer would have told the plugin: the notices of the
 * event, then the result of a counter batch. In this order, so the game knows
 * what was completed before it looks at the goals that still wait.
 */
async function tellPlugin(
	env: EventEnvelope,
	notices: readonly Notice[],
	settled: CountersSettled,
	session: ClientSession | null
): Promise<void> {
	const out = notices.map(({ data, kind, steamId }) => ({
		notice: { data, kind },
		steamId,
	}));
	if (env.type === countersDelta.type) {
		out.push({
			notice: { data: settled, kind: COUNTERS_SETTLED_NOTICE },
			steamId: env.steamId,
		});
	}
	for (const { notice, steamId } of out) {
		if (steamId) {
			// biome-ignore lint/performance/noAwaitInLoops: in order, one transaction
			await queuePlayerPush(
				{ eventId: env.id, hot: [], notice, steamId, ttlMs: PUSH_TTL_MS },
				session
			);
		}
	}
}

/** Give a held row up for good: a final rejection with this code. */
async function finish(
	row: Pick<HeldRow, "_id" | "extra">,
	code: string,
	message: string,
	now: Date
): Promise<void> {
	const ended = await GameEventModel.updateOne(
		{ _id: row._id, code: HELD_CODE, status: "rejected" },
		{
			$set: {
				code,
				"extra.held.endedAt": now,
				"extra.held.env": null,
				message: message.slice(0, 500),
			},
		}
	);
	const env = row.extra?.held?.env;
	if (env && ended.modifiedCount === 1) {
		await tellPlugin(env, [], { code, status: "rejected" }, null);
	}
}

/** A hand-built batch state for one replayed event. */
function replayState(
	server: GameServerCtx,
	row: HeldRow,
	now: Date,
	log: BatchState["log"]
): BatchState {
	return {
		batchPlayers: 0,
		batchStarts: new Set(),
		hot: new Map(),
		install: {
			bootId: row.bootId ?? undefined,
			firstSeenAt: row.receivedAt,
			installId: row.installId,
		},
		log,
		notices: [],
		receivedAt: now,
		revs: new Map(),
		server,
		sessionIds: new Set(),
		terminal: new Set(),
	};
}

/** How a replay that threw ends (see the file comment). */
async function replayFailed(
	row: HeldRow,
	held: HeldRecord,
	error: unknown,
	now: Date,
	log: BatchState["log"]
): Promise<ReplayOutcome> {
	if (error instanceof NoLongerHeld) {
		return "taken";
	}
	if (error instanceof BudgetExceeded) {
		await GameEventModel.updateOne(
			{ _id: row._id, code: HELD_CODE, status: "rejected" },
			{ $set: { "extra.held.lastTriedAt": now } }
		);
		return error.drain ? "full" : "oversize";
	}
	const outcome = toOutcome(error);
	if (outcome.kind === "rejected") {
		await finish(row, outcome.code, outcome.message ?? outcome.code, now);
		return "rejected";
	}
	log(`[game] replay of held ${held.env.type} ${held.env.id} failed`, error);
	const attempts = (held.attempts ?? 0) + 1;
	if (attempts >= MAX_REPLAY_ATTEMPTS) {
		await finish(
			row,
			"INTERNAL",
			"Gave up after repeated internal errors",
			now
		);
		return "gaveUp";
	}
	await GameEventModel.updateOne(
		{ _id: row._id, code: HELD_CODE, status: "rejected" },
		{
			$set: {
				"extra.held.attempts": attempts,
				"extra.held.lastTriedAt": now,
			},
		}
	);
	return "retry";
}

/**
 * Apply one held event if the budget has room now (see the file comment).
 * Never throws for per-event problems.
 */
export async function replayHeld(
	server: GameServerCtx,
	row: HeldRow,
	now: Date,
	log: BatchState["log"] = () => undefined
): Promise<ReplayOutcome> {
	const held = row.extra?.held;
	if (!held?.env) {
		await finish(
			row,
			"BUDGET_EXCEEDED",
			"Held over budget, but the event could not be kept for replay",
			now
		);
		return "gaveUp";
	}
	if (
		now.getTime() - row.receivedAt.getTime() >
		BUDGET_HOLD_HOURS * 3_600_000
	) {
		await finish(
			row,
			"BUDGET_EXCEEDED",
			`Held for ${BUDGET_HOLD_HOURS} hours without room in the budget; nothing was applied`,
			now
		);
		return "gaveUp";
	}
	const { env } = held;
	const reg = getEventHandler(env.type);
	if (!reg) {
		await finish(row, "UNKNOWN_TYPE", `Unknown event type ${env.type}`, now);
		return "rejected";
	}
	const def: GameEventDef = reg.def;
	const b = replayState(server, row, now, log);
	try {
		const payload = checkEnvelope(b, env, def);
		const profile = env.steamId ? await findGameProfile(env.steamId) : null;
		if (env.steamId && !profile) {
			rejected("NOT_FOUND", "The player's profile no longer exists");
		}
		const usage = await currentUsage(server._id, now);
		const started = performance.now();
		let state: AttemptState | null = null;
		const tx = await runEventTransaction(async (session) => {
			const attempt = newAttemptState(server, usage);
			state = attempt;
			const claimed = await GameEventModel.updateOne(
				{ _id: row._id, code: HELD_CODE, status: "rejected" },
				{
					$set: {
						appliedAt: now,
						code: null,
						message: null,
						payload: storedPayload(
							env.type,
							payload as Record<string, unknown>
						),
						status: "applied",
					},
				},
				{ session }
			);
			if (claimed.matchedCount !== 1) {
				throw new NoLongerHeld();
			}
			const ctx = makeCtx({
				b,
				def,
				env,
				gameEventId: row._id,
				profile,
				session,
				state: attempt,
				usage,
			});
			const raw = await reg.handler(ctx, payload, session);
			const checked = def.result.safeParse(raw ?? {});
			if (!checked.success) {
				log(
					`[game] ${env.type}: handler result does not match the contract`,
					checked.error
				);
				rejected(
					"INVALID_RESULT",
					"Handler result does not match the contract"
				);
			}
			const record = attemptRecord(attempt, checked.data, started);
			await GameEventModel.updateOne(
				{ _id: row._id },
				{
					$set: {
						...record,
						// The audit fields of the handler, plus when it was held.
						extra: {
							...(record.extra ?? {}),
							heldFor: {
								field: held.field,
								heldAt: held.heldAt,
								replayedAt: now,
							},
						},
					},
				},
				{ session }
			);
			await tellPlugin(
				env,
				attempt.notices,
				{ code: "", status: "applied" },
				session
			);
			return checked.data;
		});
		const done = state as AttemptState | null;
		if (done) {
			await runAfterCommit(b, env, done, tx.operationTime, usage);
		}
		return "applied";
	} catch (error) {
		return await replayFailed(row, held, error, now, log);
	}
}

/**
 * Job `game-budget-replay`: apply held events that fit now, oldest first per
 * server. Returns how each one ended.
 */
export async function replayHeldEvents(
	now = new Date(),
	options: { log?: BatchState["log"]; signal?: AbortSignal } = {}
): Promise<Partial<Record<ReplayOutcome, number>>> {
	const held = {
		code: HELD_CODE,
		// A day of slack past the hold, so an overdue row is still given up.
		receivedAt: {
			$gte: new Date(now.getTime() - (BUDGET_HOLD_HOURS + 24) * 3_600_000),
		},
		status: "rejected" as const,
	};
	const counts: Partial<Record<ReplayOutcome, number>> = {};
	// Each server has a batch of its own: with one for all, a full server with
	// more held events than that kept the others from being paid (#5002).
	const serverIds = await GameEventModel.distinct("serverId", held);
	for (const serverId of serverIds) {
		// biome-ignore lint/performance/noAwaitInLoops: one server at a time, in order
		const doc = await GameServerModel.findById(serverId).lean<GameServerDoc>();
		if (!doc) {
			continue;
		}
		const server = toServerCtx(doc);
		const rows = await GameEventModel.find({ ...held, serverId })
			.sort({ occurredAt: 1, seq: 1 })
			.limit(REPLAY_BATCH)
			.select("_id bootId extra installId receivedAt serverId")
			.lean<HeldRow[]>();
		for (const row of rows) {
			if (options.signal?.aborted) {
				return counts;
			}
			// A suspended server's held events wait (and are given up after the hold).
			const waits =
				server.suspended &&
				now.getTime() - row.receivedAt.getTime() <=
					BUDGET_HOLD_HOURS * 3_600_000;
			let outcome: ReplayOutcome = "full";
			if (!waits) {
				// biome-ignore lint/performance/noAwaitInLoops: in order, stops when full
				outcome = await replayHeld(server, row, now, options.log);
			}
			counts[outcome] = (counts[outcome] ?? 0) + 1;
			if (outcome === "full") {
				break;
			}
		}
	}
	return counts;
}
