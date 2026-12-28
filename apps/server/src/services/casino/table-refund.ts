// Refunds of table rounds (#848). The weekly Lucky Coins reset ends every open
// round without a result and gives the coins back first, like coinflips and
// the Super Jackpot (../coinflip/return-held-coins.ts).
import {
	type CasinoTableGame,
	CasinoTableRoundModel,
	CasinoTableSeatModel,
	NotificationModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { Failures } from "../../lib/failures";
import { type GameRef, returnCoins } from "../coinflip/escrow";
import type { ObjectId, Session } from "./types";

export interface RefundGame<Table extends string> {
	game: CasinoTableGame;
	/** Drop the cached tables after the commit. */
	invalidate: () => void;
	/** "Roulette" */
	name: string;
	/** Open the next round of a table, in the same transaction. */
	open: (table: Table, session: Session, now: Date) => Promise<void>;
	ref: (roundId: ObjectId) => GameRef;
}

interface HeldRound<Table extends string> {
	number: number;
	table: Table;
}

export interface HeldSeat {
	_id: ObjectId;
	coins: number;
	userId: ObjectId;
}

/** Give the coins of open seats of a round back and tell their players. */
export async function refundSeats(
	{ game, name, ref }: Pick<RefundGame<string>, "game" | "name" | "ref">,
	round: { _id: ObjectId; number: number },
	seats: readonly HeldSeat[],
	now: Date,
	message: string,
	session: Session
): Promise<void> {
	for (const seat of seats) {
		// A free bingo card cost nothing, so there is nothing to give back.
		if (seat.coins > 0) {
			// biome-ignore lint/performance/noAwaitInLoops: one session, one write at a time
			await returnCoins(ref(round._id), seat.userId, seat.coins, session);
		}
	}
	await CasinoTableSeatModel.updateMany(
		{ _id: { $in: seats.map((seat) => seat._id) }, status: "open" },
		{ $set: { settledAt: now, status: "refunded" } },
		{ session }
	);
	await NotificationModel.insertMany(
		seats.map((seat) => ({
			category: "casino" as const,
			createdAt: now,
			message,
			payload: { href: `/arcade/${game}/history`, round: round.number },
			recipientId: seat.userId,
			title: `${name} round #${round.number}`,
			type: `${game}.refunded`,
		})),
		{ session }
	);
}

async function refund<Table extends string>(
	game: RefundGame<Table>,
	roundId: ObjectId,
	now: Date,
	message: string,
	session: Session
): Promise<boolean> {
	const round = await CasinoTableRoundModel.findOneAndUpdate(
		{ _id: roundId, status: "open" },
		{ $set: { settledAt: now, status: "refunded" } },
		{ session }
	).lean<HeldRound<Table>>();
	if (!round) {
		return false;
	}
	const seats = await CasinoTableSeatModel.find({ roundId, status: "open" })
		.session(session)
		.lean<HeldSeat[]>();
	await refundSeats(
		game,
		{ _id: roundId, number: round.number },
		seats,
		now,
		message,
		session
	);
	await game.open(round.table, session, now);
	return true;
}

/**
 * End every open round with bets in it, coins given back; how many ended. A
 * round that fails does not stop the others; the call throws after them.
 */
export async function refundTableRounds<Table extends string>(
	game: RefundGame<Table>,
	now: Date,
	message: string
): Promise<number> {
	const open = await CasinoTableRoundModel.find({
		game: game.game,
		seatCount: { $gt: 0 },
		status: "open",
	})
		.select("_id")
		.lean<{ _id: ObjectId }[]>();
	const failures = new Failures();
	let ended = 0;
	for (const { _id } of open) {
		// biome-ignore lint/performance/noAwaitInLoops: one transaction per round
		const done = await failures.run(
			{
				action: "casino.table_refund_failed",
				game: game.game,
				roundId: String(_id),
			},
			() => withTransaction((s) => refund(game, _id, now, message, s))
		);
		ended += done ? 1 : 0;
	}
	game.invalidate();
	failures.throwIfAny(`${game.name} rounds could not be refunded`);
	return ended;
}
