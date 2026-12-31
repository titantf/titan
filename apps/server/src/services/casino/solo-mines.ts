// A round of Mines after its bet (#6313): tiles are opened one by one until a
// mine ends the round, the player cashes out, or it pays by itself. Every step
// changes the open round first, in the transaction that pays, and only when it
// is still as it was read. So two tabs, a repeated request or a cash-out next to
// a reveal never pay twice, and nothing is opened after the end.
import { minesDone, minesMultiplier } from "@hype/contracts/mines-rules";
import type { MinesCashOutInput, MinesRevealInput } from "@hype/contracts/solo";
import { soloPayout } from "@hype/contracts/solo-rules";
import { CasinoSoloRoundModel, mongoose, NotificationModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { Failures } from "../../lib/failures";
import { awardCoins, returnCoins } from "../coinflip/escrow";
import { CasinoError } from "./errors";
import { type SoloRow, soloRef } from "./solo";
import { minesLayout } from "./solo-fair";
import type { ObjectId, Session } from "./types";

/** An open round with where its mines are. It stays in this file. */
interface OpenRow extends SoloRow {
	gems: number[];
	mines: number;
	result: string;
}

const notFound = () =>
	new CasinoError(
		404,
		"ROUND_NOT_FOUND",
		"This round is over, or it is not yours."
	);

async function openRow(
	userId: string,
	number: number,
	session: Session
): Promise<OpenRow> {
	const row = await CasinoSoloRoundModel.findOne({
		game: "mines",
		number,
		status: "open",
		userId: new mongoose.Types.ObjectId(userId),
	})
		.select("+result")
		.session(session)
		.lean<OpenRow>();
	if (!row) {
		throw notFound();
	}
	return row;
}

/** The round as it was read: still open, with as many gems. */
const asRead = ({ _id, gems }: OpenRow) => ({
	_id,
	gems: { $size: gems.length },
	status: "open" as const,
});

/** End the round with `gems` found, on a mine (`hit`) or with a payout. */
async function endRound(
	row: OpenRow,
	gems: readonly number[],
	hit: number | null,
	session: Session
): Promise<void> {
	const multiplier = hit === null ? minesMultiplier(row.mines, gems.length) : 0;
	const payout = soloPayout(row.coins, multiplier);
	const ended = await CasinoSoloRoundModel.updateOne(
		asRead(row),
		{
			$set: {
				...(hit === null ? {} : { hit }),
				gems: [...gems],
				multiplier,
				outcome: row.result,
				payout,
				settledAt: new Date(),
				status: "settled",
			},
		},
		{ session }
	);
	if (ended.modifiedCount !== 1) {
		throw notFound();
	}
	if (payout > 0) {
		await awardCoins(soloRef("mines", row._id), row.userId, payout, session);
	}
}

async function reveal(
	userId: string,
	{ round, tile }: MinesRevealInput,
	session: Session
): Promise<void> {
	const row = await openRow(userId, round, session);
	if (row.gems.includes(tile)) {
		return;
	}
	if (minesLayout(row.result, row.mines).includes(tile)) {
		await endRound(row, row.gems, tile, session);
		return;
	}
	const gems = [...row.gems, tile];
	if (minesDone(row.mines, gems.length)) {
		await endRound(row, gems, null, session);
		return;
	}
	const opened = await CasinoSoloRoundModel.updateOne(
		asRead(row),
		{ $set: { gems } },
		{ session }
	);
	if (opened.modifiedCount !== 1) {
		throw notFound();
	}
}

/**
 * Open a tile. The last gem that can pay cashes the round out by itself, and a
 * tile that is open already changes nothing.
 */
export const revealMinesTile = (
	userId: string,
	input: MinesRevealInput
): Promise<void> =>
	withTransaction((session) => reveal(userId, input, session));

/** Take the coins of the gems found so far; before the first gem, the bet. */
export const cashOutMines = (
	userId: string,
	{ round }: MinesCashOutInput
): Promise<void> =>
	withTransaction(async (session) => {
		const row = await openRow(userId, round, session);
		await endRound(row, row.gems, null, session);
	});

/* -------------------------------- given back ------------------------------ */

async function refund(
	id: ObjectId,
	now: Date,
	message: string,
	session: Session
): Promise<boolean> {
	const row = await CasinoSoloRoundModel.findOne({ _id: id, status: "open" })
		.select("+result")
		.session(session)
		.lean<OpenRow>();
	if (!row) {
		return false;
	}
	const { coins, result, userId } = row;
	const ended = await CasinoSoloRoundModel.updateOne(
		asRead(row),
		{
			$set: {
				multiplier: 100,
				outcome: result,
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
	await returnCoins(soloRef("mines", id), userId, coins, session);
	await NotificationModel.insertMany(
		[
			{
				category: "casino" as const,
				createdAt: now,
				message,
				payload: { href: "/arcade/mines/history" },
				recipientId: userId,
				title: "Mines",
				type: "mines.refunded",
			},
		],
		{ session }
	);
	return true;
}

/**
 * End every open round with its bet given back, for the weekly Lucky Coins
 * reset; how many ended. A round that is only ready holds no coins and stays.
 * One that fails does not stop the others; the call throws after them.
 */
export async function refundMinesRounds(
	now: Date,
	message: string
): Promise<number> {
	const open = await CasinoSoloRoundModel.find({
		game: "mines",
		status: "open",
	})
		.select("_id")
		.lean<Pick<SoloRow, "_id">[]>();
	const failures = new Failures();
	let ended = 0;
	for (const { _id } of open) {
		// biome-ignore lint/performance/noAwaitInLoops: one transaction per round
		const done = await failures.run(
			{ action: "casino.mines_refund_failed", roundId: String(_id) },
			() => withTransaction((s) => refund(_id, now, message, s))
		);
		ended += done ? 1 : 0;
	}
	failures.throwIfAny("rounds of Mines could not be refunded");
	return ended;
}
