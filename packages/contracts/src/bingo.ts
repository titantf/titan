/**
 * Bingo (#220) wire contracts (`/api/casino/bingo/*`). One shared draw every
 * half hour, played with Lucky Coins only. The rules, the pot and the limits
 * are in ./bingo-rules.
 */
import { z } from "zod";

import { BINGO_MAX_CARDS } from "./bingo-rules";

/* -------------------------------- requests -------------------------------- */

export const buyBingoCardsSchema = z.strictObject({
	cards: z.number().int().min(1).max(BINGO_MAX_CARDS),
	/**
	 * The cards the player was shown to have in this draw: they decide what the
	 * order costs. With another number by now the answer is 409 `CARDS_CHANGED`
	 * and nothing is taken.
	 */
	held: z.number().int().min(0).max(BINGO_MAX_CARDS).optional(),
	/** The draw the player was shown: a later one is never bought by mistake. */
	round: z.number().int().min(1),
});
export type BuyBingoCardsInput = z.infer<typeof buyBingoCardsSchema>;

/* -------------------------------- responses ------------------------------- */

const playerSchema = z.object({
	avatar: z.string(),
	id: z.string(),
	name: z.string(),
	nameColor: z.string(),
	steamId: z.string(),
});

const cardSchema = z.object({
	/** 25 numbers row by row, 0 in the middle. */
	cells: z.array(z.number()),
	/** Cards of a draw are counted as they are given out, 1 first. */
	number: z.number(),
});
export type BingoCard = z.infer<typeof cardSchema>;

const potSchema = z.object({
	full: z.number(),
	/** What the house adds, in `total` already. */
	house: z.number(),
	line: z.number(),
	total: z.number(),
});

/** The winners of one of the two prizes. */
const prizeSchema = z.object({
	/** How many numbers were out. */
	ball: z.number(),
	coins: z.number(),
	/** A few of them; `winners` counts all. */
	players: z.array(playerSchema),
	winners: z.number(),
});
export type BingoPrize = z.infer<typeof prizeSchema>;

const statusSchema = z.enum(["open", "settled", "refunded"]);

export const bingoRoundSchema = z.object({
	/** Cards given out. */
	cards: z.number(),
	/** The numbers that are out, in their order. */
	drawn: z.array(z.number()),
	/** Null until somebody has a full card. */
	full: prizeSchema.nullable(),
	/** Published before the first card, checked on the fairness page after. */
	hash: z.string(),
	/** Null until somebody has a full line. */
	line: prizeSchema.nullable(),
	/** When the page has something new: the start, then the next number. */
	nextAt: z.string(),
	number: z.number(),
	phase: z.enum(["sale", "draw"]),
	players: z.number(),
	pot: potSchema,
	publicSeed: z.string(),
	startsAt: z.string(),
});
export type BingoRound = z.infer<typeof bingoRoundSchema>;

export const bingoPastRoundSchema = z.object({
	cards: z.number(),
	/** Every number that came out, in its order. */
	drawn: z.array(z.number()),
	full: prizeSchema,
	hash: z.string(),
	line: prizeSchema,
	number: z.number(),
	players: z.number(),
	pot: potSchema,
	settledAt: z.string(),
});
export type BingoPastRound = z.infer<typeof bingoPastRoundSchema>;

export const bingoSeatSchema = z.object({
	cards: z.array(cardSchema),
	/** Lucky Coins paid for the cards. */
	coins: z.number(),
	id: z.string(),
	number: z.number(),
	payout: z.number(),
	settledAt: z.string().nullable(),
	status: statusSchema,
	/** What the player was first with. */
	won: z.array(z.enum(["line", "full"])),
});
export type BingoSeat = z.infer<typeof bingoSeatSchema>;

export const bingoViewSchema = z.object({
	/** The last draw that is over. */
	last: bingoPastRoundSchema.nullable(),
	/** The viewer's cards in this draw. */
	mine: bingoSeatSchema.nullable(),
	/** The viewer's cards in the last draw. */
	mineLast: bingoSeatSchema.nullable(),
	/** The server's clock, for the countdown. */
	now: z.string(),
	round: bingoRoundSchema,
});
export type BingoView = z.infer<typeof bingoViewSchema>;

const pageOf = <T extends z.ZodType>(item: T) =>
	z.object({ items: z.array(item), nextCursor: z.string().nullable() });

export const bingoHistorySchema = pageOf(bingoPastRoundSchema);
export const bingoSeatsSchema = pageOf(bingoSeatSchema);

export const bingoVerificationSchema = z.object({
	/** Cards given out in the draw. */
	cards: z.number(),
	/** Dealt again from the seed, every card is the one that was played. */
	cardsMatch: z.boolean(),
	computedHash: z.string(),
	fullBall: z.number(),
	hash: z.string(),
	lineBall: z.number(),
	matches: z.boolean(),
	number: z.number(),
	/** All 75 numbers in the order that was fixed before the first card. */
	order: z.array(z.number()),
	publicSeed: z.string(),
	serverSeed: z.string(),
	settledAt: z.string(),
});
export type BingoVerification = z.infer<typeof bingoVerificationSchema>;
