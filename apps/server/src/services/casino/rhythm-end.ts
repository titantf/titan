// How a round of Hold the Beat (#210) ends: with the key presses of the player,
// as a loss when none came in time, or with the coins given back at the weekly
// Lucky Coins reset. Each way changes the open round first, in the transaction
// that pays, so whatever comes second finds no open round and pays nothing.
import type { FinishRhythmInput } from "@hype/contracts/rhythm";
import {
	byRhythmTime,
	RHYTHM_PAYING_ROUNDS,
	RHYTHM_ROUND_MS,
	rhythmPayout,
	scoreRhythm,
} from "@hype/contracts/rhythm-rules";
import { mongoose, NotificationModel, RhythmRoundModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { Failures } from "../../lib/failures";
import { awardCoins, returnCoins } from "../coinflip/escrow";
import { CasinoError } from "./errors";
import { type RhythmRow, rhythmRef } from "./rhythm";
import { packRhythm, unpackRhythm } from "./rhythm-notes";
import type { ObjectId, Session } from "./types";

/** Rounds that can still pay a profit on the day (UTC) of `now`. */
export async function payingRhythmRounds(
	userId: ObjectId,
	now: Date,
	session?: Session
): Promise<number> {
	const day = new Date(now);
	day.setUTCHours(0, 0, 0, 0);
	const paid = await RhythmRoundModel.countDocuments({
		// A round that ended today can have started just before midnight.
		createdAt: { $gte: new Date(day.getTime() - 2 * RHYTHM_ROUND_MS) },
		profit: true,
		settledAt: { $gte: day },
		userId,
	}).session(session ?? null);
	return Math.max(0, RHYTHM_PAYING_ROUNDS - paid);
}

const closed = () =>
	new CasinoError(409, "ROUND_CLOSED", "This round is already over.");

/* ---------------------------------- played -------------------------------- */

async function settle(
	round: RhythmRow,
	{ presses }: FinishRhythmInput,
	now: Date,
	session: Session
): Promise<void> {
	const { offsets: _, ...result } = scoreRhythm(
		round.notes.map(unpackRhythm),
		presses
	);
	// One open round for a player: the count cannot change under this one.
	const paying = await payingRhythmRounds(round.userId, now, session);
	const { coins, userId } = round;
	const full = rhythmPayout(coins, result.score, result.tooExact);
	const payout = rhythmPayout(
		coins,
		result.score,
		result.tooExact || paying === 0
	);
	const ended = await RhythmRoundModel.updateOne(
		{ _id: round._id, status: "open" },
		{
			$set: {
				...result,
				capped: payout < full,
				outcome: "played",
				payout,
				presses: [...presses].sort(byRhythmTime).map(packRhythm),
				profit: payout > coins,
				settledAt: now,
				status: "settled",
			},
		},
		{ session }
	);
	if (ended.modifiedCount !== 1) {
		throw closed();
	}
	if (payout > 0) {
		await awardCoins(rhythmRef(round._id), userId, payout, session);
	}
}

/**
 * Take the key presses of a round once and pay it. The clock is the server's:
 * before the last note is over it is too early, after `closesAt` it is lost.
 */
export async function finishRhythm(
	userId: string,
	roundId: string,
	input: FinishRhythmInput,
	now = new Date()
): Promise<void> {
	const round = await RhythmRoundModel.findOne({
		_id: new mongoose.Types.ObjectId(roundId),
		userId: new mongoose.Types.ObjectId(userId),
	}).lean<RhythmRow>();
	if (!round) {
		throw new CasinoError(404, "ROUND_NOT_FOUND", "There is no such round.");
	}
	if (round.status !== "open") {
		throw closed();
	}
	if (now.getTime() < round.createdAt.getTime() + RHYTHM_ROUND_MS) {
		throw new CasinoError(
			409,
			"TOO_EARLY",
			"The round still runs. Play it to the end."
		);
	}
	if (now > round.closesAt) {
		await loseRound(round, now);
		throw new CasinoError(
			409,
			"TOO_LATE",
			"The result came too late, so this round is lost."
		);
	}
	await withTransaction((session) => settle(round, input, now, session));
}

/* ----------------------------------- lost --------------------------------- */

type OpenRound = Pick<RhythmRow, "_id" | "notes">;

/** End a round without a result; nothing is paid. False when it was over. */
async function loseRound(
	{ _id, notes }: OpenRound,
	now: Date
): Promise<boolean> {
	const ended = await RhythmRoundModel.updateOne(
		{ _id, status: "open" },
		{
			$set: {
				missed: notes.length,
				outcome: "timeout",
				settledAt: now,
				status: "settled",
			},
		}
	);
	return ended.modifiedCount === 1;
}

/** Before a new round: end an old one of the player that nobody finished. */
export async function endOverdueRhythm(
	userId: string,
	now = new Date()
): Promise<void> {
	const round = await RhythmRoundModel.findOne({
		closesAt: { $lt: now },
		status: "open",
		userId: new mongoose.Types.ObjectId(userId),
	})
		.select("notes")
		.lean<OpenRound>();
	if (round) {
		await loseRound(round, now);
	}
}

/** Rounds one run of the job ends; the next run takes the rest. */
const DUE_LIMIT = 500;

export interface DueRhythm {
	ended: number;
	failed: string[];
}

/** End every round whose time is over. */
export async function endDueRhythm(now = new Date()): Promise<DueRhythm> {
	const due = await RhythmRoundModel.find({
		closesAt: { $lt: now },
		status: "open",
	})
		.sort({ closesAt: 1 })
		.limit(DUE_LIMIT)
		.select("notes")
		.lean<OpenRound[]>();
	const done: DueRhythm = { ended: 0, failed: [] };
	for (const round of due) {
		try {
			// biome-ignore lint/performance/noAwaitInLoops: one small write at a time
			done.ended += (await loseRound(round, now)) ? 1 : 0;
		} catch {
			done.failed.push(String(round._id));
		}
	}
	return done;
}

/* -------------------------------- given back ------------------------------ */

async function refund(
	{ _id, coins, userId }: Pick<RhythmRow, "_id" | "coins" | "userId">,
	now: Date,
	message: string,
	session: Session
): Promise<boolean> {
	const ended = await RhythmRoundModel.updateOne(
		{ _id, status: "open" },
		{
			$set: {
				outcome: "returned",
				payout: coins,
				settledAt: now,
				status: "refunded",
			},
		},
		{ session }
	);
	if (ended.modifiedCount !== 1) {
		return false;
	}
	await returnCoins(rhythmRef(_id), userId, coins, session);
	await NotificationModel.insertMany(
		[
			{
				category: "casino" as const,
				createdAt: now,
				message,
				payload: { href: "/arcade/rhythm/history" },
				recipientId: userId,
				title: "Hold the Beat",
				type: "rhythm.refunded",
			},
		],
		{ session }
	);
	return true;
}

/**
 * End every open round with its coins given back; how many ended. A round that
 * fails does not stop the others; the call throws after them.
 */
export async function refundRhythmRounds(
	now: Date,
	message: string
): Promise<number> {
	const open = await RhythmRoundModel.find({ status: "open" })
		.select("coins userId")
		.lean<Pick<RhythmRow, "_id" | "coins" | "userId">[]>();
	const failures = new Failures();
	let ended = 0;
	for (const round of open) {
		// biome-ignore lint/performance/noAwaitInLoops: one transaction per round
		const done = await failures.run(
			{ action: "casino.rhythm_refund_failed", roundId: String(round._id) },
			() => withTransaction((s) => refund(round, now, message, s))
		);
		ended += done ? 1 : 0;
	}
	failures.throwIfAny("rounds of Hold the Beat could not be refunded");
	return ended;
}
