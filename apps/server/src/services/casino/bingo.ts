// Bingo (#220): one draw for everybody every half hour, played with Lucky
// Coins. The order of the numbers is fixed with the round (./bingo-fair.ts).
// This file opens the rounds and gives out the cards; the draw and the prizes
// are in bingo-draw.ts, refunds in bingo-refund.ts, reads in bingo-views.ts.
import type { BuyBingoCardsInput } from "@hype/contracts/bingo";
import {
	BINGO_LAST_CALL_MS,
	BINGO_MAX_CARDS,
	BINGO_MAX_PLAYERS,
	bingoCost,
	nextBingoStart,
} from "@hype/contracts/bingo-rules";
import {
	type CasinoRoundStatus,
	CasinoTableRoundModel,
	CasinoTableSeatModel,
	mongoose,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { type GameRef, stakeCoins } from "../coinflip/escrow";
import { assertNotTradeBanned } from "../core/trade-bans";
import { cached, clearCache } from "../stats/cache";
import { bingoCells, newBingoOrder, orderText } from "./bingo-fair";
import { nextSequence } from "./common";
import { CasinoError } from "./errors";
import { newFairRecord } from "./table-fair";
import { findOrOpen } from "./table-rounds";
import type { ObjectId, Session } from "./types";

export const BINGO = "bingo" as const;
/** Everybody plays in the same draw, so there is one table. */
export const BINGO_TABLE = "hall" as const;
export type BingoTable = typeof BINGO_TABLE;

/** What an open draw waits for (`step`): the last call, the start, the end. */
export const BINGO_STEPS = { draw: 2, lastCall: 0, start: 1 } as const;

export interface BingoRoundRow {
	_id: ObjectId;
	bingo?: {
		full: number;
		fullBall: number;
		house: number;
		line: number;
		lineBall: number;
	} | null;
	closesAt: Date;
	coins: number;
	createdAt: Date;
	/** Cards given out. */
	drawn: number;
	hash: string;
	number: number;
	outcome?: string | null;
	payout: number;
	phase: "betting" | "playing";
	publicSeed: string;
	/** Secret while the draw is open. */
	result?: string;
	seatCount: number;
	serverSeed?: string;
	settledAt?: Date | null;
	startsAt: Date;
	status: CasinoRoundStatus;
	step: number;
}

export interface BingoSeatRow {
	_id: ObjectId;
	bingo?: { cells: number[]; number: number }[];
	coins: number;
	number: number;
	outcome?: string | null;
	payout: number;
	roundId: ObjectId;
	settledAt?: Date | null;
	status: CasinoRoundStatus;
	userId: ObjectId;
}

export const bingoRef = (refId: ObjectId): GameRef => ({
	refId,
	refType: "Bingo",
});

/* -------------------------------- the cache ------------------------------- */

const CACHE = "bingo:shared:";
/** Every open tab asks for the same draw: worked out once in this time. */
const SHARED_MS = 1500;

export const sharedBingo = <T>(compute: () => Promise<T>) =>
	cached(`${CACHE}hall`, SHARED_MS, compute);

/** Call after every write (commit). */
export const invalidateBingo = () => clearCache(CACHE);

/* -------------------------------- the rounds ------------------------------- */

/** A start, and the last call before it as the first thing that is due. */
export const saleUntil = (startsAt: Date) => ({
	closesAt: new Date(startsAt.getTime() - BINGO_LAST_CALL_MS),
	startsAt,
	step: BINGO_STEPS.lastCall,
});

/** Open the next draw: all its numbers are drawn here. */
export async function openBingoRound(
	table: BingoTable,
	session: Session,
	now: Date
): Promise<void> {
	const number = await nextSequence("seq:bingo", session);
	await CasinoTableRoundModel.create(
		[
			{
				...newFairRecord(number, orderText(newBingoOrder())),
				...saleUntil(nextBingoStart(now)),
				createdAt: now,
				drawn: 0,
				game: BINGO,
				number,
				phase: "betting",
				table,
			},
		],
		{ session }
	);
}

/** The open draw, made when there is none (one by unique index). */
export const ensureBingoRound = (now = new Date()): Promise<BingoRoundRow> =>
	findOrOpen(
		async () =>
			await CasinoTableRoundModel.findOne({
				game: BINGO,
				status: "open",
				table: BINGO_TABLE,
			}).lean<BingoRoundRow>(),
		(session) => openBingoRound(BINGO_TABLE, session, now),
		"bingo draw"
	);

/* --------------------------------- the cards ------------------------------- */

const closed = () =>
	new CasinoError(
		409,
		"CLOSED",
		"This draw has started. Your coins were not taken."
	);

/** The coins are taken and the cards are the player's, or nothing happens. */
async function buy(
	userId: ObjectId,
	{ cards, held: shown, round: number }: BuyBingoCardsInput,
	now: Date,
	session: Session
): Promise<void> {
	await assertNotTradeBanned({ userId }, [], now, session);
	const onSale = {
		game: BINGO,
		number,
		phase: "betting",
		startsAt: { $gt: now },
		status: "open",
	} as const;
	const round = await CasinoTableRoundModel.findOne(onSale)
		.select("+serverSeed")
		.session(session)
		.lean<BingoRoundRow>();
	if (!round?.serverSeed) {
		throw closed();
	}
	const seat = await CasinoTableSeatModel.findOne({
		roundId: round._id,
		userId,
	})
		.session(session)
		.lean<BingoSeatRow>();
	const held = seat?.bingo?.length ?? 0;
	// The page said another price, or a free card that is taken already.
	if (shown !== undefined && shown !== held) {
		throw new CasinoError(
			409,
			"CARDS_CHANGED",
			"Your cards in this draw have changed. Your coins were not taken. Check the price and try again."
		);
	}
	if (held + cards > BINGO_MAX_CARDS) {
		throw new CasinoError(
			400,
			"CARD_LIMIT",
			`You can have ${BINGO_MAX_CARDS} cards in a draw.`
		);
	}
	if (!seat && round.seatCount >= BINGO_MAX_PLAYERS) {
		throw new CasinoError(
			409,
			"TABLE_FULL",
			"This draw is full. Get a card for the next one."
		);
	}
	const coins = bingoCost(held, cards);
	// Every sale writes the round, so sales run one after the other: a card
	// number is given out once, and a second request sees the cards of the first.
	const taken = await CasinoTableRoundModel.updateOne(
		{ ...onSale, _id: round._id, drawn: round.drawn },
		{ $inc: { coins, drawn: cards, seatCount: seat ? 0 : 1 } },
		{ session }
	);
	if (taken.modifiedCount !== 1) {
		throw closed();
	}
	if (coins > 0) {
		await stakeCoins(bingoRef(round._id), userId, coins, session);
	}
	const { serverSeed } = round;
	const dealt = Array.from({ length: cards }, (_, i) => {
		const card = round.drawn + i + 1;
		return { cells: bingoCells(serverSeed, number, card), number: card };
	});
	if (seat) {
		await CasinoTableSeatModel.updateOne(
			{ _id: seat._id },
			{ $inc: { coins }, $push: { bingo: { $each: dealt } } },
			{ session }
		);
		return;
	}
	await CasinoTableSeatModel.create(
		[
			{
				bingo: dealt,
				coins,
				createdAt: now,
				game: BINGO,
				number,
				roundId: round._id,
				table: BINGO_TABLE,
				userId,
			},
		],
		{ session }
	);
}

/** Get cards for the draw the player was shown; the first one is free. */
export async function buyBingoCards(
	userId: string,
	input: BuyBingoCardsInput,
	now = new Date()
): Promise<void> {
	const id = new mongoose.Types.ObjectId(userId);
	await withTransaction((session) => buy(id, input, now, session)).finally(
		invalidateBingo
	);
}
