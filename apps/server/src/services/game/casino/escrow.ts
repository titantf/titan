// Escrow settlement shared by `casino.mapEnd`, the `session.end` hook and the
// `game-casino-expire` job. Each function first moves the document out of its
// open state with a conditional update inside the caller's transaction, then
// pays: a second call (duplicate event, concurrent job, retry) finds nothing
// to move and pays nothing.
import {
	GameDuelModel,
	GameJackpotRoundModel,
	GameTowerRunModel,
} from "@hype/db";

import type { ObjectId } from "../core/types";
import type { Settlement } from "./common";
import { payCredits } from "./common";

export interface RefundTotals {
	cents: number;
	count: number;
}

const add = (a: RefundTotals, b: RefundTotals): RefundTotals => ({
	cents: a.cents + b.cents,
	count: a.count + b.count,
});

export const NO_REFUND: RefundTotals = { cents: 0, count: 0 };

/** Refund every entry of an open jackpot round (status → refunded). */
export async function refundJackpotRound(
	s: Settlement,
	roundId: ObjectId,
	why: string,
	now: Date
): Promise<RefundTotals> {
	const round = await GameJackpotRoundModel.findOneAndUpdate(
		{ _id: roundId, status: "open" },
		{
			$set: {
				lastEventAt: now,
				refundedAt: now,
				refundReason: why,
				status: "refunded",
			},
		},
		{ returnDocument: "before", session: s.session }
	).lean();
	if (!round) {
		return NO_REFUND;
	}
	let totals = NO_REFUND;
	for (const entry of round.entries) {
		// biome-ignore lint/performance/noAwaitInLoops: one transaction, ordered ledger
		await payCredits(
			{ ...s, meta: { ...s.meta, roundId: round.roundId, why } },
			{ steamId: entry.steamId, userId: entry.userId },
			entry.cents
		);
		totals = add(totals, { cents: entry.cents, count: 1 });
	}
	return totals;
}

/** Refund the stake (not the lucky coins) of an active tower run (status → refunded). */
export async function refundTowerRun(
	s: Settlement,
	runId: ObjectId,
	why: string,
	now: Date
): Promise<RefundTotals> {
	const run = await GameTowerRunModel.findOneAndUpdate(
		{ _id: runId, status: "active" },
		{
			$set: {
				endedAt: now,
				lastEventAt: now,
				refundReason: why,
				status: "refunded",
			},
		},
		{ returnDocument: "before", session: s.session }
	).lean();
	if (!run) {
		return NO_REFUND;
	}
	await payCredits(
		{ ...s, meta: { ...s.meta, runId: String(run._id), why } },
		{ steamId: run.steamId, userId: run.userId },
		run.stakeCents
	);
	return { cents: run.stakeCents, count: 1 };
}

/** Cancel an open duel and refund the challenger's escrowed stake (status → cancelled). */
export async function cancelDuel(
	s: Settlement,
	duelId: ObjectId,
	why: string,
	now: Date
): Promise<RefundTotals> {
	const duel = await GameDuelModel.findOneAndUpdate(
		{ _id: duelId, status: "open" },
		{
			$set: {
				cancelReason: why,
				endedAt: now,
				lastEventAt: now,
				status: "cancelled",
			},
		},
		{ returnDocument: "before", session: s.session }
	).lean();
	if (!duel) {
		return NO_REFUND;
	}
	await payCredits(
		{ ...s, meta: { ...s.meta, duelId: String(duel._id), why } },
		{ steamId: duel.challengerSteamId, userId: duel.challengerUserId },
		duel.stakeCents
	);
	return { cents: duel.stakeCents, count: 1 };
}

/** Apply `fn` to every id in order, summing the refunds. */
export async function refundAll(
	ids: readonly ObjectId[],
	fn: (id: ObjectId) => Promise<RefundTotals>
): Promise<RefundTotals> {
	let totals = NO_REFUND;
	for (const id of ids) {
		// biome-ignore lint/performance/noAwaitInLoops: one transaction, ordered ledger
		totals = add(totals, await fn(id));
	}
	return totals;
}
