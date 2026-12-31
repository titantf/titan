// The job that applies held value-flow events once their budget has room
// (budget-hold.ts says how one event is held, replayed and given up).
import { GameEventModel, GameServerModel } from "@hype/db";

import type { BatchState } from "./batch-state";
import { type HeldRow, type ReplayOutcome, replayHeld } from "./budget-hold";
import { BUDGET_HOLD_HOURS, HELD_CODE } from "./budget-text";
import { type GameServerDoc, toServerCtx } from "./trust";
import type { BudgetField, GameServerCtx, ObjectId } from "./types";

/** Held rows of one server a replay run reads at a time. */
const REPLAY_BATCH = 500;

interface ReplayOptions {
	log?: BatchState["log"];
	signal?: AbortSignal;
}

/** The rows that are held and not long overdue. */
const heldFilter = (now: Date) => ({
	code: HELD_CODE,
	// A day of slack past the hold, so an overdue row is still given up.
	receivedAt: {
		$gte: new Date(now.getTime() - (BUDGET_HOLD_HOURS + 24) * 3_600_000),
	},
	status: "rejected" as const,
});

/** One pass over the held events of one server. */
interface ServerReplay {
	counts: Partial<Record<ReplayOutcome, number>>;
	/** The budgets found full: what waits for one of them stays held. */
	full: Set<BudgetField>;
	now: Date;
	options: ReplayOptions;
	server: GameServerCtx;
	tried: ObjectId[];
}

/** Replays `rows` in order. False ends the pass. */
async function replayRows(
	{ counts, full, now, options, server, tried }: ServerReplay,
	rows: readonly HeldRow[]
): Promise<boolean> {
	const holdFrom = now.getTime() - BUDGET_HOLD_HOURS * 3_600_000;
	for (const row of rows) {
		if (options.signal?.aborted) {
			return false;
		}
		// A suspended server's held events wait (and are given up after the hold).
		if (server.suspended && row.receivedAt.getTime() >= holdFrom) {
			counts.full = (counts.full ?? 0) + 1;
			return false;
		}
		if (row.extra?.held && full.has(row.extra.held.field)) {
			continue;
		}
		tried.push(row._id);
		// biome-ignore lint/performance/noAwaitInLoops: in the order they happened
		const outcome = await replayHeld(server, row, now, options.log);
		counts[outcome] = (counts[outcome] ?? 0) + 1;
		if (outcome === "full" && row.extra?.held) {
			full.add(row.extra.held.field);
		}
	}
	return true;
}

/** Replays the held events of one server, a batch at a time. */
async function replayServer(pass: ServerReplay): Promise<void> {
	// Again after a whole batch that met a full budget: every row of it can wait
	// for that one, with rows of other budgets behind them.
	for (let more = true; more; ) {
		const fullBefore = pass.full.size;
		// biome-ignore lint/performance/noAwaitInLoops: one batch at a time, in order
		const rows = await GameEventModel.find({
			...heldFilter(pass.now),
			_id: { $nin: pass.tried },
			"extra.held.field": { $nin: [...pass.full] },
			serverId: pass.server._id,
		})
			.sort({ occurredAt: 1, seq: 1 })
			.limit(REPLAY_BATCH)
			.select("_id bootId extra installId receivedAt serverId")
			.lean<HeldRow[]>();
		more =
			(await replayRows(pass, rows)) &&
			rows.length === REPLAY_BATCH &&
			pass.full.size > fullBefore;
	}
}

/**
 * Job `game-budget-replay`: apply held events that fit now, oldest first per
 * server. Returns how each one ended.
 */
export async function replayHeldEvents(
	now = new Date(),
	options: ReplayOptions = {}
): Promise<Partial<Record<ReplayOutcome, number>>> {
	const counts: Partial<Record<ReplayOutcome, number>> = {};
	// Each server has a batch of its own: with one for all, a full server with
	// more held events than that kept the others from being paid (#5002).
	const serverIds = await GameEventModel.distinct("serverId", heldFilter(now));
	for (const serverId of serverIds) {
		if (options.signal?.aborted) {
			return counts;
		}
		// biome-ignore lint/performance/noAwaitInLoops: one server at a time, in order
		const doc = await GameServerModel.findById(serverId).lean<GameServerDoc>();
		if (doc) {
			await replayServer({
				counts,
				full: new Set(),
				now,
				options,
				server: toServerCtx(doc),
				tried: [],
			});
		}
	}
	return counts;
}
