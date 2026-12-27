// Refunds of the Super Jackpot: everybody in a round gets back what they put
// in (Lucky Coins, or items in a round from before #1770) and the round starts
// over empty. The draw and the deposits live in jackpot.ts.
import {
	JackpotItemModel,
	JackpotModel,
	type mongoose,
	NotificationModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { returnCoins, returnStake } from "./escrow";
import { gameRef, JACKPOT_LONE_REFUND_MS, type JackpotRow } from "./jackpot";
import { invalidateCoinflipReads } from "./read-cache";

/** What a refunded round gave back. */
export interface RoundRefund {
	coins: number;
	items: number;
	userIds: string[];
}

/**
 * Give every player of a running round back what they put in, and start it
 * over empty. Conditional on the round still being open with the same players,
 * so a deposit or draw at the same time wins the race.
 */
function refundRound(
	filter: Record<string, unknown> & { _id: mongoose.Types.ObjectId },
	now: Date,
	message: string
): Promise<RoundRefund | null> {
	return withTransaction(async (session) => {
		const jp = await JackpotModel.findOne({
			...filter,
			ended: false,
			"participants.0": { $exists: true },
		})
			.select("_id coins round participants")
			.session(session)
			.lean<JackpotRow>();
		if (!jp) {
			return null;
		}
		const reset = await JackpotModel.updateOne(
			{
				_id: jp._id,
				ended: false,
				"participants.userId": { $all: jp.participants.map((p) => p.userId) },
				participants: { $size: jp.participants.length },
			},
			{
				$set: { coins: 0, itemCount: 0, participants: [], sum: 0 },
				$unset: { drawAt: 1, lastDepositAt: 1 },
			},
			{ session }
		);
		if (reset.modifiedCount !== 1) {
			return null;
		}
		for (const player of jp.participants) {
			if (player.coins) {
				// biome-ignore lint/performance/noAwaitInLoops: one session, one write at a time
				await returnCoins(
					gameRef(jp._id),
					player.userId,
					player.coins,
					session
				);
			}
		}
		// Nothing to do for a round played with coins.
		const items = await returnStake(gameRef(jp._id), session);
		await JackpotItemModel.deleteMany({ jackpotId: jp._id }, { session });
		await NotificationModel.insertMany(
			jp.participants.map((player) => ({
				category: "casino" as const,
				createdAt: now,
				message,
				payload: { href: "/arcade/jackpot", round: jp.round },
				recipientId: player.userId,
				title: `Super Jackpot #${jp.round}`,
				type: "jackpot.refunded",
			})),
			{ session }
		);
		return {
			coins: jp.coins ?? 0,
			items,
			userIds: jp.participants.map((p) => String(p.userId)),
		};
	});
}

/** Refund a round's only participant (new; legacy kept the stake locked until a second player showed up). */
export const refundLoneParticipant = (
	jackpotId: mongoose.Types.ObjectId,
	now = new Date(),
	message = "Nobody else joined the jackpot, so you got back what you put in."
): Promise<RoundRefund | null> =>
	refundRound(
		{ _id: jackpotId, "participants.1": { $exists: false } },
		now,
		message
	);

/** Refund everyone in a round played with Lucky Coins, however many joined. */
export const refundCoinRound = (
	jackpotId: mongoose.Types.ObjectId,
	now: Date,
	message: string
): Promise<RoundRefund | null> =>
	refundRound({ _id: jackpotId, coins: { $gt: 0 } }, now, message);

/** Job body: refund lone participants that waited longer than JACKPOT_LONE_REFUND_MS. */
export async function refundStaleRounds(now = new Date()): Promise<number> {
	const stale = await JackpotModel.find({
		ended: false,
		lastDepositAt: { $lte: new Date(now.getTime() - JACKPOT_LONE_REFUND_MS) },
		participants: { $size: 1 },
	})
		.select("_id")
		.lean<{ _id: mongoose.Types.ObjectId }[]>();
	let refunded = 0;
	for (const { _id } of stale) {
		// biome-ignore lint/performance/noAwaitInLoops: one transaction per round
		if (await refundLoneParticipant(_id, now)) {
			refunded += 1;
		}
	}
	if (refunded > 0) {
		invalidateCoinflipReads();
	}
	return refunded;
}
