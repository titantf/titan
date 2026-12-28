// The sweep for pending actions nobody came back to. Every call plays out a
// player's own expired action first; this job does it for players who left,
// so a raid's pot goes back to its target on time. Each board in its own
// transaction, the same code path as a player's call. A board that fails does
// not hold up the ones after it: the run goes on and reports it at the end.
import { FortuneBoardModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import type { Board, ObjectId, Session } from "./board";
import { FAIR_RNG, type FortuneOptions } from "./context";
import { FortuneError } from "./errors";
import { expirePending } from "./pending";

/** Boards played out per run (the next run takes the rest). */
const BATCH = 500;

export interface FortuneExpireResult {
	expired: number;
	/** Already played out by the player (or another run) in the meantime. */
	skipped: number;
}

async function expireOne(boardId: ObjectId, now: Date): Promise<boolean> {
	return await withTransaction(async (session: Session) => {
		const board = await FortuneBoardModel.findOne(
			{ _id: boardId },
			{},
			{ session }
		).lean<Board>();
		if (!board?.pending || board.pending.expiresAt > now) {
			return false;
		}
		await expirePending({ now, rng: FAIR_RNG, session }, board);
		return true;
	});
}

/** Plays out every pending attack and raid past its time. */
export async function expireFortunePending(
	options: Pick<FortuneOptions, "now"> & { signal?: AbortSignal } = {}
): Promise<FortuneExpireResult> {
	const now = options.now ?? new Date();
	const due = await FortuneBoardModel.find(
		{ "pending.expiresAt": { $lte: now } },
		{ _id: 1 }
	)
		.sort({ "pending.expiresAt": 1 })
		.limit(BATCH)
		.lean<{ _id: ObjectId }[]>();
	const result: FortuneExpireResult = { expired: 0, skipped: 0 };
	const errors: unknown[] = [];
	for (const { _id } of due) {
		if (options.signal?.aborted) {
			break;
		}
		try {
			// biome-ignore lint/performance/noAwaitInLoops: one board at a time, each in its own transaction
			if (await expireOne(_id, now)) {
				result.expired += 1;
			} else {
				result.skipped += 1;
			}
		} catch (error) {
			// The player played it out at the same moment: nothing left to do.
			if (error instanceof FortuneError && error.code === "FORTUNE_BUSY") {
				result.skipped += 1;
				continue;
			}
			errors.push(error);
		}
	}
	if (errors.length > 0) {
		throw errors[0];
	}
	return result;
}
